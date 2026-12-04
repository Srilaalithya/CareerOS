import type {
  CareerSuggestion,
  LearningResource,
  GroundingSource,
  ProjectEvaluationPayload,
  ProjectSubmissionRecord,
  RoadmapPhase,
  RoadmapSkill,
  SkillChecklistItem,
  StudentProfile,
  StudentProjectFile,
} from '../types/career';

const ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateStudentId(): string {
  const bytes = new Uint8Array(10);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < bytes.length; i++) {
    code += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return `COS-${code}`;
}

export function normalizeStudentId(raw: string): string {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidStudentIdFormat(studentId: string): boolean {
  return /^COS-[A-Z0-9]{6,32}$/.test(studentId);
}

export function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return cleaned || `item-${Date.now()}`;
}

export function sanitizeStringArray(values: string[], maxItems: number, maxLen = 60): string[] {
  const safeValues = Array.isArray(values) ? values : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of safeValues) {
    const trimmed = String(raw ?? '').trim().slice(0, maxLen);
    if (trimmed && !seen.has(trimmed.toLowerCase())) {
      seen.add(trimmed.toLowerCase());
      out.push(trimmed);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

export function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function nonEmptyText(val: unknown, maxLen: number, fallback: string): string {
  const cleaned = String(val ?? '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback.slice(0, maxLen);
}

export function sanitizeChecklistItems(
  items: unknown,
  fallbackSkillName = 'this skill'
): SkillChecklistItem[] {
  const list = Array.isArray(items) ? items : [];
  const out: SkillChecklistItem[] = [];
  for (let i = 0; i < list.length && out.length < 10; i++) {
    const raw = list[i] as Partial<SkillChecklistItem> | string | null | undefined;
    if (typeof raw === 'string') {
      const label = raw.trim().slice(0, 220);
      if (label) {
        out.push({ id: `chk-${i + 1}`, label, completed: false });
      }
    } else if (raw && typeof raw === 'object') {
      const label = String(raw.label ?? '').trim().slice(0, 220);
      if (label) {
        out.push({
          id: sanitizeId(String(raw.id || `chk-${i + 1}`)).slice(0, 60),
          label,
          completed: Boolean(raw.completed),
        });
      }
    }
  }
  if (out.length === 0) {
    out.push({
      id: 'chk-1',
      label: `Complete foundational practice for ${fallbackSkillName}`.slice(0, 220),
      completed: false,
    });
  }
  return out;
}

export function buildProfileFingerprint(profile: StudentProfile): string {
  const skills = Array.isArray(profile?.currentSkills) ? profile.currentSkills : [];
  const areas = Array.isArray(profile?.areasOfInterest) ? profile.areasOfInterest : [];
  const careers = Array.isArray(profile?.careerInterests) ? profile.careerInterests : [];
  const parts = [
    String(profile?.yearOfStudy || ''),
    String(profile?.branch || ''),
    String(profile?.skillLevel || ''),
    [...skills].sort().join(','),
    [...areas].sort().join(','),
    [...careers].sort().join(','),
  ];
  return parts.join('|').slice(0, 155) || 'default';
}

export function sanitizeProjectFiles(files: StudentProjectFile[]): StudentProjectFile[] {
  const list = Array.isArray(files) ? files : [];
  return list.slice(0, 5).map((f) => ({
    name: nonEmptyText(f?.name, 160, 'file'),
    size: Math.max(0, Math.round(Number(f?.size) || 0)),
    mimeType: nonEmptyText(f?.mimeType, 120, 'application/octet-stream'),
    ...(f?.contentDataUrl ? { contentDataUrl: String(f.contentDataUrl).slice(0, 220000) } : {}),
    uploadedAt: nonEmptyText(f?.uploadedAt, 40, new Date().toISOString()),
  }));
}

export function buildCareerPlanDocFields(
  studentId: string,
  career: CareerSuggestion,
  summary: string,
  skillsCount: number
) {
  const careerTitle = nonEmptyText(career?.title, 140, 'Career Path');
  return {
    studentId,
    careerId: sanitizeId(career?.id || careerTitle),
    careerTitle,
    jobDescription: nonEmptyText(
      career?.jobDescription,
      2000,
      `Target engineering and internship readiness path for ${careerTitle}.`
    ),
    summary: nonEmptyText(
      summary || career?.fitSummary,
      2000,
      `Personalized priority-ordered skill roadmap for ${careerTitle}.`
    ),
    totalSkillsCount: clampInt(skillsCount, 0, 30, 0),
    completedSkillsCount: 0,
    architectureVersion: '1.0',
    evaluationModuleReady: false,
  };
}

export function buildRoadmapSkillDocFields(
  studentId: string,
  planId: string,
  skill: Omit<RoadmapSkill, 'studentId' | 'planId' | 'createdAt' | 'updatedAt'>,
  index: number
) {
  const skillName = nonEmptyText(skill?.name, 120, `Skill ${index + 1}`);
  const validPhase: RoadmapPhase =
    skill?.phase === 'Foundations' ||
    skill?.phase === 'Core Stack' ||
    skill?.phase === 'Internship Readiness'
      ? skill.phase
      : index < 3
        ? 'Foundations'
        : index < 6
          ? 'Core Stack'
          : 'Internship Readiness';
  const category = skill?.category === 'existing' ? 'existing' : 'required';

  return {
    skillId: sanitizeId(`${index + 1}-${skill?.id || skillName}`),
    docData: {
      studentId,
      planId,
      name: skillName,
      phase: validPhase,
      priorityOrder: clampInt(index + 1, 1, 50, index + 1),
      category,
      whyItMatters: nonEmptyText(
        skill?.whyItMatters,
        1000,
        `${skillName} is a core milestone in the ${validPhase} phase.`
      ),
      learningOpportunity: nonEmptyText(
        skill?.learningOpportunity,
        1000,
        `Apply ${skillName} in a hands-on exercise or portfolio mini-project.`
      ),
      estimatedHours: clampInt(skill?.estimatedHours, 1, 500, 12),
      checklist: sanitizeChecklistItems(skill?.checklist, skillName),
      notes: String(skill?.notes || '').slice(0, 4000),
      isCompleted: Boolean(skill?.isCompleted),
      futureEvaluationSlot: skill?.futureEvaluationSlot || {
        projectPromptTitle: `${skillName.slice(0, 80)} Practical Build`,
        readinessCriteria: `Demonstrate working understanding of ${skillName.slice(0, 80)}.`,
        evaluationStatus: 'not_started' as const,
      },
    },
  };
}

export function buildSkillResourcesDocFields(
  skillName: string,
  data: {
    studySummary: string;
    resources: LearningResource[];
    groundingSources: GroundingSource[];
  }
) {
  const safeName = nonEmptyText(skillName, 120, 'Skill');
  return {
    skillName: safeName,
    studySummary: nonEmptyText(
      data?.studySummary,
      4000,
      `Curated free study path and references for ${safeName}.`
    ),
    resources: (Array.isArray(data?.resources) ? data.resources : []).slice(0, 15),
    groundingSources: (Array.isArray(data?.groundingSources) ? data.groundingSources : []).slice(0, 15),
  };
}

export function buildProjectEvaluationDocFields(
  studentId: string,
  submission: ProjectSubmissionRecord,
  evaluation: ProjectEvaluationPayload
) {
  const safeSubmissionId = sanitizeId(submission.id);
  const safeProjectId = sanitizeId(submission.projectId);
  const safePlanId = sanitizeId(submission.planId);
  const careerTitle = nonEmptyText(submission.careerTitle, 140, 'Career Path');
  const projectTitle = nonEmptyText(submission.projectTitle, 160, 'Student Project');

  return {
    studentId,
    submissionId: safeSubmissionId,
    projectId: safeProjectId,
    planId: safePlanId,
    careerTitle,
    projectTitle,
    difficultyLevel: submission.difficultyLevel,
    submissionVersion: clampInt(submission.version, 1, 200, 1),
    overallScore: clampInt(evaluation.overallScore, 0, 100, 60),
    assessmentScores: {
      requirementCompletion: clampInt(evaluation.assessmentScores?.requirementCompletion, 0, 100, 60),
      codeOrganization: clampInt(evaluation.assessmentScores?.codeOrganization, 0, 100, 60),
      codeReadability: clampInt(evaluation.assessmentScores?.codeReadability, 0, 100, 60),
      relevantConcepts: clampInt(evaluation.assessmentScores?.relevantConcepts, 0, 100, 60),
      problemSolvingApproach: clampInt(evaluation.assessmentScores?.problemSolvingApproach, 0, 100, 60),
      automatedVerification: clampInt(evaluation.assessmentScores?.automatedVerification, 0, 100, 50),
    },
    executiveSummary: nonEmptyText(
      evaluation.executiveSummary,
      2000,
      `Project evaluation summary for ${projectTitle}.`
    ),
    personalizedCareerAlignment: nonEmptyText(
      evaluation.personalizedCareerAlignment,
      2000,
      `Aligned with your active ${careerTitle} roadmap.`
    ),
    strengths: sanitizeStringArray(evaluation.strengths, 10, 320),
    weaknesses: sanitizeStringArray(evaluation.weaknesses, 10, 320),
    missingRequirements: sanitizeStringArray(evaluation.missingRequirements, 15, 320),
    areasRequiringImprovement: sanitizeStringArray(evaluation.areasRequiringImprovement, 10, 320),
    suggestionsForImprovement: sanitizeStringArray(evaluation.suggestionsForImprovement, 12, 360),
    recommendedTopicsToRevise: (Array.isArray(evaluation.recommendedTopicsToRevise)
      ? evaluation.recommendedTopicsToRevise
      : []
    )
      .slice(0, 10)
      .map((t) => ({
        topic: nonEmptyText(t?.topic, 120, careerTitle),
        reason: nonEmptyText(t?.reason, 320, 'Review core concepts for this project.'),
        roadmapMatch: String(t?.roadmapMatch || '').trim().slice(0, 120),
      })),
    automatedChecks: (Array.isArray(evaluation.automatedChecks) ? evaluation.automatedChecks : [])
      .slice(0, 10)
      .map((c) => ({
        name: nonEmptyText(c?.name, 120, 'Check'),
        category: nonEmptyText(c?.category, 80, 'Verification'),
        executed: Boolean(c?.executed),
        status:
          c?.status === 'passed' ||
          c?.status === 'warning' ||
          c?.status === 'failed' ||
          c?.status === 'not_executed'
            ? c.status
            : ('not_executed' as const),
        details: String(c?.details || '').slice(0, 400),
      })),
    sourceInspection: {
      githubAccessible: Boolean(evaluation.sourceInspection?.githubAccessible),
      inspectedFileCount: clampInt(evaluation.sourceInspection?.inspectedFileCount, 0, 100, 0),
      inspectedFiles: sanitizeStringArray(evaluation.sourceInspection?.inspectedFiles || [], 15, 160),
      summary: String(evaluation.sourceInspection?.summary || '').slice(0, 1000),
    },
  };
}
