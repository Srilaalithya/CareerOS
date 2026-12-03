/**
 * Architectural contracts reserved for future Project Evaluation & Feedback modules.
 * Intentionally decoupled so evaluation engines, rubric graders, and portfolio
 * reviewers can plug into CareerPlan and RoadmapSkill records without schema rewrites.
 */

export type EvaluationStatus = 'not_started' | 'awaiting_submission' | 'under_review' | 'evaluated';

export interface FutureEvaluationSlot {
  projectPromptTitle: string;
  readinessCriteria: string;
  evaluationStatus: EvaluationStatus;
}

export interface ProjectSubmissionDraft {
  id: string;
  studentId: string;
  planId: string;
  skillId: string;
  repositoryUrl?: string;
  demoUrl?: string;
  notes?: string;
  submittedAt?: string;
}

export interface ProjectEvaluationResult {
  submissionId: string;
  rubricSummary: string;
  strengths: string[];
  improvements: string[];
  internshipReadinessPassed: boolean;
}

export interface ProjectEvaluationModuleAdapter {
  isEnabled: false;
  plannedCapabilities: readonly string[];
}

export const FUTURE_PROJECT_EVALUATION_ADAPTER: ProjectEvaluationModuleAdapter = {
  isEnabled: false,
  plannedCapabilities: [
    'Practical project submission per roadmap skill',
    'Rubric-aligned automated code & architecture feedback',
    'Internship-readiness portfolio verification',
  ],
};
