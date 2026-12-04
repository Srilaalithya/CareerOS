import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileCode2,
  FolderGit2,
  History,
  MinusCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type {
  CareerPlan,
  ProjectEvaluationReport,
  ProjectSubmissionRecord,
  RoadmapSkill,
  StudentProfile,
  StudentProjectWorkspace,
} from '../types/career';
import { formatFirestoreErrorMessage } from '../firebase';
import { downloadTextFile, formatFirestoreTimestamp } from '../utils/formatters';

interface EvaluationModuleProps {
  profile: StudentProfile;
  activePlan: CareerPlan | null;
  roadmapSkills: RoadmapSkill[];
  workspaces: StudentProjectWorkspace[];
  submissions: ProjectSubmissionRecord[];
  evaluations: ProjectEvaluationReport[];
  pendingSubmissionId: string | null;
  onClearPendingSubmission: () => void;
  onEvaluateSubmission: (submission: ProjectSubmissionRecord) => Promise<string>;
  onOpenSkillStudio: (skillId: string) => void;
  onGoToProjects: () => void;
}

function getScoreDescriptor(score: number): {
  label: string;
  barClass: string;
  textClass: string;
} {
  if (score >= 85) {
    return {
      label: 'Internship Ready',
      barClass: 'bg-emerald-600',
      textClass: 'text-emerald-700',
    };
  }
  if (score >= 70) {
    return {
      label: 'Strong Foundation',
      barClass: 'bg-blue-700',
      textClass: 'text-blue-700',
    };
  }
  if (score >= 50) {
    return {
      label: 'Developing',
      barClass: 'bg-amber-600',
      textClass: 'text-amber-700',
    };
  }
  return {
    label: 'Needs Revision',
    barClass: 'bg-red-600',
    textClass: 'text-red-700',
  };
}

export const EvaluationModule: React.FC<EvaluationModuleProps> = ({
  profile,
  activePlan,
  roadmapSkills,
  submissions,
  evaluations,
  pendingSubmissionId,
  onClearPendingSubmission,
  onEvaluateSubmission,
  onOpenSkillStudio,
  onGoToProjects,
}) => {
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string>('');
  const [selectedEvaluationId, setSelectedEvaluationId] = useState<string>('');
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const autoTriggeredSubmissionRef = useRef<string | null>(null);

  // Default selected submission to latest submission (or pending one from Projects page)
  useEffect(() => {
    if (pendingSubmissionId && submissions.some((s) => s.id === pendingSubmissionId)) {
      setSelectedSubmissionId(pendingSubmissionId);
      return;
    }
    if (!selectedSubmissionId && submissions.length > 0) {
      setSelectedSubmissionId(submissions[0].id);
    } else if (
      selectedSubmissionId &&
      submissions.length > 0 &&
      !submissions.some((s) => s.id === selectedSubmissionId)
    ) {
      setSelectedSubmissionId(submissions[0].id);
    }
  }, [submissions, pendingSubmissionId, selectedSubmissionId]);

  // Default selected evaluation report to newest report
  useEffect(() => {
    if (evaluations.length === 0) {
      setSelectedEvaluationId('');
      return;
    }
    if (!selectedEvaluationId || !evaluations.some((e) => e.id === selectedEvaluationId)) {
      setSelectedEvaluationId(evaluations[0].id);
    }
  }, [evaluations, selectedEvaluationId]);

  const handleRunEvaluation = async (targetSubmission?: ProjectSubmissionRecord) => {
    const target =
      targetSubmission || submissions.find((s) => s.id === selectedSubmissionId) || submissions[0];
    if (!target) return;

    setError(null);
    setBannerMessage(null);
    setEvaluating(true);
    try {
      const newEvalId = await onEvaluateSubmission(target);
      setSelectedSubmissionId(target.id);
      if (newEvalId) {
        setSelectedEvaluationId(newEvalId);
      }
      setBannerMessage(
        `Completed AI evaluation for "${target.projectTitle}" (v${target.version}) and saved report to Firestore.`
      );
    } catch (err) {
      setError(
        formatFirestoreErrorMessage(
          err,
          'Unable to evaluate this submission right now. Please click Retry.'
        )
      );
    } finally {
      setEvaluating(false);
    }
  };

  // Auto-trigger evaluation if navigated directly from Projects "Request AI Evaluation" button
  useEffect(() => {
    if (!pendingSubmissionId) return;
    const target = submissions.find((s) => s.id === pendingSubmissionId);
    if (!target) return;
    if (autoTriggeredSubmissionRef.current === pendingSubmissionId || evaluating) return;

    autoTriggeredSubmissionRef.current = pendingSubmissionId;
    onClearPendingSubmission();
    void handleRunEvaluation(target);
  }, [pendingSubmissionId, submissions]);

  const activeReport = useMemo(() => {
    if (evaluations.length === 0) return null;
    return evaluations.find((e) => e.id === selectedEvaluationId) || evaluations[0];
  }, [evaluations, selectedEvaluationId]);

  const previousReportForProject = useMemo(() => {
    if (!activeReport) return null;
    const sameProjectOthers = evaluations.filter(
      (e) => e.id !== activeReport.id && e.projectId === activeReport.projectId
    );
    if (sameProjectOthers.length === 0) return null;

    const priorVersionReports = sameProjectOthers
      .filter((e) => e.submissionVersion < activeReport.submissionVersion)
      .sort((a, b) => b.submissionVersion - a.submissionVersion);
    if (priorVersionReports.length > 0) return priorVersionReports[0];

    const activeIdx = evaluations.findIndex((e) => e.id === activeReport.id);
    return sameProjectOthers.find((e) => evaluations.indexOf(e) > activeIdx) || null;
  }, [evaluations, activeReport]);

  const selectedSubmission = useMemo(
    () => submissions.find((s) => s.id === selectedSubmissionId) || submissions[0] || null,
    [submissions, selectedSubmissionId]
  );

  const handleDownloadReport = (report: ProjectEvaluationReport) => {
    const slug = (report.projectTitle || 'project-evaluation')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const lines: string[] = [
      `# AI Evaluation Report: ${report.projectTitle} (v${report.submissionVersion})`,
      `**Student:** ${profile.name} (${profile.studentId}) | **Track:** ${report.careerTitle} | **Tier:** ${report.difficultyLevel}`,
      `**Overall Score:** ${report.overallScore} / 100 | **Evaluated:** ${formatFirestoreTimestamp(report.evaluatedAt)}`,
      '',
      '## Executive Assessment',
      report.executiveSummary,
      '',
      '## Personalized Career & Roadmap Alignment',
      report.personalizedCareerAlignment,
      '',
      '## Individual Rubric Scores',
      `- Requirement Completion: ${report.assessmentScores.requirementCompletion}/100`,
      `- Code Organization: ${report.assessmentScores.codeOrganization}/100`,
      `- Code Readability: ${report.assessmentScores.codeReadability}/100`,
      `- Use of Relevant Concepts: ${report.assessmentScores.relevantConcepts}/100`,
      `- Problem-Solving Approach: ${report.assessmentScores.problemSolvingApproach}/100`,
      `- Objective Checks & Testability: ${report.assessmentScores.automatedVerification}/100`,
      '',
      '## Automated Checks & Source Verification',
      report.sourceInspection.summary,
      ...report.automatedChecks.map(
        (c) => `- **${c.name}** (${c.category} · ${c.status}): ${c.details}`
      ),
      '',
      '## Strengths',
      ...(report.strengths.length > 0 ? report.strengths.map((s) => `- ${s}`) : ['- None recorded.']),
      '',
      '## Weaknesses',
      ...(report.weaknesses.length > 0 ? report.weaknesses.map((w) => `- ${w}`) : ['- None recorded.']),
      '',
      '## Missing Requirements',
      ...(report.missingRequirements.length > 0
        ? report.missingRequirements.map((m) => `- ${m}`)
        : ['- All documented requirements appear addressed.']),
      '',
      '## Actionable Suggestions for Improvement',
      ...report.suggestionsForImprovement.map((s, idx) => `${idx + 1}. ${s}`),
      '',
      '## Recommended Topics to Revise',
      ...(report.recommendedTopicsToRevise.length > 0
        ? report.recommendedTopicsToRevise.map(
            (r) => `- **${r.topic}**${r.roadmapMatch ? ` (Roadmap: ${r.roadmapMatch})` : ''}: ${r.reason}`
          )
        : ['- No extra revision topics flagged.']),
    ];

    downloadTextFile(`${slug || 'project'}-v${report.submissionVersion}-evaluation.md`, lines.join('\n'));
  };

  const findRoadmapSkillMatch = (topicName: string, roadmapMatch?: string): RoadmapSkill | null => {
    const candidates = [roadmapMatch || '', topicName || '']
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    for (const candidate of candidates) {
      const found = roadmapSkills.find(
        (s) =>
          s.name.toLowerCase() === candidate ||
          s.name.toLowerCase().includes(candidate) ||
          candidate.includes(s.name.toLowerCase())
      );
      if (found) return found;
    }
    return null;
  };

  if (submissions.length === 0 && evaluations.length === 0) {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <ClipboardCheck className="w-9 h-9 text-blue-700 mx-auto mb-3" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-slate-900 mb-2">
            Submit a Project to Request an AI Evaluation
          </h1>
          <p className="text-sm text-slate-600 max-w-lg mx-auto mb-6 leading-relaxed">
            Once you submit a project repository or deliverable files in the Projects workspace,
            CareerOS inspects your accessible source code, runs objective syntax and hygiene checks,
            and generates a personalized rubric evaluation report tied to your career roadmap.
          </p>
          <button
            type="button"
            onClick={onGoToProjects}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Go to Projects
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  const scoreRows = activeReport
    ? [
        {
          key: 'requirementCompletion' as const,
          label: 'Requirement Completion',
          score: activeReport.assessmentScores.requirementCompletion,
          prevScore: previousReportForProject?.assessmentScores.requirementCompletion ?? null,
        },
        {
          key: 'codeOrganization' as const,
          label: 'Code Organization',
          score: activeReport.assessmentScores.codeOrganization,
          prevScore: previousReportForProject?.assessmentScores.codeOrganization ?? null,
        },
        {
          key: 'codeReadability' as const,
          label: 'Code Readability',
          score: activeReport.assessmentScores.codeReadability,
          prevScore: previousReportForProject?.assessmentScores.codeReadability ?? null,
        },
        {
          key: 'relevantConcepts' as const,
          label: 'Use of Relevant Concepts',
          score: activeReport.assessmentScores.relevantConcepts,
          prevScore: previousReportForProject?.assessmentScores.relevantConcepts ?? null,
        },
        {
          key: 'problemSolvingApproach' as const,
          label: 'Problem-Solving Approach',
          score: activeReport.assessmentScores.problemSolvingApproach,
          prevScore: previousReportForProject?.assessmentScores.problemSolvingApproach ?? null,
        },
        {
          key: 'automatedVerification' as const,
          label: 'Objective Checks & Testability',
          score: activeReport.assessmentScores.automatedVerification,
          prevScore: previousReportForProject?.assessmentScores.automatedVerification ?? null,
        },
      ]
    : [];

  const overallMeta = activeReport ? getScoreDescriptor(activeReport.overallScore) : null;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      {/* Header & Evaluation Request Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Module 6 · AI Project Evaluation · Student ID {profile.studentId}
            {activePlan ? ` · ${activePlan.careerTitle}` : ''}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Project Evaluation & Code Feedback
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Request an AI rubric review of your submitted GitHub repository or uploaded source
            files, backed by transparent static checks and roadmap-aligned revision guidance.
          </p>
        </div>

        {/* Submission selector + Request AI Evaluation CTA */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <div className="min-w-[260px]">
            <label htmlFor="eval-submission-select" className="sr-only">
              Select project submission to evaluate
            </label>
            <select
              id="eval-submission-select"
              value={selectedSubmission?.id || ''}
              onChange={(e) => setSelectedSubmissionId(e.target.value)}
              disabled={evaluating || submissions.length === 0}
              className="w-full px-3.5 py-2.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
            >
              {submissions.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.projectTitle} (v{sub.version} · {sub.difficultyLevel})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={evaluating || !selectedSubmission}
            onClick={() => void handleRunEvaluation()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {evaluating ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Evaluating Submission...
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Request AI Evaluation
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            disabled={evaluating}
            onClick={() => void handleRunEvaluation()}
            className="text-xs font-semibold text-red-900 underline whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {bannerMessage && (
        <div
          role="status"
          className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2.5 text-sm text-emerald-900"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>{bannerMessage}</span>
        </div>
      )}

      {/* Evaluating Skeleton */}
      {evaluating && (
        <div
          aria-busy="true"
          className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5 animate-pulse"
        >
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="h-4 w-48 bg-slate-200 rounded" />
              <div className="h-7 w-72 bg-slate-200 rounded" />
            </div>
            <div className="h-12 w-24 bg-slate-200 rounded-lg" />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-16 bg-slate-100 rounded-lg" />
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Inspecting accessible GitHub/uploaded source files, running static syntax & hygiene
            checks, and generating personalized rubric feedback...
          </p>
        </div>
      )}

      {/* Main Content: Report Viewer + Stored Reports Sidebar/History */}
      {!evaluating && !activeReport ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <FolderGit2 className="w-8 h-8 text-blue-700 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-slate-900">
            Ready to Evaluate Your Submission
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Select a submitted project version above and click Request AI Evaluation to generate
            and store your structured evaluation report.
          </p>
        </div>
      ) : (
        activeReport && (
          <div className="grid lg:grid-cols-12 gap-8 items-start">
            {/* Left 8 Cols: Active Evaluation Report */}
            <div className="lg:col-span-8 space-y-6">
              {/* Overall Score & Individual Rubric Breakdown */}
              <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-slate-100">
                  <div>
                    <p className="text-xs text-slate-500 mb-1 flex flex-wrap items-center gap-2">
                      <span>Submission v{activeReport.submissionVersion}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeReport.difficultyLevel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeReport.careerTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {formatFirestoreTimestamp(activeReport.evaluatedAt)}
                      </span>
                    </p>
                    <h2 className="font-display text-2xl font-bold text-slate-900">
                      {activeReport.projectTitle}
                    </h2>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadReport(activeReport)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        Download Report (.md)
                      </button>
                      {previousReportForProject && (() => {
                        const overallDelta =
                          activeReport.overallScore - previousReportForProject.overallScore;
                        const DeltaIcon = overallDelta >= 0 ? TrendingUp : TrendingDown;
                        return (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-semibold rounded-lg border ${
                              overallDelta > 0
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : overallDelta < 0
                                  ? 'bg-red-50 text-red-800 border-red-200'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            <DeltaIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            {overallDelta > 0 ? `+${overallDelta}` : overallDelta} pts vs v
                            {previousReportForProject.submissionVersion}
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  {overallMeta && (
                    <div className="sm:text-right shrink-0">
                      <div className="font-mono text-3xl font-bold tabular-nums text-slate-900">
                        {activeReport.overallScore}
                        <span className="text-base font-normal text-slate-400"> / 100</span>
                      </div>
                      <p className={`text-xs font-semibold mt-0.5 ${overallMeta.textClass}`}>
                        {overallMeta.label}
                      </p>
                    </div>
                  )}
                </div>

                {/* Executive Summary & Career Alignment */}
                <div className="space-y-4">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 mb-1">
                      Executive Assessment
                    </h3>
                    <p className="text-sm text-slate-800 leading-relaxed">
                      {activeReport.executiveSummary}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-slate-100">
                    <h3 className="text-xs font-semibold text-slate-500 mb-1">
                      Personalized Career & Roadmap Alignment
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {activeReport.personalizedCareerAlignment}
                    </p>
                  </div>
                </div>

                {/* 6 Individual Assessment Scores */}
                <div className="pt-5 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h3 className="text-xs font-semibold text-slate-500">
                      Individual Assessment Rubric Scores
                    </h3>
                    {previousReportForProject && (
                      <span className="text-[11px] font-mono text-slate-500">
                        Deltas shown relative to v{previousReportForProject.submissionVersion}
                      </span>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-x-8 gap-y-4">
                    {scoreRows.map((row) => {
                      const meta = getScoreDescriptor(row.score);
                      const delta = row.prevScore !== null ? row.score - row.prevScore : null;
                      return (
                        <div key={row.key} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-800">{row.label}</span>
                            <span className="font-mono tabular-nums text-slate-700 flex items-center gap-1.5">
                              <span>
                                <strong className={meta.textClass}>{row.score}</strong> / 100 ·{' '}
                                {meta.label}
                              </span>
                              {delta !== null && delta !== 0 && (
                                <span
                                  className={`font-semibold ${
                                    delta > 0 ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  ({delta > 0 ? `+${delta}` : delta})
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${meta.barClass}`}
                              style={{ width: `${row.score}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </article>

              {/* Objective Automated Checks & Source Inspection */}
              <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
                <div className="pb-4 border-b border-slate-100">
                  <h3 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
                    Automated Checks & Source Verification
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    {activeReport.sourceInspection.summary}
                  </p>
                </div>

                {activeReport.sourceInspection.inspectedFiles.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-slate-500 mb-1.5">
                      Accessible Files Inspected ({activeReport.sourceInspection.inspectedFileCount}
                      ):
                    </p>
                    <p className="text-xs font-mono text-slate-700 leading-relaxed flex flex-wrap items-center gap-x-3 gap-y-1">
                      {activeReport.sourceInspection.inspectedFiles.map((filePath) => (
                        <span key={filePath} className="inline-flex items-center gap-1">
                          <FileCode2 className="w-3 h-3 text-slate-400" aria-hidden="true" />
                          {filePath}
                        </span>
                      ))}
                    </p>
                  </div>
                )}

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {activeReport.automatedChecks.map((check, idx) => {
                    const icon =
                      check.status === 'passed' ? (
                        <CheckCircle2
                          className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : check.status === 'warning' ? (
                        <AlertTriangle
                          className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : check.status === 'failed' ? (
                        <XCircle
                          className="w-4 h-4 text-red-600 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <MinusCircle
                          className="w-4 h-4 text-slate-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      );

                    const statusText =
                      check.status === 'passed'
                        ? 'Passed (Executed)'
                        : check.status === 'warning'
                          ? 'Warning (Executed)'
                          : check.status === 'failed'
                            ? 'Failed (Executed)'
                            : 'Not Executed';

                    return (
                      <div key={`${idx}-${check.name}`} className="p-4 flex items-start gap-3">
                        {icon}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {check.name}
                            </span>
                            <span className="text-xs font-medium text-slate-600">
                              {check.category} · {statusText}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                            {check.details}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>

              {/* Strengths, Weaknesses & Missing Requirements */}
              <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
                <div className="grid sm:grid-cols-2 gap-6">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2.5">Strengths</h3>
                    {activeReport.strengths.length > 0 ? (
                      <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
                        {activeReport.strengths.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">No strengths recorded.</p>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2.5">Weaknesses</h3>
                    {activeReport.weaknesses.length > 0 ? (
                      <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
                        {activeReport.weaknesses.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">No major weaknesses identified.</p>
                    )}
                  </div>
                </div>

                <div className="pt-5 border-t border-slate-100 grid sm:grid-cols-2 gap-6">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2.5">
                      Missing Requirements
                    </h3>
                    {activeReport.missingRequirements.length > 0 ? (
                      <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
                        {activeReport.missingRequirements.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-emerald-700 font-medium">
                        All documented functional requirements appear addressed.
                      </p>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2.5">
                      Areas Requiring Improvement
                    </h3>
                    {activeReport.areasRequiringImprovement.length > 0 ? (
                      <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
                        {activeReport.areasRequiringImprovement.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">No critical gaps flagged.</p>
                    )}
                  </div>
                </div>

                <div className="pt-5 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900 mb-2.5">
                    Actionable Suggestions for Improvement
                  </h3>
                  <ol className="space-y-2 text-sm text-slate-700 list-decimal pl-5">
                    {activeReport.suggestionsForImprovement.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ol>
                </div>

                {/* Recommended Topics to Revise (Connected to Roadmap & Skill Studio) */}
                <div className="pt-5 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-blue-700" aria-hidden="true" />
                    Recommended Topics to Revise
                  </h3>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {activeReport.recommendedTopicsToRevise.map((rec, idx) => {
                      const matchedSkill = findRoadmapSkillMatch(rec.topic, rec.roadmapMatch);
                      return (
                        <div
                          key={`${idx}-${rec.topic}`}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-slate-900">
                              {rec.topic}
                              {rec.roadmapMatch && (
                                <span className="text-xs font-normal text-slate-500">
                                  {' '}
                                  · Roadmap: {rec.roadmapMatch}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-slate-600 leading-relaxed">{rec.reason}</p>
                          </div>

                          {matchedSkill && (
                            <button
                              type="button"
                              onClick={() => onOpenSkillStudio(matchedSkill.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              Open in Skill Studio
                              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </article>
            </div>

            {/* Right 4 Cols: Saved Evaluation History + Quick Submit Link */}
            <aside className="lg:col-span-4 space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="pb-3 border-b border-slate-100">
                  <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                    <History className="w-4 h-4 text-blue-700" aria-hidden="true" />
                    Stored Evaluation Reports ({evaluations.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Compare evaluations across multiple project submissions
                  </p>
                </div>

                <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                  {evaluations.map((report) => {
                    const isSelected = report.id === activeReport.id;
                    const meta = getScoreDescriptor(report.overallScore);
                    return (
                      <button
                        key={report.id}
                        type="button"
                        onClick={() => setSelectedEvaluationId(report.id)}
                        className={`w-full text-left p-4 rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-blue-50/70 border-blue-600'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs mb-1">
                          <span className="font-medium text-slate-600">
                            v{report.submissionVersion} · {report.difficultyLevel}
                          </span>
                          <span className={`font-mono font-bold tabular-nums ${meta.textClass}`}>
                            {report.overallScore}/100
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 line-clamp-1">
                          {report.projectTitle}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {report.careerTitle} · {formatFirestoreTimestamp(report.evaluatedAt)}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={onGoToProjects}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Submit New Version in Projects
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </aside>
          </div>
        )
      )}
    </section>
  );
};
