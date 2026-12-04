import type {
  CareerSuggestion,
  GroundingSource,
  LearningResource,
  ProjectEvaluationPayload,
  ProjectSubmissionRecord,
  ProjectSuggestion,
  RoadmapPhase,
  RoadmapSkill,
  SkillPracticeQuestion,
  StudentProfile,
  StudentProjectWorkspace,
} from '../types/career';

async function postJson<T>(
  url: string,
  body: unknown,
  externalSignal?: AbortSignal
): Promise<T> {
  const maxAttempts = 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (externalSignal?.aborted) {
      throw new DOMException('Request aborted', 'AbortError');
    }

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 22000);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const text = await response.text();
      let payload: Record<string, unknown> = {};
      try {
        payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        const looksHtml = text.trim().startsWith('<');
        const err = new Error(
          looksHtml || response.status >= 500
            ? 'The server took too long to respond or restarted. Please click Retry.'
            : 'Unable to parse server response. Please retry.'
        );
        if (attempt === 0 && !externalSignal?.aborted && response.status === 502) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        throw err;
      }

      if (!response.ok) {
        const hasStructuredError =
          typeof payload?.error === 'string' && payload.error.trim().length > 0;
        const msg = hasStructuredError
          ? (payload.error as string)
          : `Request failed with status ${response.status}`;
        if (
          !hasStructuredError &&
          response.status === 502 &&
          attempt === 0 &&
          !externalSignal?.aborted
        ) {
          lastError = new Error(msg);
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        throw new Error(msg);
      }
      return payload as T;
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new DOMException('Request aborted', 'AbortError');
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = new Error(
          timedOut
            ? 'Request timed out. Please click Retry.'
            : 'Request was cancelled.'
        );
      } else if (err instanceof Error) {
        lastError = err;
      } else {
        lastError = new Error('Network error communicating with server.');
      }
      throw lastError;
    } finally {
      window.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw lastError || new Error('Request failed. Please retry.');
}

const inFlightRequests = new Map<string, Promise<unknown>>();

function dedupedPostJson<T>(
  url: string,
  body: unknown,
  externalSignal?: AbortSignal
): Promise<T> {
  if (externalSignal) {
    return postJson<T>(url, body, externalSignal);
  }
  const key = `${url}:${JSON.stringify(body)}`;
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }
  const promise = postJson<T>(url, body).finally(() => {
    if (inFlightRequests.get(key) === promise) {
      inFlightRequests.delete(key);
    }
  });
  inFlightRequests.set(key, promise);
  return promise;
}

export async function fetchCareerSuggestions(
  profile: StudentProfile,
  forceRefresh = false
): Promise<CareerSuggestion[]> {
  const data = await dedupedPostJson<{ suggestions?: CareerSuggestion[] }>('/api/careers/suggest', {
    name: profile.name || 'Student',
    yearOfStudy: profile.yearOfStudy || '2nd Year',
    branch: profile.branch || 'General',
    skillLevel: profile.skillLevel || 'Beginner',
    currentSkills: Array.isArray(profile.currentSkills) ? profile.currentSkills : [],
    areasOfInterest: Array.isArray(profile.areasOfInterest) ? profile.areasOfInterest : [],
    careerInterests: Array.isArray(profile.careerInterests) ? profile.careerInterests : [],
    forceRefresh,
  });
  if (!Array.isArray(data?.suggestions) || data.suggestions.length === 0) {
    throw new Error('Career suggestions response was empty. Please click Retry.');
  }
  return data.suggestions;
}

export async function generateCareerRoadmap(
  studentProfile: StudentProfile,
  selectedCareer: CareerSuggestion
): Promise<{
  summary: string;
  skills: Array<Omit<RoadmapSkill, 'studentId' | 'planId' | 'createdAt' | 'updatedAt'>>;
}> {
  const data = await dedupedPostJson<{
    summary?: string;
    skills?: Array<Omit<RoadmapSkill, 'studentId' | 'planId' | 'createdAt' | 'updatedAt'>>;
  }>('/api/roadmap/generate', {
    studentProfile: {
      yearOfStudy: studentProfile.yearOfStudy || '2nd Year',
      branch: studentProfile.branch || 'General',
      skillLevel: studentProfile.skillLevel || 'Beginner',
      currentSkills: Array.isArray(studentProfile.currentSkills)
        ? studentProfile.currentSkills
        : [],
      areasOfInterest: Array.isArray(studentProfile.areasOfInterest)
        ? studentProfile.areasOfInterest
        : [],
    },
    selectedCareer: {
      id: selectedCareer.id,
      title: selectedCareer.title,
      jobDescription: selectedCareer.jobDescription,
      requiredSkills: Array.isArray(selectedCareer.requiredSkills)
        ? selectedCareer.requiredSkills
        : [],
    },
  });
  if (!Array.isArray(data?.skills) || data.skills.length === 0) {
    throw new Error('Roadmap response was empty. Please try again.');
  }
  return {
    summary: String(data.summary || ''),
    skills: data.skills,
  };
}

export async function fetchSkillResources(
  params: {
    skillName: string;
    careerTitle: string;
    skillLevel: string;
    phase: RoadmapPhase;
    forceRefresh?: boolean;
  },
  signal?: AbortSignal
): Promise<{
  studySummary: string;
  resources: LearningResource[];
  groundingSources: GroundingSource[];
}> {
  const data = await dedupedPostJson<{
    studySummary?: string;
    resources?: LearningResource[];
    groundingSources?: GroundingSource[];
  }>('/api/skills/resources', params, signal);
  return {
    studySummary: String(data?.studySummary || ''),
    resources: Array.isArray(data?.resources) ? data.resources : [],
    groundingSources: Array.isArray(data?.groundingSources) ? data.groundingSources : [],
  };
}

export async function fetchSkillPracticeQuestions(params: {
  skillName: string;
  careerTitle: string;
  skillLevel: string;
  phase: RoadmapPhase;
  forceRefresh?: boolean;
}): Promise<SkillPracticeQuestion[]> {
  const data = await dedupedPostJson<{ questions?: SkillPracticeQuestion[] }>(
    '/api/skills/practice',
    params
  );
  if (!Array.isArray(data?.questions) || data.questions.length === 0) {
    throw new Error('Practice questions response was empty. Please click Retry.');
  }
  return data.questions;
}

export async function fetchProjectSuggestions(params: {
  studentProfile: StudentProfile;
  careerTitle: string;
  summary: string;
  jobDescription: string;
  skills: string[];
  forceRefresh?: boolean;
}): Promise<ProjectSuggestion[]> {
  const data = await dedupedPostJson<{ projects?: ProjectSuggestion[] }>('/api/projects/suggest', {
    studentProfile: {
      yearOfStudy: params.studentProfile.yearOfStudy,
      branch: params.studentProfile.branch,
      skillLevel: params.studentProfile.skillLevel,
      currentSkills: Array.isArray(params.studentProfile.currentSkills)
        ? params.studentProfile.currentSkills
        : [],
      areasOfInterest: Array.isArray(params.studentProfile.areasOfInterest)
        ? params.studentProfile.areasOfInterest
        : [],
    },
    activePlan: {
      careerTitle: params.careerTitle,
      summary: params.summary,
      jobDescription: params.jobDescription,
      skills: Array.isArray(params.skills) ? params.skills : [],
    },
    forceRefresh: Boolean(params.forceRefresh),
  });
  if (!Array.isArray(data?.projects) || data.projects.length === 0) {
    throw new Error('Project suggestions response was empty. Please retry.');
  }
  return data.projects;
}

export async function evaluateProjectSubmission(params: {
  studentProfile: StudentProfile;
  careerTitle: string;
  roadmapSkills: RoadmapSkill[];
  projectSpec: StudentProjectWorkspace;
  submission: ProjectSubmissionRecord;
}): Promise<ProjectEvaluationPayload> {
  const data = await postJson<{ evaluation?: ProjectEvaluationPayload }>('/api/projects/evaluate', {
    studentProfile: {
      name: params.studentProfile.name,
      yearOfStudy: params.studentProfile.yearOfStudy,
      branch: params.studentProfile.branch,
      skillLevel: params.studentProfile.skillLevel,
      currentSkills: Array.isArray(params.studentProfile.currentSkills)
        ? params.studentProfile.currentSkills
        : [],
    },
    careerTitle: params.careerTitle,
    roadmapSkills: params.roadmapSkills.map((s) => ({
      name: s.name,
      phase: s.phase,
      category: s.category,
      isCompleted: s.isCompleted,
    })),
    projectSpec: {
      title: params.projectSpec.title,
      difficultyLevel: params.projectSpec.difficultyLevel,
      problemStatement: params.projectSpec.problemStatement,
      description: params.projectSpec.description,
      skillsRequired: params.projectSpec.skillsRequired,
      technologies: params.projectSpec.technologies,
      functionalRequirements: params.projectSpec.functionalRequirements,
      expectedOutcome: params.projectSpec.expectedOutcome,
      evaluationCriteria: params.projectSpec.evaluationCriteria,
    },
    submission: {
      id: params.submission.id,
      projectTitle: params.submission.projectTitle,
      difficultyLevel: params.submission.difficultyLevel,
      careerTitle: params.submission.careerTitle,
      version: params.submission.version,
      progressPercent: params.submission.progressPercent,
      progressNotes: params.submission.progressNotes,
      completedRequirements: params.submission.completedRequirements,
      githubRepoUrl: params.submission.githubRepoUrl,
      liveDemoUrl: params.submission.liveDemoUrl,
      uploadedFiles: params.submission.uploadedFiles,
    },
  });
  if (!data?.evaluation) {
    throw new Error('Evaluation report response was empty. Please retry.');
  }
  return data.evaluation;
}
