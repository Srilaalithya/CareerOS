import { useEffect, useMemo, useState } from 'react';
import {
  addCustomRoadmapSkill,
  buildProfileFingerprint,
  createCareerPlanWithSkills,
  fetchStudentProfileById,
  generateStudentId,
  isValidStudentIdFormat,
  normalizeStudentId,
  saveCareerSuggestions,
  saveProjectEvaluationReport,
  saveProjectSuggestions,
  saveProjectWorkspace,
  saveSkillResources,
  saveStudentProfile,
  setStudentActivePlan,
  startCustomProjectWorkspace,
  startProjectWorkspace,
  submitProjectWork,
  subscribeCareerPlans,
  subscribeCareerSuggestions,
  subscribeProjectEvaluations,
  subscribeProjectSubmissions,
  subscribeProjectSuggestions,
  subscribeRoadmapSkills,
  subscribeStudentProfile,
  subscribeStudentProjects,
  updateRoadmapSkillProgress,
} from './services/careerStorage';
import {
  evaluateProjectSubmission,
  fetchCareerSuggestions,
  fetchProjectSuggestions,
  fetchSkillResources,
  generateCareerRoadmap,
} from './services/aiClient';
import type {
  AppModule,
  CareerPlan,
  CareerSuggestion,
  CareerSuggestionSet,
  ProjectDifficulty,
  ProjectEvaluationReport,
  ProjectSubmissionRecord,
  ProjectSuggestion,
  ProjectSuggestionSet,
  RoadmapPhase,
  RoadmapSkill,
  SkillCategory,
  SkillLevel,
  StudentProfile,
  StudentProjectFile,
  StudentProjectWorkspace,
  YearOfStudy,
} from './types/career';
import { formatFirestoreErrorMessage } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar } from './components/TopBar';
import { StudentLoginModule } from './components/StudentLoginModule';
import { CareerSuggestionsModule } from './components/CareerSuggestionsModule';
import { RoadmapModule } from './components/RoadmapModule';
import { SkillDevelopmentModule } from './components/SkillDevelopmentModule';
import { ProjectsModule } from './components/ProjectsModule';
import { EvaluationModule } from './components/EvaluationModule';
import { DashboardModule } from './components/DashboardModule';

const STUDENT_ID_STORAGE_KEY = 'careeros_student_id';
const MODULE_STORAGE_KEY = 'careeros_active_module';
const SKILL_STORAGE_KEY = 'careeros_selected_skill';

function getInitialStudentId(): string | null {
  const saved = window.localStorage.getItem(STUDENT_ID_STORAGE_KEY);
  if (!saved) return null;
  const normalized = normalizeStudentId(saved);
  return isValidStudentIdFormat(normalized) ? normalized : null;
}

function getInitialModule(): AppModule {
  const saved = window.localStorage.getItem(MODULE_STORAGE_KEY);
  if (
    saved === 'login' ||
    saved === 'careers' ||
    saved === 'roadmap' ||
    saved === 'skills' ||
    saved === 'projects' ||
    saved === 'evaluation' ||
    saved === 'dashboard'
  ) {
    return saved;
  }
  return 'login';
}

function CareerOSWorkspace() {
  const [studentId, setStudentId] = useState<string | null>(getInitialStudentId);
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState<boolean>(() => !getInitialStudentId());
  const [showOnboardingForm, setShowOnboardingForm] = useState(false);

  const [suggestionSet, setSuggestionSet] = useState<CareerSuggestionSet | null>(null);
  const [careerPlans, setCareerPlans] = useState<CareerPlan[]>([]);
  const [roadmapSkills, setRoadmapSkills] = useState<RoadmapSkill[]>([]);
  const [projectSuggestionSet, setProjectSuggestionSet] = useState<ProjectSuggestionSet | null>(null);
  const [projectWorkspaces, setProjectWorkspaces] = useState<StudentProjectWorkspace[]>([]);
  const [projectSubmissions, setProjectSubmissions] = useState<ProjectSubmissionRecord[]>([]);
  const [projectEvaluations, setProjectEvaluations] = useState<ProjectEvaluationReport[]>([]);
  const [pendingEvalSubmissionId, setPendingEvalSubmissionId] = useState<string | null>(null);

  const [activeModule, setActiveModule] = useState<AppModule>(getInitialModule);
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(() =>
    window.localStorage.getItem(SKILL_STORAGE_KEY)
  );
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  // Persist active studentId, module, and selected skill across refreshes
  useEffect(() => {
    if (studentId) {
      window.localStorage.setItem(STUDENT_ID_STORAGE_KEY, studentId);
    } else {
      window.localStorage.removeItem(STUDENT_ID_STORAGE_KEY);
    }
  }, [studentId]);

  useEffect(() => {
    window.localStorage.setItem(MODULE_STORAGE_KEY, activeModule);
  }, [activeModule]);

  useEffect(() => {
    if (selectedSkillId) {
      window.localStorage.setItem(SKILL_STORAGE_KEY, selectedSkillId);
    }
  }, [selectedSkillId]);

  // Subscribe to student's Firestore profile, career suggestions, and career plans
  useEffect(() => {
    if (!studentId) {
      setProfile(null);
      setProfileLoaded(true);
      setSuggestionSet(null);
      setCareerPlans([]);
      setRoadmapSkills([]);
      setProjectSuggestionSet(null);
      setProjectWorkspaces([]);
      setProjectSubmissions([]);
      setProjectEvaluations([]);
      return;
    }

    setProfileLoaded(false);

    const unsubProfile = subscribeStudentProfile(
      studentId,
      (nextProfile) => {
        if (!nextProfile) {
          // Stored ID no longer exists in Firestore
          setStudentId(null);
          setProfile(null);
          setProfileLoaded(true);
          setActiveModule('login');
          return;
        }
        setProfile(nextProfile);
        setProfileLoaded(true);
        setShowOnboardingForm(false);
      },
      (err) => setFirestoreError(err)
    );

    const unsubSuggestions = subscribeCareerSuggestions(
      studentId,
      (nextSet) => setSuggestionSet(nextSet),
      (err) => setFirestoreError(err)
    );

    const unsubPlans = subscribeCareerPlans(
      studentId,
      (nextPlans) => setCareerPlans(nextPlans),
      (err) => setFirestoreError(err)
    );

    const unsubProjects = subscribeStudentProjects(
      studentId,
      (nextProjects) => setProjectWorkspaces(nextProjects),
      (err) => setFirestoreError(err)
    );

    const unsubSubmissions = subscribeProjectSubmissions(
      studentId,
      (nextSubmissions) => setProjectSubmissions(nextSubmissions),
      (err) => setFirestoreError(err)
    );

    const unsubEvaluations = subscribeProjectEvaluations(
      studentId,
      (nextReports) => setProjectEvaluations(nextReports),
      (err) => setFirestoreError(err)
    );

    return () => {
      unsubProfile();
      unsubSuggestions();
      unsubPlans();
      unsubProjects();
      unsubSubmissions();
      unsubEvaluations();
    };
  }, [studentId]);

  const activePlan = useMemo(() => {
    if (careerPlans.length === 0) return null;
    if (profile?.activePlanId) {
      const matched = careerPlans.find((p) => p.id === profile.activePlanId);
      if (matched) return matched;
    }
    return careerPlans[0];
  }, [careerPlans, profile?.activePlanId]);

  // Subscribe to roadmapSkills and cached project suggestions for the active CareerPlan
  useEffect(() => {
    if (!studentId || !activePlan) {
      setRoadmapSkills([]);
      setProjectSuggestionSet(null);
      return;
    }

    const unsubSkills = subscribeRoadmapSkills(
      studentId,
      activePlan.id,
      (skills) => setRoadmapSkills(skills),
      (err) => setFirestoreError(err)
    );

    const unsubProjectSuggestions = subscribeProjectSuggestions(
      studentId,
      activePlan.id,
      (set) => setProjectSuggestionSet(set),
      (err) => setFirestoreError(err)
    );

    return () => {
      unsubSkills();
      unsubProjectSuggestions();
    };
  }, [studentId, activePlan?.id]);

  const handleGetStarted = () => {
    setActiveModule('login');
    setShowOnboardingForm(true);
  };

  const handleLogout = () => {
    setStudentId(null);
    setProfile(null);
    setSuggestionSet(null);
    setCareerPlans([]);
    setRoadmapSkills([]);
    setProjectSuggestionSet(null);
    setProjectWorkspaces([]);
    setProjectSubmissions([]);
    setProjectEvaluations([]);
    setPendingEvalSubmissionId(null);
    setSelectedSkillId(null);
    window.localStorage.removeItem(STUDENT_ID_STORAGE_KEY);
    window.localStorage.removeItem(SKILL_STORAGE_KEY);
    window.localStorage.removeItem(MODULE_STORAGE_KEY);
    setShowOnboardingForm(false);
    setActiveModule('login');
  };

  const handleResumeById = async (rawId: string) => {
    const normalized = normalizeStudentId(rawId);
    if (!isValidStudentIdFormat(normalized)) {
      throw new Error('Invalid Student ID format. Expected format like COS-7K9M2P4Q8R.');
    }
    const found = await fetchStudentProfileById(normalized);
    if (!found) {
      throw new Error(`No student profile found for ID "${normalized}". Check your ID or click Get Started to create a new profile.`);
    }
    setStudentId(found.studentId);
    setProfile(found);
    setShowOnboardingForm(false);
    setActiveModule(found.activePlanId ? 'roadmap' : 'careers');
  };

  const handleCreateOrSaveProfile = async (input: {
    name: string;
    yearOfStudy: YearOfStudy;
    branch: string;
    skillLevel: SkillLevel;
    currentSkills: string[];
    areasOfInterest: string[];
    careerInterests: string[];
  }) => {
    const targetId = studentId || generateStudentId();
    await saveStudentProfile(targetId, input, profile);
    if (!studentId) {
      setStudentId(targetId);
    }
    setShowOnboardingForm(false);
  };

  const handleNavigate = (target: AppModule) => {
    if (!studentId || !profile) {
      setActiveModule('login');
      return;
    }
    if (
      (target === 'roadmap' ||
        target === 'skills' ||
        target === 'projects' ||
        target === 'evaluation') &&
      !activePlan
    ) {
      setActiveModule('careers');
      return;
    }
    setActiveModule(target);
  };

  const handleGenerateSuggestions = async (forceRefresh = false) => {
    if (!studentId || !profile) throw new Error('Complete your student profile first.');
    const suggestions = await fetchCareerSuggestions(profile, forceRefresh);
    const fingerprint = buildProfileFingerprint(profile);
    await saveCareerSuggestions(studentId, fingerprint, suggestions, Boolean(suggestionSet));
  };

  const handleSelectCareer = async (career: CareerSuggestion) => {
    if (!studentId || !profile) throw new Error('Complete your student profile first.');
    const roadmap = await generateCareerRoadmap(profile, career);
    await createCareerPlanWithSkills(studentId, career, roadmap.summary, roadmap.skills);
    setSelectedSkillId(null);
    setActiveModule('roadmap');
  };

  const handleToggleChecklistItem = async (skill: RoadmapSkill, itemId: string) => {
    if (!studentId || !activePlan) return;
    const updatedChecklist = skill.checklist.map((c) =>
      c.id === itemId ? { ...c, completed: !c.completed } : c
    );
    const allDone =
      updatedChecklist.length > 0 && updatedChecklist.every((c) => c.completed);

    const newCompletedSkillsCount = roadmapSkills.reduce((count, s) => {
      const done = s.id === skill.id ? allDone : s.isCompleted;
      return count + (done ? 1 : 0);
    }, 0);

    await updateRoadmapSkillProgress(
      studentId,
      activePlan.id,
      skill.id,
      { checklist: updatedChecklist, isCompleted: allDone },
      newCompletedSkillsCount
    );
  };

  const handleToggleSkillComplete = async (skill: RoadmapSkill) => {
    if (!studentId || !activePlan) return;
    const nextCompleted = !skill.isCompleted;
    const newCompletedSkillsCount = roadmapSkills.reduce((count, s) => {
      const done = s.id === skill.id ? nextCompleted : s.isCompleted;
      return count + (done ? 1 : 0);
    }, 0);

    await updateRoadmapSkillProgress(
      studentId,
      activePlan.id,
      skill.id,
      { isCompleted: nextCompleted },
      newCompletedSkillsCount
    );
  };

  const handleSaveNotes = async (skill: RoadmapSkill, notes: string) => {
    if (!studentId || !activePlan) return;
    await updateRoadmapSkillProgress(studentId, activePlan.id, skill.id, { notes });
  };

  const handleAddChecklistItem = async (skill: RoadmapSkill, label: string) => {
    if (!studentId || !activePlan) return;
    const trimmed = label.trim().slice(0, 220);
    if (!trimmed || skill.checklist.length >= 10) return;

    const updatedChecklist = [
      ...skill.checklist,
      { id: `chk-${Date.now()}`, label: trimmed, completed: false },
    ].slice(0, 10);

    const allDone =
      updatedChecklist.length > 0 && updatedChecklist.every((c) => c.completed);

    const newCompletedSkillsCount = roadmapSkills.reduce((count, s) => {
      const done = s.id === skill.id ? allDone : s.isCompleted;
      return count + (done ? 1 : 0);
    }, 0);

    await updateRoadmapSkillProgress(
      studentId,
      activePlan.id,
      skill.id,
      { checklist: updatedChecklist, isCompleted: allDone },
      newCompletedSkillsCount
    );
  };

  const handleRemoveChecklistItem = async (skill: RoadmapSkill, itemId: string) => {
    if (!studentId || !activePlan) return;
    if (skill.checklist.length <= 1) return;

    const updatedChecklist = skill.checklist.filter((c) => c.id !== itemId);
    const allDone =
      updatedChecklist.length > 0 && updatedChecklist.every((c) => c.completed);

    const newCompletedSkillsCount = roadmapSkills.reduce((count, s) => {
      const done = s.id === skill.id ? allDone : s.isCompleted;
      return count + (done ? 1 : 0);
    }, 0);

    await updateRoadmapSkillProgress(
      studentId,
      activePlan.id,
      skill.id,
      { checklist: updatedChecklist, isCompleted: allDone },
      newCompletedSkillsCount
    );
  };

  const handleAddCustomSkill = async (input: {
    name: string;
    phase: RoadmapPhase;
    category: SkillCategory;
    estimatedHours: number;
    whyItMatters: string;
    learningOpportunity: string;
    checklistLabels: string[];
  }) => {
    if (!studentId || !activePlan) {
      throw new Error('Select a career roadmap first.');
    }
    await addCustomRoadmapSkill(studentId, activePlan.id, roadmapSkills, input);
  };

  const handleFetchAndSaveResources = async (
    skill: RoadmapSkill,
    hasExistingCache: boolean,
    signal?: AbortSignal,
    forceRefresh = false
  ) => {
    if (!studentId || !profile || !activePlan) return null;
    const data = await fetchSkillResources(
      {
        skillName: skill.name,
        careerTitle: activePlan.careerTitle,
        skillLevel: profile.skillLevel,
        phase: skill.phase,
        forceRefresh,
      },
      signal
    );
    if (signal?.aborted) {
      throw new DOMException('Request aborted', 'AbortError');
    }
    await saveSkillResources(
      studentId,
      activePlan.id,
      skill.id,
      skill.name,
      data,
      hasExistingCache
    );
    return data;
  };

  const handleGenerateProjects = async (forceRefresh = false) => {
    if (!studentId || !profile || !activePlan) return;
    const projects = await fetchProjectSuggestions({
      studentProfile: profile,
      careerTitle: activePlan.careerTitle,
      summary: activePlan.summary,
      jobDescription: activePlan.jobDescription,
      skills: roadmapSkills.map((s) => s.name),
      forceRefresh,
    });
    await saveProjectSuggestions(
      studentId,
      activePlan.id,
      activePlan.careerTitle,
      projects,
      Boolean(projectSuggestionSet)
    );
  };

  const handleStartProject = async (suggestion: ProjectSuggestion): Promise<string> => {
    if (!studentId || !activePlan) {
      throw new Error('Select a career roadmap first.');
    }
    return startProjectWorkspace(studentId, activePlan.id, activePlan.careerTitle, suggestion);
  };

  const handleCreateCustomProject = async (input: {
    title: string;
    problemStatement: string;
    description: string;
    difficultyLevel: ProjectDifficulty;
    skillsRequired: string[];
    technologies: string[];
    functionalRequirements: string[];
    expectedOutcome: string;
    evaluationCriteria: string[];
    githubRepoUrl?: string;
  }): Promise<string> => {
    if (!studentId || !activePlan) {
      throw new Error('Select a career roadmap first.');
    }
    return startCustomProjectWorkspace(studentId, activePlan.id, activePlan.careerTitle, input);
  };

  const handleSaveProject = async (
    projectId: string,
    updates: {
      title: string;
      problemStatement: string;
      description: string;
      skillsRequired: string[];
      technologies: string[];
      functionalRequirements: string[];
      expectedOutcome: string;
      evaluationCriteria: string[];
      progressPercent: number;
      progressNotes: string;
      completedRequirements: string[];
      githubRepoUrl: string;
      liveDemoUrl: string;
      uploadedFiles: StudentProjectFile[];
    }
  ) => {
    if (!studentId) return;
    await saveProjectWorkspace(studentId, projectId, updates);
  };

  const handleSubmitProject = async (
    workspace: StudentProjectWorkspace,
    submissionData: {
      title: string;
      problemStatement: string;
      description: string;
      skillsRequired: string[];
      technologies: string[];
      functionalRequirements: string[];
      expectedOutcome: string;
      evaluationCriteria: string[];
      progressPercent: number;
      progressNotes: string;
      completedRequirements: string[];
      githubRepoUrl: string;
      liveDemoUrl: string;
      uploadedFiles: StudentProjectFile[];
    }
  ) => {
    if (!studentId) return '';
    return submitProjectWork(studentId, workspace, submissionData);
  };

  const handleEvaluateSubmission = async (
    submission: ProjectSubmissionRecord
  ): Promise<string> => {
    if (!studentId || !profile) {
      throw new Error('Student profile is required before requesting an evaluation.');
    }

    const matchedWorkspace =
      projectWorkspaces.find((w) => w.id === submission.projectId) ||
      ({
        id: submission.projectId,
        studentId,
        planId: submission.planId,
        careerTitle: submission.careerTitle,
        title: submission.projectTitle,
        problemStatement: submission.projectTitle,
        description: submission.progressNotes || `Submitted ${submission.projectTitle} deliverable.`,
        difficultyLevel: submission.difficultyLevel,
        skillsRequired: roadmapSkills.slice(0, 5).map((s) => s.name),
        technologies: [],
        functionalRequirements: submission.completedRequirements || [],
        expectedOutcome: `Working ${submission.difficultyLevel} deliverable for ${submission.careerTitle}.`,
        evaluationCriteria: [
          'Requirement completion',
          'Code organization & readability',
          'Use of relevant concepts',
        ],
        status: 'submitted',
        progressPercent: submission.progressPercent,
        progressNotes: submission.progressNotes,
        completedRequirements: submission.completedRequirements,
        githubRepoUrl: submission.githubRepoUrl,
        liveDemoUrl: submission.liveDemoUrl,
        uploadedFiles: submission.uploadedFiles,
        submissionCount: submission.version,
      } satisfies StudentProjectWorkspace);

    const evaluationPayload = await evaluateProjectSubmission({
      studentProfile: profile,
      careerTitle: activePlan?.careerTitle || submission.careerTitle,
      roadmapSkills,
      projectSpec: matchedWorkspace,
      submission,
    });

    return saveProjectEvaluationReport(studentId, submission, evaluationPayload);
  };

  const resolvedModule: AppModule =
    !studentId || !profile
      ? 'login'
      : (activeModule === 'roadmap' ||
            activeModule === 'skills' ||
            activeModule === 'projects' ||
            activeModule === 'evaluation') &&
          !activePlan
        ? 'careers'
        : activeModule;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        activeModule={resolvedModule}
        onNavigate={handleNavigate}
        hasProfile={Boolean(profile)}
        hasActivePlan={Boolean(activePlan)}
        onGetStarted={handleGetStarted}
        onLogout={handleLogout}
      />

      <main className="flex-1">
        {firestoreError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
            <div
              role="alert"
              className="p-4 bg-red-50 border border-red-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-red-900"
            >
              <span>
                {formatFirestoreErrorMessage(
                  firestoreError,
                  'A temporary database sync issue occurred.'
                )}
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="text-xs font-semibold text-red-900 underline"
                >
                  Reload
                </button>
                <button
                  type="button"
                  onClick={() => setFirestoreError(null)}
                  className="text-xs font-medium text-red-800 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}
        {studentId && !profileLoaded ? (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-6 animate-pulse">
            <div className="h-8 w-64 bg-slate-200 rounded" />
            <div className="h-72 bg-white border border-slate-200 rounded-xl" />
          </div>
        ) : resolvedModule === 'login' ? (
          <StudentLoginModule
            profile={profile}
            showOnboardingForm={showOnboardingForm}
            onStartOnboarding={() => setShowOnboardingForm(true)}
            onCancelOnboarding={() => setShowOnboardingForm(false)}
            onResumeById={handleResumeById}
            onCreateOrSaveProfile={handleCreateOrSaveProfile}
            onGoToCareers={() => setActiveModule('careers')}
            onLogout={handleLogout}
          />
        ) : resolvedModule === 'careers' && profile ? (
          <CareerSuggestionsModule
            profile={profile}
            suggestionSet={suggestionSet}
            careerPlans={careerPlans}
            onGenerateSuggestions={handleGenerateSuggestions}
            onSelectCareer={handleSelectCareer}
            onOpenExistingPlan={async (planId) => {
              if (studentId) {
                await setStudentActivePlan(studentId, planId);
              }
              setActiveModule('roadmap');
            }}
            onEditProfile={() => setActiveModule('login')}
          />
        ) : resolvedModule === 'roadmap' ? (
          <RoadmapModule
            plans={careerPlans}
            activePlan={activePlan}
            skills={roadmapSkills}
            onSwitchPlan={async (planId) => {
              if (studentId) await setStudentActivePlan(studentId, planId);
            }}
            onToggleChecklistItem={handleToggleChecklistItem}
            onToggleSkillComplete={handleToggleSkillComplete}
            onSaveNotes={handleSaveNotes}
            onAddChecklistItem={handleAddChecklistItem}
            onRemoveChecklistItem={handleRemoveChecklistItem}
            onAddCustomSkill={handleAddCustomSkill}
            onOpenSkillStudio={(skillId) => {
              setSelectedSkillId(skillId);
              setActiveModule('skills');
            }}
            onGoToCareers={() => setActiveModule('careers')}
            onGoToProjects={() => setActiveModule('projects')}
          />
        ) : resolvedModule === 'skills' ? (
          <SkillDevelopmentModule
            studentId={studentId!}
            activePlan={activePlan}
            skills={roadmapSkills}
            skillLevel={profile!.skillLevel}
            selectedSkillId={selectedSkillId}
            onSelectSkillId={(skillId) => setSelectedSkillId(skillId)}
            onToggleChecklistItem={handleToggleChecklistItem}
            onSaveNotes={handleSaveNotes}
            onFetchAndSaveResources={handleFetchAndSaveResources}
            onGoToRoadmap={() => setActiveModule('roadmap')}
          />
        ) : resolvedModule === 'projects' ? (
          <ProjectsModule
            profile={profile!}
            activePlan={activePlan}
            roadmapSkills={roadmapSkills}
            suggestionSet={projectSuggestionSet}
            workspaces={projectWorkspaces}
            submissions={projectSubmissions}
            onGenerateProjects={handleGenerateProjects}
            onStartProject={handleStartProject}
            onSaveProject={handleSaveProject}
            onSubmitProject={handleSubmitProject}
            onRequestEvaluation={(submissionId) => {
              setPendingEvalSubmissionId(submissionId);
              setActiveModule('evaluation');
            }}
            onCreateCustomProject={handleCreateCustomProject}
            onGoToCareers={() => setActiveModule('careers')}
          />
        ) : resolvedModule === 'evaluation' ? (
          <EvaluationModule
            profile={profile!}
            activePlan={activePlan}
            roadmapSkills={roadmapSkills}
            workspaces={projectWorkspaces}
            submissions={projectSubmissions}
            evaluations={projectEvaluations}
            pendingSubmissionId={pendingEvalSubmissionId}
            onClearPendingSubmission={() => setPendingEvalSubmissionId(null)}
            onEvaluateSubmission={handleEvaluateSubmission}
            onOpenSkillStudio={(skillId) => {
              setSelectedSkillId(skillId);
              setActiveModule('skills');
            }}
            onGoToProjects={() => setActiveModule('projects')}
          />
        ) : (
          <DashboardModule
            profile={profile!}
            plans={careerPlans}
            activePlan={activePlan}
            roadmapSkills={roadmapSkills}
            workspaces={projectWorkspaces}
            submissions={projectSubmissions}
            evaluations={projectEvaluations}
            onSwitchPlan={async (planId) => {
              if (studentId) await setStudentActivePlan(studentId, planId);
            }}
            onNavigate={handleNavigate}
            onOpenSkillStudio={(skillId) => {
              setSelectedSkillId(skillId);
              setActiveModule('skills');
            }}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>CareerOS · College Student Career & Skill Companion</span>
          <span>
            {profile
              ? `Active Student ID: ${profile.studentId} · Progress saved to Firestore`
              : 'Profile, roadmaps, and checklist progress saved automatically'}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CareerOSWorkspace />
    </ErrorBoundary>
  );
}
