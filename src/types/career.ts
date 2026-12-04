import type { FutureEvaluationSlot } from './projectEvaluation';

export type YearOfStudy = '1st Year' | '2nd Year' | '3rd Year' | '4th Year' | 'Graduate';
export type SkillLevel = 'Beginner' | 'Intermediate' | 'Advanced';
export type RoadmapPhase = 'Foundations' | 'Core Stack' | 'Internship Readiness';
export type SkillCategory = 'existing' | 'required';
export type AppModule =
  | 'login'
  | 'careers'
  | 'roadmap'
  | 'skills'
  | 'projects'
  | 'evaluation'
  | 'dashboard';

export interface StudentProfile {
  studentId: string;
  name: string;
  yearOfStudy: YearOfStudy;
  branch: string;
  skillLevel: SkillLevel;
  currentSkills: string[];
  areasOfInterest: string[];
  careerInterests: string[];
  activePlanId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RecentStudentEntry {
  studentId: string;
  name: string;
  branch: string;
}

export interface CareerSuggestion {
  id: string;
  title: string;
  fitSummary: string;
  jobDescription: string;
  requiredSkills: string[];
  matchedSkills: string[];
  missingSkills: string[];
  difficultyLevel: 'Accessible Now' | 'Moderate Ramp-Up' | 'Stretch Goal';
  internshipOutlook: string;
}

export interface CareerSuggestionSet {
  studentId: string;
  profileFingerprint: string;
  suggestions: CareerSuggestion[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CareerPlan {
  id: string;
  studentId: string;
  careerId: string;
  careerTitle: string;
  jobDescription: string;
  summary: string;
  totalSkillsCount: number;
  completedSkillsCount: number;
  architectureVersion: string;
  evaluationModuleReady: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SkillChecklistItem {
  id: string;
  label: string;
  completed: boolean;
}

export interface RoadmapSkill {
  id: string;
  studentId: string;
  planId: string;
  name: string;
  phase: RoadmapPhase;
  priorityOrder: number;
  category: SkillCategory;
  whyItMatters: string;
  learningOpportunity: string;
  estimatedHours: number;
  checklist: SkillChecklistItem[];
  notes: string;
  isCompleted: boolean;
  futureEvaluationSlot?: FutureEvaluationSlot;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type LearningResourceType = 'Course' | 'Video Lecture' | 'Documentation' | 'Interactive Practice' | 'Article';

export interface LearningResource {
  title: string;
  url: string;
  provider: string;
  type: LearningResourceType;
  isFree: boolean;
  description: string;
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface SkillPracticeQuestion {
  id: string;
  question: string;
  difficulty: 'Core' | 'Applied' | 'Scenario';
  conceptTested: string;
  modelAnswer: string;
  talkingPoints: string[];
}

export interface SkillResourceCache {
  studentId: string;
  planId: string;
  skillId: string;
  skillName: string;
  studySummary: string;
  resources: LearningResource[];
  groundingSources: GroundingSource[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ProjectDifficulty = 'Beginner' | 'Intermediate' | 'Advanced';
export type ProjectWorkStatus = 'not_started' | 'in_progress' | 'submitted';

export interface ProjectSuggestion {
  id: string;
  title: string;
  problemStatement: string;
  description: string;
  difficultyLevel: ProjectDifficulty;
  skillsRequired: string[];
  technologies: string[];
  functionalRequirements: string[];
  expectedOutcome: string;
  evaluationCriteria: string[];
}

export interface ProjectSuggestionSet {
  id: string;
  studentId: string;
  planId: string;
  careerTitle: string;
  projects: ProjectSuggestion[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentProjectFile {
  name: string;
  size: number;
  mimeType: string;
  contentDataUrl?: string;
  uploadedAt: string;
}

export interface StudentProjectWorkspace {
  id: string;
  studentId: string;
  planId: string;
  careerTitle: string;
  title: string;
  problemStatement: string;
  description: string;
  difficultyLevel: ProjectDifficulty;
  skillsRequired: string[];
  technologies: string[];
  functionalRequirements: string[];
  expectedOutcome: string;
  evaluationCriteria: string[];
  status: ProjectWorkStatus;
  progressPercent: number;
  progressNotes: string;
  completedRequirements: string[];
  githubRepoUrl: string;
  liveDemoUrl: string;
  uploadedFiles: StudentProjectFile[];
  submissionCount: number;
  startedAt?: unknown;
  lastSubmittedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectSubmissionRecord {
  id: string;
  studentId: string;
  projectId: string;
  planId: string;
  careerTitle: string;
  projectTitle: string;
  difficultyLevel: ProjectDifficulty;
  version: number;
  githubRepoUrl: string;
  liveDemoUrl: string;
  progressNotes: string;
  progressPercent: number;
  completedRequirements: string[];
  uploadedFiles: StudentProjectFile[];
  status: 'submitted';
  submittedAt?: unknown;
}

export interface EvaluationAssessmentScores {
  requirementCompletion: number;
  codeOrganization: number;
  codeReadability: number;
  relevantConcepts: number;
  problemSolvingApproach: number;
  automatedVerification: number;
}

export interface EvaluationTopicRecommendation {
  topic: string;
  reason: string;
  roadmapMatch?: string;
}

export interface EvaluationAutomatedCheck {
  name: string;
  category: string;
  executed: boolean;
  status: 'passed' | 'warning' | 'failed' | 'not_executed';
  details: string;
}

export interface EvaluationSourceInspection {
  githubAccessible: boolean;
  inspectedFileCount: number;
  inspectedFiles: string[];
  summary: string;
}

export interface ProjectEvaluationPayload {
  overallScore: number;
  assessmentScores: EvaluationAssessmentScores;
  executiveSummary: string;
  personalizedCareerAlignment: string;
  strengths: string[];
  weaknesses: string[];
  missingRequirements: string[];
  areasRequiringImprovement: string[];
  suggestionsForImprovement: string[];
  recommendedTopicsToRevise: EvaluationTopicRecommendation[];
  automatedChecks: EvaluationAutomatedCheck[];
  sourceInspection: EvaluationSourceInspection;
}

export interface ProjectEvaluationReport extends ProjectEvaluationPayload {
  id: string;
  studentId: string;
  submissionId: string;
  projectId: string;
  planId: string;
  careerTitle: string;
  projectTitle: string;
  difficultyLevel: ProjectDifficulty;
  submissionVersion: number;
  evaluatedAt?: unknown;
}
