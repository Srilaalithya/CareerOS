import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Compass,
  Copy,
  FolderGit2,
  GraduationCap,
  Layers,
  User,
} from 'lucide-react';
import type {
  AppModule,
  CareerPlan,
  ProjectEvaluationReport,
  ProjectSubmissionRecord,
  RoadmapPhase,
  RoadmapSkill,
  StudentProfile,
  StudentProjectWorkspace,
} from '../types/career';
import { copyTextToClipboard } from '../utils/formatters';

const WEEKLY_HOURS_KEY = 'careeros_weekly_study_hours';

function readWeeklyHours(): number {
  try {
    const raw = window.localStorage.getItem(WEEKLY_HOURS_KEY);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 1 && num <= 60) {
      return num;
    }
  } catch {
    // Ignore localStorage unavailability
  }
  return 10;
}

interface DashboardModuleProps {
  profile: StudentProfile;
  plans: CareerPlan[];
  activePlan: CareerPlan | null;
  roadmapSkills: RoadmapSkill[];
  workspaces: StudentProjectWorkspace[];
  submissions: ProjectSubmissionRecord[];
  evaluations: ProjectEvaluationReport[];
  onSwitchPlan: (planId: string) => Promise<void>;
  onNavigate: (mod: AppModule) => void;
  onOpenSkillStudio: (skillId: string) => void;
}

const PHASES: RoadmapPhase[] = ['Foundations', 'Core Stack', 'Internship Readiness'];

export const DashboardModule: React.FC<DashboardModuleProps> = ({
  profile,
  plans,
  activePlan,
  roadmapSkills,
  workspaces,
  submissions,
  evaluations,
  onSwitchPlan,
  onNavigate,
  onOpenSkillStudio,
}) => {
  const [copiedId, setCopiedId] = useState(false);
  const [weeklyStudyHours, setWeeklyStudyHours] = useState<number>(readWeeklyHours);

  const handleChangeWeeklyHours = (hours: number) => {
    setWeeklyStudyHours(hours);
    try {
      window.localStorage.setItem(WEEKLY_HOURS_KEY, String(hours));
    } catch {
      // Ignore localStorage unavailability
    }
  };

  const handleCopyId = async () => {
    const ok = await copyTextToClipboard(profile.studentId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    }
  };

  // Skill progress metrics
  const skillMetrics = useMemo(() => {
    const totalSkills = roadmapSkills.length;
    const completedSkills = roadmapSkills.filter((s) => s.isCompleted).length;
    const skillPercent = totalSkills > 0 ? Math.round((completedSkills / totalSkills) * 100) : 0;

    let totalChecklistItems = 0;
    let completedChecklistItems = 0;
    let totalHours = 0;
    let completedHours = 0;

    for (const skill of roadmapSkills) {
      const checklist = Array.isArray(skill.checklist) ? skill.checklist : [];
      totalChecklistItems += checklist.length;
      completedChecklistItems += checklist.filter((c) => c.completed).length;
      const hrs = Number(skill.estimatedHours) || 0;
      totalHours += hrs;
      if (skill.isCompleted) {
        completedHours += hrs;
      }
    }

    const checklistPercent =
      totalChecklistItems > 0
        ? Math.round((completedChecklistItems / totalChecklistItems) * 100)
        : 0;

    const byPhase = PHASES.map((phase) => {
      const list = roadmapSkills.filter((s) => s.phase === phase);
      const done = list.filter((s) => s.isCompleted).length;
      return {
        phase,
        total: list.length,
        completed: done,
        percent: list.length > 0 ? Math.round((done / list.length) * 100) : 0,
      };
    });

    return {
      totalSkills,
      completedSkills,
      skillPercent,
      totalChecklistItems,
      completedChecklistItems,
      checklistPercent,
      totalHours,
      completedHours,
      byPhase,
    };
  }, [roadmapSkills]);

  // Project completion metrics
  const projectMetrics = useMemo(() => {
    const completedProjects = workspaces.filter((w) => w.status === 'submitted');
    const inProgressProjects = workspaces.filter((w) => w.status === 'in_progress');
    const planProjects = activePlan
      ? workspaces.filter((w) => w.planId === activePlan.id)
      : workspaces;
    const planCompleted = planProjects.filter((w) => w.status === 'submitted').length;

    const projectTarget = 3; // Beginner, Intermediate, Advanced tiers
    const projectPercent = activePlan
      ? Math.min(100, Math.round((planCompleted / projectTarget) * 100))
      : completedProjects.length > 0
        ? 100
        : 0;

    return {
      totalWorkspaces: workspaces.length,
      completedCount: completedProjects.length,
      inProgressCount: inProgressProjects.length,
      totalSubmissions: submissions.length,
      planCompleted,
      projectTarget,
      projectPercent,
    };
  }, [workspaces, submissions, activePlan]);

  // Career readiness composite progress (derived strictly from real roadmap + project milestones)
  const careerMetrics = useMemo(() => {
    if (!activePlan) {
      return {
        overallPercent: 0,
        stageLabel: 'Select a Career Path',
        evaluatedCount: evaluations.length,
        avgEvalScore:
          evaluations.length > 0
            ? Math.round(
                evaluations.reduce((sum, e) => sum + (e.overallScore || 0), 0) / evaluations.length
              )
            : null,
      };
    }

    // Weight: 65% roadmap skill completion, 35% applied project completion
    const overallPercent = Math.round(
      skillMetrics.skillPercent * 0.65 + projectMetrics.projectPercent * 0.35
    );

    const stageLabel =
      overallPercent >= 80
        ? 'Internship Ready'
        : overallPercent >= 45
          ? 'Building Applied Proof'
          : overallPercent > 0
            ? 'In Progress'
            : 'Getting Started';

    const avgEvalScore =
      evaluations.length > 0
        ? Math.round(
            evaluations.reduce((sum, e) => sum + (e.overallScore || 0), 0) / evaluations.length
          )
        : null;

    return {
      overallPercent,
      stageLabel,
      evaluatedCount: evaluations.length,
      avgEvalScore,
    };
  }, [activePlan, skillMetrics.skillPercent, projectMetrics.projectPercent, evaluations]);

  const remainingHours = Math.max(0, skillMetrics.totalHours - skillMetrics.completedHours);
  const estimatedWeeksLeft =
    remainingHours > 0 ? Math.ceil(remainingHours / Math.max(1, weeklyStudyHours)) : 0;

  const recommendedNextStep = useMemo(() => {
    if (!activePlan) {
      return {
        eyebrow: 'Recommended Next Step · Step 1',
        title: 'Discover and select your primary career roadmap',
        description:
          'Generate personalized career paths matched to your skills and branch to unlock your study roadmap and applied projects.',
        ctaLabel: 'Explore Career Paths',
        action: () => onNavigate('careers'),
      };
    }

    const evaluatedSubmissionIds = new Set(evaluations.map((e) => e.submissionId));
    const unevaluatedSub = submissions.find((s) => !evaluatedSubmissionIds.has(s.id));
    if (unevaluatedSub) {
      return {
        eyebrow: 'Recommended Next Step · Code Review',
        title: `Request AI Evaluation for "${unevaluatedSub.projectTitle}" (v${unevaluatedSub.version})`,
        description:
          'Your latest project submission has not been scored yet. Run automated checks and get rubric feedback.',
        ctaLabel: 'Open Evaluation',
        action: () => onNavigate('evaluation'),
      };
    }

    const nearlyDoneProject = workspaces.find(
      (w) => w.status === 'in_progress' && w.progressPercent >= 50
    );
    if (nearlyDoneProject) {
      return {
        eyebrow: 'Recommended Next Step · Applied Project',
        title: `Finish & submit "${nearlyDoneProject.title}" (${nearlyDoneProject.progressPercent}% done)`,
        description:
          'You are over halfway through this workspace. Complete remaining requirements and submit your GitHub repo or deliverables.',
        ctaLabel: 'Continue Project',
        action: () => onNavigate('projects'),
      };
    }

    const nextSkill = [...roadmapSkills]
      .sort((a, b) => a.priorityOrder - b.priorityOrder)
      .find((s) => !s.isCompleted);
    if (nextSkill) {
      return {
        eyebrow: `Recommended Next Step · ${nextSkill.phase}`,
        title: `Study Skill #${nextSkill.priorityOrder}: ${nextSkill.name}`,
        description: `Complete the ${nextSkill.checklist.length}-task checklist, curated free resources, and practice questions (~${nextSkill.estimatedHours} hrs).`,
        ctaLabel: 'Open in Skill Studio',
        action: () => onOpenSkillStudio(nextSkill.id),
      };
    }

    const planWorkspaces = workspaces.filter((w) => w.planId === activePlan.id);
    if (planWorkspaces.length === 0) {
      return {
        eyebrow: 'Recommended Next Step · Portfolio Proof',
        title: `Start your first ${activePlan.careerTitle} project`,
        description:
          'All roadmap skills are ready—apply what you learned in a Beginner, Intermediate, or Advanced project.',
        ctaLabel: 'Start First Project',
        action: () => onNavigate('projects'),
      };
    }

    return {
      eyebrow: 'Recommended Next Step · Milestone Reached',
      title: 'Review your project evaluations or explore a new track',
      description:
        'Your active roadmap skills and project deliverables are up to date. Check your rubric feedback or discover additional career paths.',
      ctaLabel: 'View Evaluations',
      action: () => onNavigate('evaluation'),
    };
  }, [activePlan, evaluations, submissions, workspaces, roadmapSkills, onNavigate, onOpenSkillStudio]);

  const currentSkillsList = Array.isArray(profile.currentSkills) ? profile.currentSkills : [];
  const areasList = Array.isArray(profile.areasOfInterest) ? profile.areasOfInterest : [];
  const careerInterestsList = Array.isArray(profile.careerInterests) ? profile.careerInterests : [];

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Student Overview · {profile.studentId} · {profile.yearOfStudy}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Career & Learning Dashboard
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Unified summary of your academic profile, skill mastery, completed projects, and
            overall career roadmap progress.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-auto print:hidden">
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Edit Profile
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 1. Complete Student Profile Details Card */}
      <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700 shrink-0">
              <User className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">{profile.name}</h2>
              <p className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{profile.branch}</span>
                <span aria-hidden="true">·</span>
                <span>{profile.yearOfStudy}</span>
                <span aria-hidden="true">·</span>
                <span>{profile.skillLevel} Level</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            <span className="text-xs text-slate-500">Student ID:</span>
            <code className="font-mono text-xs font-semibold text-slate-900 bg-slate-100 px-2.5 py-1.5 rounded-lg">
              {profile.studentId}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyId()}
              aria-label="Copy Student ID"
              className="p-1.5 text-slate-500 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              {copiedId ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Structured Profile Details Grid */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">Full Name</p>
            <p className="text-sm font-semibold text-slate-900">{profile.name}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">Course / Academic Branch</p>
            <p className="text-sm font-semibold text-slate-900">{profile.branch}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">Year of Study</p>
            <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              {profile.yearOfStudy}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">Student ID & Level</p>
            <p className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
              {profile.studentId}{' '}
              <span className="font-sans font-normal text-slate-500">· {profile.skillLevel}</span>
            </p>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-100 grid md:grid-cols-3 gap-5">
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1.5">Current Skills Known</p>
            <p className="text-sm text-slate-800 leading-relaxed">
              {currentSkillsList.length > 0 ? currentSkillsList.join(' · ') : 'None added yet'}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1.5">Areas of Interest</p>
            <p className="text-sm text-slate-800 leading-relaxed">
              {areasList.length > 0 ? areasList.join(' · ') : 'None added yet'}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1.5">Career Interests</p>
            <p className="text-sm text-slate-800 leading-relaxed">
              {careerInterestsList.length > 0 ? careerInterestsList.join(' · ') : 'Open to explore'}
            </p>
          </div>
        </div>
      </article>

      {/* 2. KPI Progress Strip (Skill Progress, Projects Completed, Career Progress, Evaluations) */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium">Skill Progress</span>
            <BookOpen className="w-4 h-4 text-blue-700" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {skillMetrics.skillPercent}%
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {skillMetrics.completedSkills} / {skillMetrics.totalSkills} skills
            </span>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-700 rounded-full transition-all"
              style={{ width: `${skillMetrics.skillPercent}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {skillMetrics.completedChecklistItems} / {skillMetrics.totalChecklistItems} checklist
            tasks
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium">Projects Completed</span>
            <FolderGit2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {projectMetrics.completedCount}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {projectMetrics.inProgressCount} in progress
            </span>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all"
              style={{ width: `${projectMetrics.projectPercent}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {projectMetrics.totalSubmissions} total submission
            {projectMetrics.totalSubmissions === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium">Career Progress</span>
            <Briefcase className="w-4 h-4 text-blue-700" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {careerMetrics.overallPercent}%
            </span>
            <span className="text-xs font-medium text-blue-700">{careerMetrics.stageLabel}</span>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-700 rounded-full transition-all"
              style={{ width: `${careerMetrics.overallPercent}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 truncate">
            {activePlan ? activePlan.careerTitle : 'No active career plan'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium">Evaluation Score</span>
            <Award className="w-4 h-4 text-slate-600" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {careerMetrics.avgEvalScore !== null ? `${careerMetrics.avgEvalScore}/100` : '—'}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {careerMetrics.evaluatedCount} report{careerMetrics.evaluatedCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-slate-800 rounded-full transition-all"
              style={{ width: `${careerMetrics.avgEvalScore ?? 0}%` }}
            />
          </div>
          <p className="text-xs text-slate-500">
            {careerMetrics.avgEvalScore !== null
              ? 'Average across saved reviews'
              : 'Submit & evaluate a project'}
          </p>
        </div>
      </div>

      {/* Recommended Next Step Guidance Banner */}
      <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
        <div className="flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0 mt-0.5">
            <Compass className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-800">
              {recommendedNextStep.eyebrow}
            </p>
            <h2 className="font-display text-base font-bold text-slate-900 mt-0.5">
              {recommendedNextStep.title}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed max-w-2xl">
              {recommendedNextStep.description}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={recommendedNextStep.action}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          {recommendedNextStep.ctaLabel}
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 3. Detailed Career & Skill Progress + Projects Completed */}
      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Left 7 Cols: Career Progress, Phase Breakdown & Skill Progress List */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-700" aria-hidden="true" />
                Career & Skill Roadmap Progress
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {activePlan
                  ? `Active Path: ${activePlan.careerTitle} · ${plans.length} saved plan${plans.length === 1 ? '' : 's'}`
                  : 'Generate and select a career path to start tracking skills'}
              </p>
            </div>

            {plans.length > 1 && activePlan && (
              <div>
                <label htmlFor="dashboard-plan-select" className="sr-only">
                  Switch active career plan
                </label>
                <select
                  id="dashboard-plan-select"
                  value={activePlan.id}
                  onChange={(e) => void onSwitchPlan(e.target.value)}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.careerTitle} ({p.completedSkillsCount}/{p.totalSkillsCount})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {!activePlan ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-slate-600">
                You have not chosen a career roadmap yet. Discover AI-recommended career paths
                tailored to your profile.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('careers')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Explore Career Paths
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              {/* Phase Progress Bars */}
              <div className="grid sm:grid-cols-3 gap-4">
                {skillMetrics.byPhase.map((item) => (
                  <div
                    key={item.phase}
                    className="p-4 bg-slate-50 border border-slate-200/80 rounded-lg space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">{item.phase}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {item.completed}/{item.total}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-700 rounded-full transition-all"
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500">
                      {item.percent}% complete
                    </p>
                  </div>
                ))}
              </div>

              {/* Study Pace & Completion ETA */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-700">
                  <Clock className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>
                    <strong className="text-slate-900">Study Pace &amp; ETA:</strong>{' '}
                    {remainingHours > 0 ? (
                      <>
                        <span className="font-mono font-semibold text-blue-800">
                          ~{estimatedWeeksLeft} wk{estimatedWeeksLeft === 1 ? '' : 's'} left
                        </span>{' '}
                        <span className="text-slate-500">
                          ({remainingHours} remaining hrs at {weeklyStudyHours} hrs/wk)
                        </span>
                      </>
                    ) : (
                      <span className="font-semibold text-emerald-700">
                        All {skillMetrics.totalHours} roadmap hours completed!
                      </span>
                    )}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                  <span className="text-[11px] font-medium text-slate-500 mr-1">Weekly pace:</span>
                  {[5, 10, 15, 20].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => handleChangeWeeklyHours(hrs)}
                      className={`px-2 py-1 text-[11px] font-mono rounded-md border transition-colors ${
                        weeklyStudyHours === hrs
                          ? 'bg-blue-700 text-white border-blue-700 font-semibold'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {hrs}h
                    </button>
                  ))}
                </div>
              </div>

              {/* Compact Skill Table */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-semibold text-slate-700">
                    Roadmap Skills ({skillMetrics.completedHours} / {skillMetrics.totalHours} hrs
                    completed)
                  </h3>
                  <button
                    type="button"
                    onClick={() => onNavigate('roadmap')}
                    className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
                  >
                    Open Full Roadmap
                  </button>
                </div>

                {roadmapSkills.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">Loading skills for this roadmap...</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {roadmapSkills.map((skill) => {
                      const doneTasks = skill.checklist.filter((c) => c.completed).length;
                      return (
                        <div
                          key={skill.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate flex items-center gap-2">
                              {skill.isCompleted && (
                                <CheckCircle2
                                  className="w-3.5 h-3.5 text-emerald-700 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="truncate">
                                {skill.priorityOrder}. {skill.name}
                              </span>
                            </p>
                            <p className="text-xs text-slate-500">
                              {skill.phase} ·{' '}
                              {skill.category === 'existing' ? 'Existing Skill' : 'New Skill'} ·{' '}
                              <span className="font-mono tabular-nums">
                                {doneTasks}/{skill.checklist.length} tasks
                              </span>
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => onOpenSkillStudio(skill.id)}
                            className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            Study
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Right 5 Cols: Projects Completed & Latest Evaluation Reports */}
        <aside className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                  <FolderGit2 className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  Projects Completed & Active
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {projectMetrics.completedCount} submitted · {projectMetrics.inProgressCount} in
                  progress
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0"
              >
                Open Projects
              </button>
            </div>

            {workspaces.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  No projects started yet. Pick a Beginner, Intermediate, or Advanced project to
                  build and submit.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('projects')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  Start a Project
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {workspaces.map((ws) => (
                  <div key={ws.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-600">
                        {ws.difficultyLevel} · {ws.careerTitle}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          ws.status === 'submitted' ? 'text-emerald-700' : 'text-blue-700'
                        }`}
                      >
                        {ws.status === 'submitted'
                          ? `Completed · v${ws.submissionCount}`
                          : `${ws.progressPercent}%`}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900">{ws.title}</p>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          ws.status === 'submitted' ? 'bg-emerald-600' : 'bg-blue-700'
                        }`}
                        style={{ width: `${ws.progressPercent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  Recent Evaluation Reports
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  AI code reviews & objective rubric scores
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('evaluation')}
                className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0"
              >
                View All
              </button>
            </div>

            {evaluations.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No evaluation reports yet. Submit a project and request an AI evaluation to track
                your scores here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {evaluations.slice(0, 4).map((ev) => (
                  <div
                    key={ev.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {ev.projectTitle}
                      </p>
                      <p className="text-xs text-slate-500">
                        v{ev.submissionVersion} · {ev.difficultyLevel} · {ev.careerTitle}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold tabular-nums text-blue-700 shrink-0">
                      {ev.overallScore}/100
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
};
