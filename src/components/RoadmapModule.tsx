import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Columns3,
  Compass,
  FolderKanban,
  Layers,
  NotebookPen,
  Plus,
  Printer,
  Save,
  Search,
  X,
} from 'lucide-react';
import type {
  CareerPlan,
  RoadmapPhase,
  RoadmapSkill,
  SkillCategory,
  SkillChecklistItem,
} from '../types/career';
import { formatFirestoreErrorMessage } from '../firebase';
import { splitLines } from '../utils/formatters';

interface RoadmapModuleProps {
  plans: CareerPlan[];
  activePlan: CareerPlan | null;
  skills: RoadmapSkill[];
  onSwitchPlan: (planId: string) => Promise<void>;
  onToggleChecklistItem: (skill: RoadmapSkill, itemId: string) => Promise<void>;
  onToggleSkillComplete: (skill: RoadmapSkill) => Promise<void>;
  onSaveNotes?: (skill: RoadmapSkill, notes: string) => Promise<void>;
  onAddChecklistItem: (skill: RoadmapSkill, label: string) => Promise<void>;
  onRemoveChecklistItem: (skill: RoadmapSkill, itemId: string) => Promise<void>;
  onAddCustomSkill: (input: {
    name: string;
    phase: RoadmapPhase;
    category: SkillCategory;
    estimatedHours: number;
    whyItMatters: string;
    learningOpportunity: string;
    checklistLabels: string[];
  }) => Promise<void>;
  onOpenSkillStudio: (skillId: string) => void;
  onGoToCareers: () => void;
  onGoToProjects: () => void;
}

type FilterMode = 'all' | 'remaining' | 'required' | 'existing' | 'completed';
type PhaseFilter = 'all' | RoadmapPhase;

const PHASES: RoadmapPhase[] = ['Foundations', 'Core Stack', 'Internship Readiness'];

export const RoadmapModule: React.FC<RoadmapModuleProps> = ({
  plans,
  activePlan,
  skills,
  onSwitchPlan,
  onToggleChecklistItem,
  onToggleSkillComplete,
  onSaveNotes,
  onAddChecklistItem,
  onRemoveChecklistItem,
  onAddCustomSkill,
  onOpenSkillStudio,
  onGoToCareers,
  onGoToProjects,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [busySkillId, setBusySkillId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showComparePlans, setShowComparePlans] = useState(false);

  // Quick inline notes editor state
  const [openNotesSkillId, setOpenNotesSkillId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savedNotesNoticeId, setSavedNotesNoticeId] = useState<string | null>(null);

  // Add custom skill form state
  const [showAddSkillForm, setShowAddSkillForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPhase, setCustomPhase] = useState<RoadmapPhase>('Core Stack');
  const [customCategory, setCustomCategory] = useState<SkillCategory>('required');
  const [customHours, setCustomHours] = useState(12);
  const [customWhy, setCustomWhy] = useState('');
  const [customOpportunity, setCustomOpportunity] = useState('');
  const [customTasksText, setCustomTasksText] = useState('');
  const [addingSkill, setAddingSkill] = useState(false);

  // Inline checklist task input per skill
  const [newTaskDrafts, setNewTaskDrafts] = useState<Record<string, string>>({});

  const metrics = useMemo(() => {
    const totalSkills = skills.length;
    const completedSkills = skills.filter((s) => s.isCompleted).length;
    const remainingSkills = totalSkills - completedSkills;
    const existingCount = skills.filter((s) => s.category === 'existing').length;
    const totalChecklist = skills.reduce((sum, s) => sum + s.checklist.length, 0);
    const completedChecklist = skills.reduce(
      (sum, s) => sum + s.checklist.filter((c) => c.completed).length,
      0
    );
    const totalHours = skills.reduce((sum, s) => sum + (s.estimatedHours || 0), 0);
    const remainingHours = skills.reduce(
      (sum, s) => sum + (s.isCompleted ? 0 : s.estimatedHours || 0),
      0
    );
    const percent = totalSkills > 0 ? Math.round((completedSkills / totalSkills) * 100) : 0;

    return {
      totalSkills,
      completedSkills,
      remainingSkills,
      existingCount,
      totalChecklist,
      completedChecklist,
      totalHours,
      remainingHours,
      percent,
    };
  }, [skills]);

  const filteredSkills = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return skills.filter((skill) => {
      if (filter === 'remaining' && skill.isCompleted) return false;
      if (filter === 'required' && skill.category !== 'required') return false;
      if (filter === 'existing' && skill.category !== 'existing') return false;
      if (filter === 'completed' && !skill.isCompleted) return false;
      if (phaseFilter !== 'all' && skill.phase !== phaseFilter) return false;
      if (
        q &&
        !skill.name.toLowerCase().includes(q) &&
        !skill.whyItMatters.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [skills, filter, phaseFilter, searchTerm]);

  if (!activePlan) {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Compass className="w-9 h-9 text-blue-700 mx-auto mb-3" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-slate-900 mb-2">
            No Career Roadmap Selected Yet
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
            Select a recommended career path first so CareerOS can generate your priority-ordered
            skills, learning opportunities, and progress checklist.
          </p>
          <button
            type="button"
            onClick={onGoToCareers}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
          >
            Explore Career Suggestions
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  const handleToggleItem = async (skill: RoadmapSkill, item: SkillChecklistItem) => {
    setError(null);
    setBusySkillId(skill.id);
    try {
      await onToggleChecklistItem(skill, item.id);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to save checklist progress.'));
    } finally {
      setBusySkillId(null);
    }
  };

  const handleToggleComplete = async (skill: RoadmapSkill) => {
    setError(null);
    setBusySkillId(skill.id);
    try {
      await onToggleSkillComplete(skill);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to update skill status.'));
    } finally {
      setBusySkillId(null);
    }
  };

  const handleAddInlineTask = async (skill: RoadmapSkill) => {
    const label = (newTaskDrafts[skill.id] || '').trim();
    if (!label) return;
    if (skill.checklist.length >= 10) {
      setError('Each skill supports up to 10 checklist milestones.');
      return;
    }
    setError(null);
    setBusySkillId(skill.id);
    try {
      await onAddChecklistItem(skill, label);
      setNewTaskDrafts((prev) => ({ ...prev, [skill.id]: '' }));
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to add checklist milestone.'));
    } finally {
      setBusySkillId(null);
    }
  };

  const handleRemoveInlineTask = async (skill: RoadmapSkill, itemId: string) => {
    setError(null);
    setBusySkillId(skill.id);
    try {
      await onRemoveChecklistItem(skill, itemId);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to remove checklist milestone.'));
    } finally {
      setBusySkillId(null);
    }
  };

  const handleSubmitCustomSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!customName.trim()) {
      setError('Enter a name for the custom skill.');
      return;
    }
    if (skills.length >= 30) {
      setError('This roadmap already has the maximum 30 skills.');
      return;
    }

    const checklistLabels = splitLines(customTasksText);

    setAddingSkill(true);
    try {
      await onAddCustomSkill({
        name: customName.trim(),
        phase: customPhase,
        category: customCategory,
        estimatedHours: Number(customHours) || 10,
        whyItMatters: customWhy.trim(),
        learningOpportunity: customOpportunity.trim(),
        checklistLabels,
      });
      setCustomName('');
      setCustomWhy('');
      setCustomOpportunity('');
      setCustomTasksText('');
      setShowAddSkillForm(false);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to add custom skill.'));
    } finally {
      setAddingSkill(false);
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      {/* Header & Plan Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 mb-8">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Module 3 · Priority Roadmap · Progress Saved Automatically
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {activePlan.careerTitle} Roadmap
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-3xl leading-relaxed">
            {activePlan.summary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {plans.length > 1 && (
            <>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span className="whitespace-nowrap">Active Path:</span>
                <select
                  value={activePlan.id}
                  onChange={(e) => void onSwitchPlan(e.target.value)}
                  className="px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.careerTitle}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => setShowComparePlans((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  showComparePlans
                    ? 'bg-blue-50 text-blue-800 border border-blue-200'
                    : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
                {showComparePlans ? 'Hide Plan Comparison' : 'Compare Saved Plans'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowAddSkillForm((prev) => !prev)}
            disabled={skills.length >= 30}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 print:hidden"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Custom Skill
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 print:hidden"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print
          </button>
          <button
            type="button"
            onClick={onGoToCareers}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 print:hidden"
          >
            Explore Paths
          </button>
        </div>
      </div>

      {/* Compare Saved Plans Drawer */}
      {showComparePlans && plans.length > 1 && (
        <div className="mb-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Saved Career Roadmaps ({plans.length})
              </h2>
              <p className="text-xs text-slate-500">
                Compare completion progress across the career paths you have started.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToCareers}
              className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
            >
              Compare AI Suggestions →
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {plans.map((p) => {
              const pct =
                p.totalSkillsCount > 0
                  ? Math.round((p.completedSkillsCount / p.totalSkillsCount) * 100)
                  : 0;
              const isCurrent = p.id === activePlan.id;
              return (
                <div
                  key={p.id}
                  className={`p-4 rounded-xl border space-y-3 ${
                    isCurrent ? 'bg-blue-50/50 border-blue-600' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{p.careerTitle}</h3>
                    <span className="font-mono text-xs font-semibold tabular-nums text-blue-700">
                      {pct}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">{p.summary}</p>
                  <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-700 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <span className="font-mono tabular-nums text-slate-500">
                      {p.completedSkillsCount}/{p.totalSkillsCount} skills
                    </span>
                    {isCurrent ? (
                      <span className="font-semibold text-blue-700">Active Plan</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onSwitchPlan(p.id)}
                        className="font-semibold text-blue-700 hover:underline"
                      >
                        Switch to Plan
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Add Custom Skill Panel */}
      {showAddSkillForm && (
        <form
          onSubmit={(e) => void handleSubmitCustomSkill(e)}
          className="mb-8 bg-white border border-blue-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Add Custom Skill to {activePlan.careerTitle}
              </h2>
              <p className="text-xs text-slate-500">
                Include coursework topics, hackathon tools, or job-posting requirements ({skills.length}/30 skills).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddSkillForm(false)}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              aria-label="Close custom skill form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Skill Name
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g., Docker & Containerization, GraphQL, PyTorch"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Roadmap Phase
              </label>
              <select
                value={customPhase}
                onChange={(e) => setCustomPhase(e.target.value as RoadmapPhase)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              >
                {PHASES.map((ph) => (
                  <option key={ph} value={ph}>
                    {ph}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Category
                </label>
                <select
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value as SkillCategory)}
                  className="w-full px-2.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="required">To Learn</option>
                  <option value="existing">Existing</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Hours
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={customHours}
                  onChange={(e) => setCustomHours(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Why This Step Matters (optional)
              </label>
              <input
                type="text"
                maxLength={1000}
                value={customWhy}
                onChange={(e) => setCustomWhy(e.target.value)}
                placeholder="How it strengthens your readiness for internships..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Practical Learning Opportunity (optional)
              </label>
              <input
                type="text"
                maxLength={1000}
                value={customOpportunity}
                onChange={(e) => setCustomOpportunity(e.target.value)}
                placeholder="Mini-project or lab exercise to prove competence..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Checklist Milestones (one per line, optional)
            </label>
            <textarea
              rows={3}
              value={customTasksText}
              onChange={(e) => setCustomTasksText(e.target.value)}
              placeholder={'Read official quickstart documentation\nBuild a small practice script or component\nPush documented example to GitHub'}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setShowAddSkillForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addingSkill}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {addingSkill ? 'Saving Skill...' : 'Save Skill to Roadmap'}
            </button>
          </div>
        </form>
      )}

      {/* Clean Single-Row Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8 bg-white border border-slate-200 rounded-xl p-5">
        <div>
          <p className="text-xs text-slate-500 mb-1">Overall Readiness</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.percent}%
          </p>
          <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-700 transition-all duration-300"
              style={{ width: `${metrics.percent}%` }}
            />
          </div>
        </div>
        <div>
          <p className="text-xs text-slate-500 mb-1">Skills Completed</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.completedSkills} / {metrics.totalSkills}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {metrics.existingCount} existing foundations recognized
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500 mb-1">Checklist Milestones</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.completedChecklist} / {metrics.totalChecklist}
          </p>
          <p className="text-xs text-slate-500 mt-1">Synced with Skill Studio</p>
        </div>
        <div>
          <p className="text-xs text-slate-500 mb-1">Remaining Effort</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
            ~{metrics.remainingHours} hrs
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            of ~{metrics.totalHours} hrs total roadmap
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: `All (${skills.length})` },
                { id: 'remaining', label: `Remaining (${metrics.remainingSkills})` },
                {
                  id: 'required',
                  label: `To Learn (${skills.filter((s) => s.category === 'required').length})`,
                },
                { id: 'existing', label: `Existing (${metrics.existingCount})` },
                { id: 'completed', label: `Completed (${metrics.completedSkills})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', ...PHASES] as const).map((ph) => (
              <button
                key={ph}
                type="button"
                onClick={() => setPhaseFilter(ph)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  phaseFilter === ph
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ph === 'all' ? 'All Phases' : ph}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-64 shrink-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search roadmap skills..."
            aria-label="Search roadmap skills"
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Priority-Ordered Skill List */}
      {filteredSkills.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600 mb-3">No skills match the selected filters.</p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setPhaseFilter('all');
              setSearchTerm('');
            }}
            className="text-xs font-semibold text-blue-700 hover:underline"
          >
            Reset all filters
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredSkills.map((skill) => {
            const doneCount = skill.checklist.filter((c) => c.completed).length;
            const isBusy = busySkillId === skill.id;
            const draftTask = newTaskDrafts[skill.id] || '';

            return (
              <article
                key={skill.id}
                className="bg-white border border-slate-200 rounded-xl p-6 transition-colors hover:border-slate-300"
              >
                {/* Skill Header */}
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1.5">
                      <span className="font-mono tabular-nums font-medium text-slate-700">
                        Priority {String(skill.priorityOrder).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{skill.phase}</span>
                      <span aria-hidden="true">·</span>
                      {skill.category === 'existing' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Existing Skill
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                          <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                          Required Skill
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">~{skill.estimatedHours}h</span>
                    </div>

                    <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                      {skill.name}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleComplete(skill)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        skill.isCompleted
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {skill.isCompleted ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Completed
                        </>
                      ) : (
                        <>
                          <Circle className="w-3.5 h-3.5" aria-hidden="true" />
                          Mark Complete
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenSkillStudio(skill.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 print:hidden"
                    >
                      <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      Learn & Resources
                    </button>
                    {onSaveNotes && (
                      <button
                        type="button"
                        onClick={() => {
                          setSavedNotesNoticeId(null);
                          if (openNotesSkillId === skill.id) {
                            setOpenNotesSkillId(null);
                          } else {
                            setNoteDrafts((prev) => ({
                              ...prev,
                              [skill.id]: prev[skill.id] ?? skill.notes ?? '',
                            }));
                            setOpenNotesSkillId(skill.id);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 print:hidden ${
                          openNotesSkillId === skill.id || Boolean(skill.notes?.trim())
                            ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <NotebookPen className="w-3.5 h-3.5" aria-hidden="true" />
                        {skill.notes?.trim() ? 'Notes' : 'Add Note'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Explanation & Learning Opportunity */}
                <div className="grid lg:grid-cols-2 gap-6 py-4">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 mb-1">
                      Why This Step Matters
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">{skill.whyItMatters}</p>
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 mb-1">
                      Practical Learning Opportunity
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {skill.learningOpportunity}
                    </p>
                  </div>
                </div>

                {openNotesSkillId === skill.id && onSaveNotes && (
                  <div className="mb-4 p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5 print:hidden">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`roadmap-note-${skill.id}`}
                        className="text-xs font-semibold text-slate-700"
                      >
                        Quick Study Notes (Synced with Skill Studio)
                      </label>
                      {savedNotesNoticeId === skill.id && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Saved
                        </span>
                      )}
                    </div>
                    <textarea
                      id={`roadmap-note-${skill.id}`}
                      rows={3}
                      maxLength={4000}
                      value={noteDrafts[skill.id] ?? skill.notes ?? ''}
                      onChange={(e) => {
                        setSavedNotesNoticeId(null);
                        setNoteDrafts((prev) => ({ ...prev, [skill.id]: e.target.value }));
                      }}
                      placeholder={`Jot links, definitions, or questions for ${skill.name}...`}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setOpenNotesSkillId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setError(null);
                          setBusySkillId(skill.id);
                          try {
                            await onSaveNotes(skill, noteDrafts[skill.id] ?? skill.notes ?? '');
                            setSavedNotesNoticeId(skill.id);
                          } catch (err) {
                            setError(formatFirestoreErrorMessage(err, 'Unable to save study notes.'));
                          } finally {
                            setBusySkillId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" aria-hidden="true" />
                        Save Note
                      </button>
                    </div>
                  </div>
                )}

                {/* Interactive Skill Checklist + Add Milestone */}
                <div className="border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between gap-4 mb-3">
                    <h3 className="text-xs font-semibold text-slate-700">Skill Checklist</h3>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {doneCount} / {skill.checklist.length} done
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {skill.checklist.map((item) => (
                      <div
                        key={item.id}
                        className={`flex items-start justify-between gap-2 p-3 rounded-lg border transition-colors ${
                          item.completed
                            ? 'bg-slate-50 border-slate-200 text-slate-500'
                            : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                        }`}
                      >
                        <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={item.completed}
                            disabled={isBusy}
                            onChange={() => void handleToggleItem(skill, item)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                          />
                          <span
                            className={`text-sm leading-snug ${
                              item.completed ? 'line-through text-slate-500' : 'text-slate-800'
                            }`}
                          >
                            {item.label}
                          </span>
                        </label>
                        {skill.checklist.length > 1 && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRemoveInlineTask(skill, item.id)}
                            aria-label={`Remove milestone ${item.label}`}
                            className="p-0.5 text-slate-400 hover:text-red-600 rounded shrink-0 print:hidden"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {skill.checklist.length < 10 && (
                    <div className="mt-3 flex items-center gap-2 print:hidden">
                      <input
                        type="text"
                        maxLength={220}
                        value={draftTask}
                        onChange={(e) =>
                          setNewTaskDrafts((prev) => ({ ...prev, [skill.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleAddInlineTask(skill);
                          }
                        }}
                        placeholder="Add custom checklist milestone..."
                        aria-label={`Add checklist milestone to ${skill.name}`}
                        className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
                      />
                      <button
                        type="button"
                        disabled={isBusy || !draftTask.trim()}
                        onClick={() => void handleAddInlineTask(skill)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        Add Task
                      </button>
                    </div>
                  )}
                </div>

                {/* Actionable Project Milestone Link */}
                {skill.futureEvaluationSlot && (
                  <div className="border-t border-slate-100 mt-4 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-2">
                      <FolderKanban className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                      <span>
                        Applied Build Goal:{' '}
                        <strong className="font-medium text-slate-700">
                          {skill.futureEvaluationSlot.projectPromptTitle}
                        </strong>
                        {' · '}
                        {skill.futureEvaluationSlot.readinessCriteria}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onGoToProjects}
                      className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto print:hidden"
                    >
                      Build in Projects
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
