import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  FolderGit2,
  History,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CareerPlan,
  ProjectDifficulty,
  ProjectSubmissionRecord,
  ProjectSuggestion,
  ProjectSuggestionSet,
  RoadmapSkill,
  StudentProfile,
  StudentProjectFile,
  StudentProjectWorkspace,
} from '../types/career';
import { buildProjectWorkspaceId } from '../services/careerStorage';
import { formatFirestoreErrorMessage } from '../firebase';
import {
  copyTextToClipboard,
  downloadTextFile,
  formatBytes,
  formatFirestoreTimestamp,
  isValidGitHubRepoUrl,
  isValidHttpsUrl,
  splitCsv,
  splitLines,
} from '../utils/formatters';

interface ProjectsModuleProps {
  profile: StudentProfile;
  activePlan: CareerPlan | null;
  roadmapSkills: RoadmapSkill[];
  suggestionSet: ProjectSuggestionSet | null;
  workspaces: StudentProjectWorkspace[];
  submissions: ProjectSubmissionRecord[];
  onGenerateProjects: (forceRefresh?: boolean) => Promise<void>;
  onStartProject: (suggestion: ProjectSuggestion) => Promise<string>;
  onSaveProject: (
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
  ) => Promise<void>;
  onSubmitProject: (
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
  ) => Promise<string | void>;
  onRequestEvaluation?: (submissionId: string) => void;
  onCreateCustomProject: (input: {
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
  }) => Promise<string>;
  onGoToCareers: () => void;
}

const SUPPORTED_EXTENSIONS = [
  '.zip',
  '.pdf',
  '.md',
  '.txt',
  '.json',
  '.py',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.html',
  '.css',
  '.sql',
  '.ipynb',
  '.csv',
];

const MAX_FILES_PER_PROJECT = 5;
const MAX_SINGLE_FILE_BYTES = 100 * 1024; // 100 KB per file
const MAX_TOTAL_FILES_BYTES = 350 * 1024; // 350 KB total to keep Firestore docs comfortably below 1 MB

async function downloadProjectFile(file: StudentProjectFile): Promise<void> {
  if (!file.contentDataUrl || !file.contentDataUrl.startsWith('data:')) return;
  const response = await fetch(file.contentDataUrl);
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = file.name || 'project-file';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export const ProjectsModule: React.FC<ProjectsModuleProps> = ({
  profile,
  activePlan,
  suggestionSet,
  workspaces,
  submissions,
  onGenerateProjects,
  onStartProject,
  onSaveProject,
  onSubmitProject,
  onRequestEvaluation,
  onCreateCustomProject,
  onGoToCareers,
}) => {
  const [selectedDifficulty, setSelectedDifficulty] = useState<ProjectDifficulty>('Beginner');
  const [selectedCustomWorkspaceId, setSelectedCustomWorkspaceId] = useState<string | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // Custom project creation modal/panel state
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [creatingCustom, setCreatingCustom] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customDifficulty, setCustomDifficulty] = useState<ProjectDifficulty>('Intermediate');
  const [customProblem, setCustomProblem] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [customTechCsv, setCustomTechCsv] = useState('');
  const [customReqsText, setCustomReqsText] = useState('');
  const [customGithub, setCustomGithub] = useState('');

  const [startingProject, setStartingProject] = useState(false);
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [submittingWork, setSubmittingWork] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [showReadmeGenerator, setShowReadmeGenerator] = useState(false);
  const [copiedReadme, setCopiedReadme] = useState(false);
  const [historyScope, setHistoryScope] = useState<'project' | 'all'>('all');
  const [lastSubmittedId, setLastSubmittedId] = useState<string | null>(null);

  // Workspace editable state
  const [titleDraft, setTitleDraft] = useState('');
  const [problemDraft, setProblemDraft] = useState('');
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [skillsDraft, setSkillsDraft] = useState('');
  const [technologiesDraft, setTechnologiesDraft] = useState('');
  const [requirementsDraft, setRequirementsDraft] = useState('');
  const [outcomeDraft, setOutcomeDraft] = useState('');
  const [criteriaDraft, setCriteriaDraft] = useState('');

  const [progressPercent, setProgressPercent] = useState(0);
  const [progressNotes, setProgressNotes] = useState('');
  const [completedRequirements, setCompletedRequirements] = useState<string[]>([]);
  const [githubRepoUrl, setGithubRepoUrl] = useState('');
  const [liveDemoUrl, setLiveDemoUrl] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<StudentProjectFile[]>([]);

  const autoRequestedPlanId = useRef<string | null>(null);

  const suggestedProjects = useMemo(() => {
    const raw = Array.isArray(suggestionSet?.projects) ? suggestionSet.projects : [];
    const order: ProjectDifficulty[] = ['Beginner', 'Intermediate', 'Advanced'];
    return [...raw].sort(
      (a, b) => order.indexOf(a.difficultyLevel) - order.indexOf(b.difficultyLevel)
    );
  }, [suggestionSet]);

  const customWorkspaces = useMemo(() => {
    if (!activePlan) return [];
    const suggestedIds = new Set(
      suggestedProjects.map((proj) => buildProjectWorkspaceId(activePlan.id, proj))
    );
    return workspaces.filter(
      (w) => w.planId === activePlan.id && (w.id.startsWith('custom-') || !suggestedIds.has(w.id))
    );
  }, [workspaces, suggestedProjects, activePlan?.id]);

  const activeSuggestion = useMemo(() => {
    if (suggestedProjects.length === 0) return null;
    return (
      suggestedProjects.find((p) => p.difficultyLevel === selectedDifficulty) ||
      suggestedProjects[0]
    );
  }, [suggestedProjects, selectedDifficulty]);

  const activeWorkspace = useMemo(() => {
    if (!activePlan) return null;
    if (selectedCustomWorkspaceId) {
      const custom = workspaces.find((w) => w.id === selectedCustomWorkspaceId);
      if (custom) return custom;
    }
    if (!activeSuggestion) return null;
    const expectedId = buildProjectWorkspaceId(activePlan.id, activeSuggestion);
    return (
      workspaces.find((w) => w.id === expectedId) ||
      workspaces.find(
        (w) =>
          w.planId === activePlan.id &&
          !w.id.startsWith('custom-') &&
          w.difficultyLevel === activeSuggestion.difficultyLevel
      ) ||
      null
    );
  }, [activePlan, activeSuggestion, workspaces, selectedCustomWorkspaceId]);

  // Auto-generate 3 project suggestions for the active plan if not cached yet
  useEffect(() => {
    if (
      activePlan &&
      suggestionSet === null &&
      !loadingSuggestions &&
      autoRequestedPlanId.current !== activePlan.id
    ) {
      autoRequestedPlanId.current = activePlan.id;
      void handleRefreshSuggestions(false);
    }
  }, [activePlan?.id, suggestionSet]);

  // Sync draft form whenever user switches difficulty card or workspace updates
  useEffect(() => {
    setBannerMessage(null);
    setError(null);
    setEditingDetails(false);
    setShowReadmeGenerator(false);

    if (activeWorkspace) {
      setTitleDraft(activeWorkspace.title);
      setProblemDraft(activeWorkspace.problemStatement);
      setDescriptionDraft(activeWorkspace.description);
      setSkillsDraft((activeWorkspace.skillsRequired || []).join(', '));
      setTechnologiesDraft((activeWorkspace.technologies || []).join(', '));
      setRequirementsDraft((activeWorkspace.functionalRequirements || []).join('\n'));
      setOutcomeDraft(activeWorkspace.expectedOutcome);
      setCriteriaDraft((activeWorkspace.evaluationCriteria || []).join('\n'));
      setProgressPercent(activeWorkspace.progressPercent || 0);
      setProgressNotes(activeWorkspace.progressNotes || '');
      setCompletedRequirements(
        Array.isArray(activeWorkspace.completedRequirements)
          ? activeWorkspace.completedRequirements
          : []
      );
      setGithubRepoUrl(activeWorkspace.githubRepoUrl || '');
      setLiveDemoUrl(activeWorkspace.liveDemoUrl || '');
      setUploadedFiles(
        Array.isArray(activeWorkspace.uploadedFiles) ? activeWorkspace.uploadedFiles : []
      );
    } else if (activeSuggestion) {
      setTitleDraft(activeSuggestion.title);
      setProblemDraft(activeSuggestion.problemStatement);
      setDescriptionDraft(activeSuggestion.description);
      setSkillsDraft((activeSuggestion.skillsRequired || []).join(', '));
      setTechnologiesDraft((activeSuggestion.technologies || []).join(', '));
      setRequirementsDraft((activeSuggestion.functionalRequirements || []).join('\n'));
      setOutcomeDraft(activeSuggestion.expectedOutcome);
      setCriteriaDraft((activeSuggestion.evaluationCriteria || []).join('\n'));
      setProgressPercent(0);
      setProgressNotes('');
      setCompletedRequirements([]);
      setGithubRepoUrl('');
      setLiveDemoUrl('');
      setUploadedFiles([]);
    }
  }, [activeWorkspace?.id, activeWorkspace?.updatedAt, activeSuggestion?.id]);

  const handleRefreshSuggestions = async (forceRefresh = false) => {
    if (!activePlan) return;
    setError(null);
    setLoadingSuggestions(true);
    try {
      await onGenerateProjects(forceRefresh);
    } catch (err) {
      setError(
        formatFirestoreErrorMessage(err, 'Unable to generate project suggestions right now.')
      );
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const handleStart = async (suggestion: ProjectSuggestion) => {
    setError(null);
    setBannerMessage(null);
    setStartingProject(true);
    try {
      await onStartProject(suggestion);
      setBannerMessage(`Started "${suggestion.title}". Track progress and submit below.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to start project workspace.'));
    } finally {
      setStartingProject(false);
    }
  };

  const handleCreateCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBannerMessage(null);
    if (!customTitle.trim()) {
      setError('Enter a project title.');
      return;
    }
    if (customGithub.trim() && !isValidGitHubRepoUrl(customGithub)) {
      setError('Enter a valid HTTPS repository URL (e.g., https://github.com/username/repo).');
      return;
    }

    setCreatingCustom(true);
    try {
      const techs = splitCsv(customTechCsv);
      const reqs = splitLines(customReqsText);
      const newProjectId = await onCreateCustomProject({
        title: customTitle.trim(),
        difficultyLevel: customDifficulty,
        problemStatement: customProblem.trim(),
        description: customDescription.trim(),
        skillsRequired: techs,
        technologies: techs,
        functionalRequirements: reqs,
        expectedOutcome: '',
        evaluationCriteria: [],
        githubRepoUrl: customGithub.trim(),
      });
      setSelectedCustomWorkspaceId(newProjectId);
      setCustomTitle('');
      setCustomProblem('');
      setCustomDescription('');
      setCustomTechCsv('');
      setCustomReqsText('');
      setCustomGithub('');
      setShowCustomForm(false);
      setBannerMessage('Created custom project workspace. Track progress and submit when ready.');
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to create custom project workspace.'));
    } finally {
      setCreatingCustom(false);
    }
  };

  const buildPayloadFromDraft = () => {
    const reqList = splitLines(requirementsDraft);
    const criteriaList = splitLines(criteriaDraft);
    const skillsList = splitCsv(skillsDraft);
    const techList = splitCsv(technologiesDraft);

    return {
      title: titleDraft.trim() || activeSuggestion?.title || 'Student Project',
      problemStatement:
        problemDraft.trim() || activeSuggestion?.problemStatement || 'Project problem statement',
      description:
        descriptionDraft.trim() || activeSuggestion?.description || 'Project description',
      skillsRequired:
        skillsList.length > 0 ? skillsList : activeSuggestion?.skillsRequired || [],
      technologies:
        techList.length > 0 ? techList : activeSuggestion?.technologies || [],
      functionalRequirements:
        reqList.length > 0 ? reqList : activeSuggestion?.functionalRequirements || [],
      expectedOutcome:
        outcomeDraft.trim() || activeSuggestion?.expectedOutcome || 'Completed project deliverable',
      evaluationCriteria:
        criteriaList.length > 0 ? criteriaList : activeSuggestion?.evaluationCriteria || [],
      progressPercent,
      progressNotes,
      completedRequirements,
      githubRepoUrl: githubRepoUrl.trim(),
      liveDemoUrl: liveDemoUrl.trim(),
      uploadedFiles,
    };
  };

  const handleToggleRequirement = (reqText: string) => {
    const reqList = splitLines(requirementsDraft);
    const next = completedRequirements.includes(reqText)
      ? completedRequirements.filter((item) => item !== reqText)
      : [...completedRequirements, reqText];
    setCompletedRequirements(next);
    if (reqList.length > 0) {
      const doneInList = reqList.filter((r) => next.includes(r)).length;
      setProgressPercent(Math.round((doneInList / reqList.length) * 100));
    }
  };

  const handleFileSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setError(null);
    const nextFiles = [...uploadedFiles];
    let currentTotalBytes = nextFiles.reduce((sum, f) => sum + f.size, 0);

    for (const file of files) {
      if (nextFiles.length >= MAX_FILES_PER_PROJECT) {
        setError(`You can attach up to ${MAX_FILES_PER_PROJECT} supported files per project.`);
        break;
      }

      const lower = file.name.toLowerCase();
      const hasSupportedExt = SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
      if (!hasSupportedExt) {
        setError(
          `Unsupported file "${file.name}". Allowed: ${SUPPORTED_EXTENSIONS.join(', ')}`
        );
        continue;
      }

      if (file.size > MAX_SINGLE_FILE_BYTES) {
        setError(
          `File "${file.name}" exceeds the 100 KB per-file limit for direct Firestore storage.`
        );
        continue;
      }

      if (currentTotalBytes + file.size > MAX_TOTAL_FILES_BYTES) {
        setError(
          `Total attached files exceed 350 KB limit. Remove an older file or share a GitHub link for larger bundles.`
        );
        break;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
        reader.readAsDataURL(file);
      });

      const entry: StudentProjectFile = {
        name: file.name.slice(0, 160),
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        contentDataUrl: dataUrl,
        uploadedAt: new Date().toISOString(),
      };

      const existingIdx = nextFiles.findIndex((f) => f.name === entry.name);
      if (existingIdx >= 0) {
        currentTotalBytes -= nextFiles[existingIdx].size;
        nextFiles[existingIdx] = entry;
      } else {
        nextFiles.push(entry);
      }
      currentTotalBytes += file.size;
    }

    setUploadedFiles(nextFiles);
  };

  const handleRemoveFile = (fileName: string) => {
    setUploadedFiles((prev) => prev.filter((f) => f.name !== fileName));
  };

  const handleSaveProgressAndDetails = async () => {
    if (!activeWorkspace) return;
    setError(null);
    setBannerMessage(null);

    if (githubRepoUrl.trim() && !isValidGitHubRepoUrl(githubRepoUrl)) {
      setError('Enter a valid HTTPS repository URL (e.g., https://github.com/username/project-name).');
      return;
    }
    if (liveDemoUrl.trim() && !isValidHttpsUrl(liveDemoUrl)) {
      setError('Live demo URL must start with https://');
      return;
    }

    setSavingWorkspace(true);
    try {
      await onSaveProject(activeWorkspace.id, buildPayloadFromDraft());
      setEditingDetails(false);
      setBannerMessage('Project progress and details saved to Firestore.');
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to save project progress.'));
    } finally {
      setSavingWorkspace(false);
    }
  };

  const handleSubmitCompletedWork = async () => {
    if (!activeWorkspace) return;
    setError(null);
    setBannerMessage(null);

    const hasRepo = githubRepoUrl.trim().length > 0;
    const hasFiles = uploadedFiles.length > 0;

    if (!hasRepo && !hasFiles) {
      setError('Provide a GitHub repository URL or attach at least one supported project file before submitting.');
      return;
    }
    if (hasRepo && !isValidGitHubRepoUrl(githubRepoUrl)) {
      setError('Enter a valid HTTPS repository URL (e.g., https://github.com/username/project-name).');
      return;
    }
    if (liveDemoUrl.trim() && !isValidHttpsUrl(liveDemoUrl)) {
      setError('Live demo URL must start with https://');
      return;
    }

    setSubmittingWork(true);
    try {
      const submissionId = await onSubmitProject(activeWorkspace, buildPayloadFromDraft());
      setEditingDetails(false);
      setLastSubmittedId(typeof submissionId === 'string' ? submissionId : null);
      setBannerMessage(
        `Submitted work (v${(activeWorkspace.submissionCount || 0) + 1}) and logged in Submission History.`
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to submit project work.'));
    } finally {
      setSubmittingWork(false);
    }
  };

  const visibleSubmissions = useMemo(() => {
    if (historyScope === 'project' && activeWorkspace) {
      return submissions.filter((s) => s.projectId === activeWorkspace.id);
    }
    return submissions;
  }, [submissions, historyScope, activeWorkspace?.id]);

  if (!activePlan) {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <FolderGit2 className="w-9 h-9 text-blue-700 mx-auto mb-3" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-slate-900 mb-2">
            Select a Career Roadmap to Unlock Projects
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
            CareerOS generates Beginner, Intermediate, and Advanced hands-on projects aligned with
            your active career roadmap and saves your submissions to your student profile.
          </p>
          <button
            type="button"
            onClick={onGoToCareers}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
          >
            Explore Career Paths
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  const displayedSkills = activeWorkspace ? activeWorkspace.skillsRequired : activeSuggestion?.skillsRequired || [];
  const displayedTech = activeWorkspace ? activeWorkspace.technologies : activeSuggestion?.technologies || [];
  const displayedReqs = activeWorkspace ? activeWorkspace.functionalRequirements : activeSuggestion?.functionalRequirements || [];
  const displayedCriteria = activeWorkspace ? activeWorkspace.evaluationCriteria : activeSuggestion?.evaluationCriteria || [];

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Module 5 · Applied Projects · Student ID {profile.studentId} · {activePlan.careerTitle}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Hands-On Career Projects & Submissions
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Build across Beginner, Intermediate, and Advanced tiers, save milestone progress, and
            submit your GitHub repository or deliverables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowCustomForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Custom Project
          </button>
          <button
            type="button"
            onClick={() => void handleRefreshSuggestions(true)}
            disabled={loadingSuggestions}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingSuggestions ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loadingSuggestions ? 'Generating Projects...' : 'Regenerate 3 Projects'}
          </button>
        </div>
      </div>

      {/* Add Custom Project Panel */}
      {showCustomForm && (
        <form
          onSubmit={(e) => void handleCreateCustomSubmit(e)}
          className="bg-white border border-blue-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Add Custom Portfolio or Coursework Project
              </h2>
              <p className="text-xs text-slate-500">
                Submit any personal, hackathon, or college project under {activePlan.careerTitle} for rubric tracking & AI review.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              aria-label="Close custom project form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Project Title
              </label>
              <input
                type="text"
                required
                maxLength={160}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="e.g., Campus Lost & Found Tracker API"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Difficulty Tier
              </label>
              <select
                value={customDifficulty}
                onChange={(e) => setCustomDifficulty(e.target.value as ProjectDifficulty)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Problem Statement
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                value={customProblem}
                onChange={(e) => setCustomProblem(e.target.value)}
                placeholder="What user or technical problem does this project solve?"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Project Description
              </label>
              <textarea
                rows={2}
                maxLength={3000}
                value={customDescription}
                onChange={(e) => setCustomDescription(e.target.value)}
                placeholder="Architecture, core user flows, and key engineering components..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Technologies & Skills (comma-separated)
              </label>
              <input
                type="text"
                value={customTechCsv}
                onChange={(e) => setCustomTechCsv(e.target.value)}
                placeholder="React, TypeScript, Express, PostgreSQL"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                GitHub Repository URL (optional)
              </label>
              <input
                type="url"
                maxLength={500}
                value={customGithub}
                onChange={(e) => setCustomGithub(e.target.value)}
                placeholder="https://github.com/username/repo"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Functional Requirements (one per line, optional)
            </label>
            <textarea
              rows={3}
              value={customReqsText}
              onChange={(e) => setCustomReqsText(e.target.value)}
              placeholder={'User authentication and profile validation\nREST API endpoints with clean error handling\nUnit tests and README setup guide'}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingCustom}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {creatingCustom ? 'Creating...' : 'Create Project Workspace'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {!suggestedProjects.length && (
            <button
              type="button"
              onClick={() => void handleRefreshSuggestions(true)}
              className="text-xs font-semibold text-red-900 underline whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {bannerMessage && (
        <div
          role="status"
          className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-emerald-900"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{bannerMessage}</span>
          </div>
          {lastSubmittedId && onRequestEvaluation && (
            <button
              type="button"
              onClick={() => onRequestEvaluation(lastSubmittedId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Request AI Evaluation
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Loading skeleton */}
      {loadingSuggestions && suggestedProjects.length === 0 ? (
        <div className="grid md:grid-cols-3 gap-5 animate-pulse" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="h-4 w-24 bg-slate-200 rounded" />
              <div className="h-6 w-3/4 bg-slate-200 rounded" />
              <div className="h-14 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : suggestedProjects.length > 0 && activeSuggestion ? (
        <>
          {/* 3 Difficulty Selector Cards */}
          <div className="grid md:grid-cols-3 gap-5">
            {suggestedProjects.map((proj) => {
              const expectedId = buildProjectWorkspaceId(activePlan.id, proj);
              const ws =
                workspaces.find((w) => w.id === expectedId) ||
                workspaces.find(
                  (w) =>
                    w.planId === activePlan.id &&
                    !w.id.startsWith('custom-') &&
                    w.difficultyLevel === proj.difficultyLevel
                );
              const isSelected =
                !selectedCustomWorkspaceId && activeSuggestion.difficultyLevel === proj.difficultyLevel;
              const statusLabel = !ws
                ? 'Not Started'
                : ws.status === 'submitted'
                  ? `Submitted · v${ws.submissionCount}`
                  : `In Progress · ${ws.progressPercent}%`;

              return (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => {
                    setSelectedCustomWorkspaceId(null);
                    setSelectedDifficulty(proj.difficultyLevel);
                  }}
                  className={`text-left p-5 rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    isSelected
                      ? 'bg-blue-50/60 border-blue-600'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <p className="text-xs text-slate-500 mb-1.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700">
                      {proj.difficultyLevel} Level
                    </span>
                    <span
                      className={`font-mono tabular-nums ${
                        ws?.status === 'submitted'
                          ? 'text-emerald-700 font-medium'
                          : ws
                            ? 'text-blue-700 font-medium'
                            : 'text-slate-500'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </p>
                  <h2 className="font-display text-base font-bold text-slate-900 mb-1.5 line-clamp-2">
                    {ws ? ws.title : proj.title}
                  </h2>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {ws ? ws.problemStatement : proj.problemStatement}
                  </p>
                </button>
              );
            })}
          </div>

          {customWorkspaces.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                Custom Projects ({customWorkspaces.length}):
              </span>
              {customWorkspaces.map((cw) => {
                const isSelected = selectedCustomWorkspaceId === cw.id;
                return (
                  <button
                    key={cw.id}
                    type="button"
                    onClick={() => setSelectedCustomWorkspaceId(cw.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-blue-50 text-blue-800 border-blue-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {cw.title}{' '}
                    <span className="font-mono text-[11px] text-slate-500">
                      ({cw.status === 'submitted' ? `v${cw.submissionCount}` : `${cw.progressPercent}%`})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Selected Project Specification & Active Workspace */}
          <div className="grid lg:grid-cols-12 gap-8 items-start">
            {/* Left 7 cols: Full Project Specification (all 9 required attributes) */}
            <article className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-100">
                <div>
                  <p className="text-xs text-slate-500 mb-1">
                    Difficulty Level:{' '}
                    <strong className="text-slate-800">
                      {activeWorkspace ? activeWorkspace.difficultyLevel : activeSuggestion.difficultyLevel}
                    </strong>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {activeWorkspace
                        ? activeWorkspace.status === 'submitted'
                          ? `Submitted (v${activeWorkspace.submissionCount})`
                          : 'Active Workspace'
                        : 'Suggested Brief'}
                    </span>
                  </p>
                  <h2 className="font-display text-2xl font-bold text-slate-900">
                    {activeWorkspace ? activeWorkspace.title : activeSuggestion.title}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowReadmeGenerator((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      showReadmeGenerator
                        ? 'bg-blue-50 text-blue-800 border border-blue-200'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    {showReadmeGenerator ? 'Hide README' : 'Starter README.md'}
                  </button>

                  {!activeWorkspace ? (
                    <button
                      type="button"
                      disabled={startingProject}
                      onClick={() => void handleStart(activeSuggestion)}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      {startingProject ? 'Starting...' : 'Start Project'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingDetails((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      {editingDetails ? 'Close Editor' : 'Update Project Details'}
                    </button>
                  )}
                </div>
              </div>

              {showReadmeGenerator && (() => {
                const readmeTitle = activeWorkspace ? activeWorkspace.title : activeSuggestion.title;
                const readmeDifficulty = activeWorkspace
                  ? activeWorkspace.difficultyLevel
                  : activeSuggestion.difficultyLevel;
                const readmeProblem = activeWorkspace
                  ? activeWorkspace.problemStatement
                  : activeSuggestion.problemStatement;
                const readmeDesc = activeWorkspace
                  ? activeWorkspace.description
                  : activeSuggestion.description;
                const readmeOutcome = activeWorkspace
                  ? activeWorkspace.expectedOutcome
                  : activeSuggestion.expectedOutcome;

                const readmeLines: string[] = [
                  `# ${readmeTitle}`,
                  '',
                  `> **Career Track:** ${activePlan.careerTitle} | **Tier:** ${readmeDifficulty} | **Author:** ${profile.name} (${profile.studentId})`,
                  '',
                  '## Problem Statement',
                  readmeProblem,
                  '',
                  '## Overview & Architecture',
                  readmeDesc,
                  '',
                ];

                if (displayedTech.length > 0 || displayedSkills.length > 0) {
                  readmeLines.push('## Tech Stack & Core Skills');
                  if (displayedTech.length > 0) {
                    readmeLines.push(`- **Technologies:** ${displayedTech.join(', ')}`);
                  }
                  if (displayedSkills.length > 0) {
                    readmeLines.push(`- **Skills Practiced:** ${displayedSkills.join(', ')}`);
                  }
                  readmeLines.push('');
                }

                if (displayedReqs.length > 0) {
                  readmeLines.push('## Functional Requirements');
                  for (const req of displayedReqs) {
                    const done = completedRequirements.includes(req);
                    readmeLines.push(`- [${done ? 'x' : ' '}] ${req}`);
                  }
                  readmeLines.push('');
                }

                if (readmeOutcome) {
                  readmeLines.push('## Expected Outcome');
                  readmeLines.push(readmeOutcome);
                  readmeLines.push('');
                }

                if (displayedCriteria.length > 0) {
                  readmeLines.push('## Evaluation Rubric Criteria');
                  for (const crit of displayedCriteria) {
                    readmeLines.push(`- ${crit}`);
                  }
                  readmeLines.push('');
                }

                if (liveDemoUrl.trim()) {
                  readmeLines.push('## Live Demo');
                  readmeLines.push(`- ${liveDemoUrl.trim()}`);
                  readmeLines.push('');
                }

                if (progressNotes.trim()) {
                  readmeLines.push('## Implementation & Build Notes');
                  readmeLines.push(progressNotes.trim());
                  readmeLines.push('');
                }

                const readmeMarkdown = readmeLines.join('\n').trim();

                return (
                  <div className="bg-slate-50 border border-blue-200 rounded-xl p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <FileText className="w-4 h-4 text-blue-700" aria-hidden="true" />
                          Starter README.md Generator
                        </h3>
                        <p className="text-xs text-slate-600">
                          Ready-to-commit documentation built from your requirements checklist, stack, and build notes.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextToClipboard(readmeMarkdown);
                            if (ok) {
                              setCopiedReadme(true);
                              window.setTimeout(() => setCopiedReadme(false), 2000);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                        >
                          {copiedReadme ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                              Copied README
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              Copy README
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadTextFile('README.md', readmeMarkdown)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          Download README.md
                        </button>
                      </div>
                    </div>
                    <pre className="bg-white border border-slate-200 rounded-lg p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                      {readmeMarkdown}
                    </pre>
                  </div>
                );
              })()}

              {editingDetails && activeWorkspace ? (
                <div className="space-y-4 bg-slate-50 border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-bold text-slate-900">
                    Update Project Details
                  </h3>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Project Title
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Problem Statement
                    </label>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={problemDraft}
                      onChange={(e) => setProblemDraft(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Project Description
                    </label>
                    <textarea
                      rows={3}
                      maxLength={3000}
                      value={descriptionDraft}
                      onChange={(e) => setDescriptionDraft(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Skills Required (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={skillsDraft}
                        onChange={(e) => setSkillsDraft(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Technologies to Use (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={technologiesDraft}
                        onChange={(e) => setTechnologiesDraft(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Functional Requirements (one per line)
                    </label>
                    <textarea
                      rows={4}
                      value={requirementsDraft}
                      onChange={(e) => setRequirementsDraft(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Expected Outcome
                    </label>
                    <textarea
                      rows={2}
                      maxLength={1500}
                      value={outcomeDraft}
                      onChange={(e) => setOutcomeDraft(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Evaluation Criteria (one per line)
                    </label>
                    <textarea
                      rows={3}
                      value={criteriaDraft}
                      onChange={(e) => setCriteriaDraft(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingDetails(false)}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingWorkspace}
                      onClick={() => void handleSaveProgressAndDetails()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" aria-hidden="true" />
                      {savingWorkspace ? 'Saving...' : 'Save Updated Details'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Problem Statement & Project Description */}
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-1">
                        Problem Statement
                      </h3>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {activeWorkspace
                          ? activeWorkspace.problemStatement
                          : activeSuggestion.problemStatement}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-1">
                        Project Description
                      </h3>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {activeWorkspace
                          ? activeWorkspace.description
                          : activeSuggestion.description}
                      </p>
                    </div>
                  </div>

                  {/* Skills Required & Technologies to Use */}
                  <div className="grid sm:grid-cols-2 gap-5 border-t border-slate-100 pt-5">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-1.5">
                        Skills Required
                      </h3>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {displayedSkills.join(' · ')}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-1.5">
                        Technologies to Use
                      </h3>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {displayedTech.join(' · ')}
                      </p>
                    </div>
                  </div>

                  {/* Functional Requirements */}
                  <div className="border-t border-slate-100 pt-5">
                    <div className="flex items-center justify-between gap-4 mb-2.5">
                      <h3 className="text-xs font-semibold text-slate-700">
                        Functional Requirements
                      </h3>
                      {activeWorkspace && (
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          {
                            displayedReqs.filter((r) => completedRequirements.includes(r))
                              .length
                          }{' '}
                          / {displayedReqs.length} met
                        </span>
                      )}
                    </div>

                    {activeWorkspace ? (
                      <div className="space-y-2">
                        {displayedReqs.map((req, idx) => {
                          const checked = completedRequirements.includes(req);
                          return (
                            <label
                              key={`${idx}-${req}`}
                              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-slate-50 border-slate-200 text-slate-500'
                                  : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleRequirement(req)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                              />
                              <span
                                className={`text-sm leading-snug ${
                                  checked ? 'line-through text-slate-500' : 'text-slate-800'
                                }`}
                              >
                                {req}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                        {displayedReqs.map((req, idx) => (
                          <li key={`${idx}-${req}`}>{req}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Expected Outcome & Evaluation Criteria */}
                  <div className="border-t border-slate-100 pt-5 space-y-4">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-1">
                        Expected Outcome
                      </h3>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {activeWorkspace
                          ? activeWorkspace.expectedOutcome
                          : activeSuggestion.expectedOutcome}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-1.5">
                        Evaluation Criteria
                      </h3>
                      <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                        {displayedCriteria.map((criterion, idx) => (
                          <li key={`${idx}-${criterion}`}>{criterion}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </>
              )}
            </article>

            {/* Right 5 cols: Save Progress, File Upload, GitHub Submission */}
            <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              {!activeWorkspace ? (
                <div className="py-6 text-center space-y-3">
                  <FolderGit2 className="w-8 h-8 text-blue-700 mx-auto" aria-hidden="true" />
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Start This Project to Track & Submit
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
                    Click Start Project to initialize a saved workspace under your Student ID (
                    {profile.studentId}) where you can track progress, upload deliverables, and
                    submit your GitHub link.
                  </p>
                  <button
                    type="button"
                    disabled={startingProject}
                    onClick={() => void handleStart(activeSuggestion)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    {startingProject ? 'Starting...' : `Start ${activeSuggestion.difficultyLevel} Project`}
                  </button>
                </div>
              ) : (
                <>
                  <div className="pb-4 border-b border-slate-100 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        Build Progress & Submission
                      </h3>
                      <p className="text-xs text-slate-500">
                        Associated with {profile.name} ({profile.studentId})
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold tabular-nums text-blue-700">
                      {progressPercent}%
                    </span>
                  </div>

                  {/* Progress Slider */}
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5">
                      <label htmlFor="project-progress-range" className="font-medium">
                        Completion Progress
                      </label>
                      <span className="font-mono tabular-nums">{progressPercent}%</span>
                    </div>
                    <input
                      id="project-progress-range"
                      type="range"
                      min={0}
                      max={100}
                      value={progressPercent}
                      onChange={(e) => setProgressPercent(Number(e.target.value))}
                      className="w-full accent-blue-700"
                    />
                  </div>

                  {/* Progress Notes */}
                  <div>
                    <label
                      htmlFor="project-progress-notes"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Build Log & Implementation Notes
                    </label>
                    <textarea
                      id="project-progress-notes"
                      rows={3}
                      maxLength={4000}
                      value={progressNotes}
                      onChange={(e) => setProgressNotes(e.target.value)}
                      placeholder="Summarize architecture choices, challenges solved, or test results..."
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  {/* GitHub Repository URL & Optional Demo URL */}
                  <div>
                    <label
                      htmlFor="github-repo-url"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      GitHub Repository URL
                    </label>
                    <input
                      id="github-repo-url"
                      type="url"
                      maxLength={500}
                      value={githubRepoUrl}
                      onChange={(e) => setGithubRepoUrl(e.target.value)}
                      placeholder="https://github.com/username/project-repo"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="live-demo-url"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Live Demo / Video Walkthrough URL (optional)
                    </label>
                    <input
                      id="live-demo-url"
                      type="url"
                      maxLength={500}
                      value={liveDemoUrl}
                      onChange={(e) => setLiveDemoUrl(e.target.value)}
                      placeholder="https://your-demo-link.vercel.app"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  {/* Supported Project Files Upload */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-medium text-slate-700">
                        Supported Project Files ({uploadedFiles.length}/{MAX_FILES_PER_PROJECT})
                      </span>
                      <span className="text-[11px] text-slate-500">Max 100 KB / file</span>
                    </div>

                    <label className="flex flex-col items-center justify-center gap-1.5 p-4 border border-dashed border-slate-300 hover:border-blue-600 rounded-lg bg-slate-50 hover:bg-blue-50/40 cursor-pointer transition-colors text-center">
                      <Upload className="w-4 h-4 text-blue-700" aria-hidden="true" />
                      <span className="text-xs font-medium text-slate-800">
                        Attach code, report, or archive files
                      </span>
                      <span className="text-[11px] text-slate-500">
                        .zip, .pdf, .md, .txt, .json, .py, .js, .ts, .tsx, .html, .css, .sql, .ipynb, .csv
                      </span>
                      <input
                        type="file"
                        multiple
                        accept={SUPPORTED_EXTENSIONS.join(',')}
                        onChange={(e) => void handleFileSelection(e)}
                        className="sr-only"
                      />
                    </label>

                    {uploadedFiles.length > 0 && (
                      <ul className="mt-3 divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white">
                        {uploadedFiles.map((file) => (
                          <li
                            key={file.name}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileCode2
                                className="w-3.5 h-3.5 text-slate-500 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate font-medium text-slate-800">
                                {file.name}
                              </span>
                              <span className="font-mono tabular-nums text-slate-400 shrink-0">
                                {formatBytes(file.size)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {file.contentDataUrl && (
                                <button
                                  type="button"
                                  onClick={() => void downloadProjectFile(file)}
                                  title={`Download ${file.name}`}
                                  className="p-1 text-slate-500 hover:text-blue-700 rounded"
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveFile(file.name)}
                                title={`Remove ${file.name}`}
                                className="p-1 text-slate-400 hover:text-red-700 rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Workspace Action Buttons */}
                  <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      disabled={savingWorkspace || submittingWork}
                      onClick={() => void handleSaveProgressAndDetails()}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" aria-hidden="true" />
                      {savingWorkspace ? 'Saving...' : 'Save Progress'}
                    </button>

                    <button
                      type="button"
                      disabled={savingWorkspace || submittingWork}
                      onClick={() => void handleSubmitCompletedWork()}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      {submittingWork ? 'Submitting...' : 'Submit Completed Work'}
                    </button>
                  </div>
                </>
              )}
            </aside>
          </div>
        </>
      ) : null}

      {/* Submission History Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-blue-700" aria-hidden="true" />
              Project Submission History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              All submissions saved in Firestore for Student ID {profile.studentId}
            </p>
          </div>

          {activeWorkspace && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setHistoryScope('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  historyScope === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Submissions ({submissions.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryScope('project')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  historyScope === 'project'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                This Project (
                {submissions.filter((s) => s.projectId === activeWorkspace.id).length})
              </button>
            </div>
          )}
        </div>

        {visibleSubmissions.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            No project submissions recorded yet. Start a project above and submit your GitHub
            repository or project files to build your submission history.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleSubmissions.map((sub) => (
              <div
                key={sub.id}
                className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Submitted · v{sub.version}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{sub.difficultyLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sub.careerTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{sub.progressPercent}% complete</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      {formatFirestoreTimestamp(sub.submittedAt)}
                    </span>
                  </p>
                  <h3 className="text-sm font-bold text-slate-900">{sub.projectTitle}</h3>
                  {sub.progressNotes && (
                    <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                      {sub.progressNotes}
                    </p>
                  )}
                  {sub.uploadedFiles && sub.uploadedFiles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                      {sub.uploadedFiles.map((f) =>
                        f.contentDataUrl ? (
                          <button
                            key={f.name}
                            type="button"
                            onClick={() => void downloadProjectFile(f)}
                            className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
                          >
                            <Download className="w-3 h-3" aria-hidden="true" />
                            <span>
                              {f.name} ({formatBytes(f.size)})
                            </span>
                          </button>
                        ) : (
                          <span key={f.name} className="text-xs text-slate-600">
                            {f.name} ({formatBytes(f.size)})
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {onRequestEvaluation && (
                    <button
                      type="button"
                      onClick={() => onRequestEvaluation(sub.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Request AI Evaluation
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {sub.githubRepoUrl && isValidHttpsUrl(sub.githubRepoUrl) && (
                    <a
                      href={sub.githubRepoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      GitHub Repo
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                  {sub.liveDemoUrl && isValidHttpsUrl(sub.liveDemoUrl) && (
                    <a
                      href={sub.liveDemoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Live Demo
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
