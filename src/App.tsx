import { useEffect, useMemo, useState } from 'react';
import {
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
  LearningResource,
  ProjectEvaluationReport,
  ProjectSubmissionRecord,
  ProjectSuggestion,
  ProjectSuggestionSet,
  RecentStudentEntry,
  RoadmapSkill,
  SkillLevel,
  SkillResourceCache,
  StudentProfile,
  StudentProjectFile,
  StudentProjectWorkspace,
  YearOfStudy,
} from './types/career';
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
const RECENT_STUDENTS_STORAGE_KEY = 'careeros_recent_students';

function getInitialStudentId(): string | null {
  const saved = window.localStorage.getItem(STUDENT_ID_STORAGE_KEY);
  if (!saved) return null;
  const normalized = normalizeStudentId(saved);
  return isValidStudentIdFormat(normalized) ? normalized : null;
}

function loadRecentStudents(): RecentStudentEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STUDENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentStudentEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as RecentStudentEntry).studentId === 'string' &&
          isValidStudentIdFormat((item as RecentStudentEntry).studentId)
      )
      .slice(0, 3);
  } catch {
    return [];
  }
}

function saveRecentStudentsList(list: RecentStudentEntry[]) {
  try {
    window.localStorage.setItem(RECENT_STUDENTS_STORAGE_KEY, JSON.stringify(list.slice(0, 3)));
  } catch {
    // Ignore storage quota errors
  }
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
  const [suggestionsLoaded, setSuggestionsLoaded] = useState(false);
  const [careerPlans, setCareerPlans] = useState<CareerPlan[]>([]);
  const [roadmapSkills, setRoadmapSkills] = useState<RoadmapSkill[]>([]);
  const [projectSuggestionSet, setProjectSuggestionSet] = useState<ProjectSuggestionSet | null>(null);
  const [projectSuggestionsLoaded, setProjectSuggestionsLoaded] = useState(false);
  const [projectWorkspaces, setProjectWorkspaces] = useState<StudentProjectWorkspace[]>([]);
  const [projectSubmissions, setProjectSubmissions] = useState<ProjectSubmissionRecord[]>([]);
  const [projectEvaluations, setProjectEvaluations] = useState<ProjectEvaluationReport[]>([]);
  const [pendingEvalSubmissionId, setPendingEvalSubmissionId] = useState<string | null>(null);

  const [activeModule, setActiveModule] = useState<AppModule>(getInitialModule);
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(() =>
    window.localStorage.getItem(SKILL_STORAGE_KEY)
  );
  const [recentStudents, setRecentStudents] = useState<RecentStudentEntry[]>(loadRecentStudents);
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  const rememberRecentStudent = (entry: RecentStudentEntry) => {
    setRecentStudents((prev) => {
      const next = [entry, ...prev.filter((item) => item.studentId !== entry.studentId)].slice(
        0,
        3
      );
      saveRecentStudentsList(next);
      return next;
    });
  };

  const handleRemoveRecentStudent = (targetId: string) => {
    setRecentStudents((prev) => {
      const next = prev.filter((item) => item.studentId !== targetId);
      saveRecentStudentsList(next);
      return next;
    });
  };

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
      setSuggestionsLoaded(false);
      setCareerPlans([]);
      setRoadmapSkills([]);
      setProjectSuggestionSet(null);
      setProjectSuggestionsLoaded(false);
      setProjectWorkspaces([]);
      setProjectSubmissions([]);
      setProjectEvaluations([]);
      return;
    }

    setProfileLoaded(false);
    setSuggestionsLoaded(false);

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
        rememberRecentStudent({
          studentId: nextProfile.studentId,
          name: nextProfile.name,
          branch: nextProfile.branch || '',
        });
      },
      (err) => setFirestoreError(err)
    );

    const unsubSuggestions = subscribeCareerSuggestions(
      studentId,
      (nextSet) => {
        setSuggestionSet(nextSet);
        setSuggestionsLoaded(true);
      },
      (err) => {
        setSuggestionsLoaded(true);
        setFirestoreError(err);
      }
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
      setProjectSuggestionsLoaded(false);
      return;
    }

    setProjectSuggestionsLoaded(false);

    const unsubSkills = subscribeRoadmapSkills(
      studentId,
      activePlan.id,
      (skills) => setRoadmapSkills(skills),
      (err) => setFirestoreError(err)
    );

    const unsubProjectSuggestions = subscribeProjectSuggestions(
      studentId,
      activePlan.id,
      (set) => {
        setProjectSuggestionSet(set);
        setProjectSuggestionsLoaded(true);
      },
      (err) => {
        setProjectSuggestionsLoaded(true);
        setFirestoreError(err);
      }
    );

    return () => {
      unsubSkills();
      unsubProjectSuggestions();
    };
  }, [studentId, activePlan?.id]);

  if (firestoreError) {
    throw firestoreError;
  }

  const handleGetStarted = () => {
    setLogoutNotice(null);
    setActiveModule('login');
    setShowOnboardingForm(true);
  };

  const handleLogout = () => {
    if (profile) {
      rememberRecentStudent({
        studentId: profile.studentId,
        name: profile.name,
        branch: profile.branch || '',
      });
      setLogoutNotice(
        `Signed out of ${profile.name}'s session. Your progress stays saved under Student ID ${profile.studentId}.`
      );
    } else {
      setLogoutNotice('Signed out successfully.');
    }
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
    window.localStorage.removeItem(MODULE_STORAGE_KEY);
    window.localStorage.removeItem(SKILL_STORAGE_KEY);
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
    setLogoutNotice(null);
    setStudentId(found.studentId);
    setProfile(found);
    rememberRecentStudent({
      studentId: found.studentId,
      name: found.name,
      branch: found.branch || '',
    });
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

  const handleGenerateSuggestions = async () => {
    if (!studentId || !profile) throw new Error('Complete your student profile first.');
    const suggestions = await fetchCareerSuggestions(profile);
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

  const handleAddChecklistItem = async (skill: RoadmapSkill, label: string) => {
    if (!studentId || !activePlan) return;
    const cleanedLabel = label.trim().slice(0, 220);
    if (!cleanedLabel || skill.checklist.length >= 10) return;

    const updatedChecklist = [
      ...skill.checklist,
      {
        id: `chk-custom-${Date.now()}`,
        label: cleanedLabel,
        completed: false,
      },
    ];

    const newCompletedSkillsCount = roadmapSkills.reduce((count, s) => {
      const done = s.id === skill.id ? false : s.isCompleted;
      return count + (done ? 1 : 0);
    }, 0);

    await updateRoadmapSkillProgress(
      studentId,
      activePlan.id,
      skill.id,
      { checklist: updatedChecklist, isCompleted: false },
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

  const handleFetchAndSaveResources = async (
    skill: RoadmapSkill,
    hasExistingCache: boolean,
    signal?: AbortSignal
  ) => {
    if (!studentId || !profile || !activePlan) return null;
    const data = await fetchSkillResources(
      {
        skillName: skill.name,
        careerTitle: activePlan.careerTitle,
        skillLevel: profile.skillLevel,
        phase: skill.phase,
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

  const handleAddCustomResource = async (
    skill: RoadmapSkill,
    existingCache: SkillResourceCache | null,
    resource: LearningResource
  ) => {
    if (!studentId || !activePlan) return;
    const currentResources = existingCache?.resources || [];
    const currentSources = existingCache?.groundingSources || [];
    const nextResources = [resource, ...currentResources].slice(0, 15);
    const nextSources = [{ title: resource.title, url: resource.url }, ...currentSources].slice(
      0,
      15
    );
    await saveSkillResources(
      studentId,
      activePlan.id,
      skill.id,
      skill.name,
      {
        studySummary:
          existingCache?.studySummary ||
          `Curated study references and student bookmarks for ${skill.name}.`,
        resources: nextResources,
        groundingSources: nextSources,
      },
      Boolean(existingCache)
    );
  };

  const handleGenerateProjects = async () => {
    if (!studentId || !profile || !activePlan) return;
    const projects = await fetchProjectSuggestions({
      studentProfile: profile,
      careerTitle: activePlan.careerTitle,
      summary: activePlan.summary,
      jobDescription: activePlan.jobDescription,
      skills: roadmapSkills.map((s) => s.name),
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
        studentName={profile?.name}
        studentId={profile?.studentId}
        onGetStarted={handleGetStarted}
        onLogout={handleLogout}
      />

      <main className="flex-1">
        {studentId && !profileLoaded ? (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-6 animate-pulse">
            <div className="h-8 w-64 bg-slate-200 rounded" />
            <div className="h-72 bg-white border border-slate-200 rounded-xl" />
          </div>
        ) : resolvedModule === 'login' ? (
          <StudentLoginModule
            profile={profile}
            showOnboardingForm={showOnboardingForm}
            logoutNotice={logoutNotice}
            onDismissLogoutNotice={() => setLogoutNotice(null)}
            recentStudents={recentStudents}
            onRemoveRecentStudent={handleRemoveRecentStudent}
            onStartOnboarding={() => {
              setLogoutNotice(null);
              setShowOnboardingForm(true);
            }}
            onCancelOnboarding={() => setShowOnboardingForm(false)}
            onResumeById={handleResumeById}
            onCreateOrSaveProfile={handleCreateOrSaveProfile}
            onGoToCareers={() => setActiveModule('careers')}
          />
        ) : resolvedModule === 'careers' && profile ? (
          <CareerSuggestionsModule
            profile={profile}
            suggestionSet={suggestionSet}
            suggestionsLoaded={suggestionsLoaded}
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
            onAddChecklistItem={handleAddChecklistItem}
            onToggleSkillComplete={handleToggleSkillComplete}
            onOpenSkillStudio={(skillId) => {
              setSelectedSkillId(skillId);
              setActiveModule('skills');
            }}
            onGoToCareers={() => setActiveModule('careers')}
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
            onAddCustomResource={handleAddCustomResource}
            onGoToRoadmap={() => setActiveModule('roadmap')}
          />
        ) : resolvedModule === 'projects' ? (
          <ProjectsModule
            profile={profile!}
            activePlan={activePlan}
            roadmapSkills={roadmapSkills}
            suggestionSet={projectSuggestionSet}
            suggestionsLoaded={projectSuggestionsLoaded}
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
