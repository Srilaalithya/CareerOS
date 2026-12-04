import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Compass,
  Copy,
  FolderKanban,
  Layers,
  Plus,
} from 'lucide-react';
import type { CareerPlan, RoadmapSkill, SkillChecklistItem } from '../types/career';

interface RoadmapModuleProps {
  plans: CareerPlan[];
  activePlan: CareerPlan | null;
  skills: RoadmapSkill[];
  onSwitchPlan: (planId: string) => Promise<void>;
  onToggleChecklistItem: (skill: RoadmapSkill, itemId: string) => Promise<void>;
  onAddChecklistItem: (skill: RoadmapSkill, label: string) => Promise<void>;
  onToggleSkillComplete: (skill: RoadmapSkill) => Promise<void>;
  onOpenSkillStudio: (skillId: string) => void;
  onGoToCareers: () => void;
}

type FilterMode = 'all' | 'required' | 'existing' | 'completed';

export const RoadmapModule: React.FC<RoadmapModuleProps> = ({
  plans,
  activePlan,
  skills,
  onSwitchPlan,
  onToggleChecklistItem,
  onAddChecklistItem,
  onToggleSkillComplete,
  onOpenSkillStudio,
  onGoToCareers,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [busySkillId, setBusySkillId] = useState<string | null>(null);
  const [addingSkillId, setAddingSkillId] = useState<string | null>(null);
  const [newMilestoneLabel, setNewMilestoneLabel] = useState('');
  const [copiedRoadmap, setCopiedRoadmap] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const totalSkills = skills.length;
    const completedSkills = skills.filter((s) => s.isCompleted).length;
    const existingCount = skills.filter((s) => s.category === 'existing').length;
    const totalChecklist = skills.reduce((sum, s) => sum + s.checklist.length, 0);
    const completedChecklist = skills.reduce(
      (sum, s) => sum + s.checklist.filter((c) => c.completed).length,
      0
    );
    const totalHours = skills.reduce((sum, s) => sum + (s.estimatedHours || 0), 0);
    const percent = totalSkills > 0 ? Math.round((completedSkills / totalSkills) * 100) : 0;

    return {
      totalSkills,
      completedSkills,
      existingCount,
      totalChecklist,
      completedChecklist,
      totalHours,
      percent,
    };
  }, [skills]);

  const filteredSkills = useMemo(() => {
    return skills.filter((skill) => {
      if (filter === 'required') return skill.category === 'required';
      if (filter === 'existing') return skill.category === 'existing';
      if (filter === 'completed') return skill.isCompleted;
      return true;
    });
  }, [skills, filter]);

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
      setError(err instanceof Error ? err.message : 'Unable to save checklist progress.');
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
      setError(err instanceof Error ? err.message : 'Unable to update skill status.');
    } finally {
      setBusySkillId(null);
    }
  };

  const handleAddMilestone = async (e: React.FormEvent, skill: RoadmapSkill) => {
    e.preventDefault();
    const cleaned = newMilestoneLabel.trim();
    if (!cleaned) return;
    setError(null);
    setBusySkillId(skill.id);
    try {
      await onAddChecklistItem(skill, cleaned);
      setNewMilestoneLabel('');
      setAddingSkillId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add checklist milestone.');
    } finally {
      setBusySkillId(null);
    }
  };

  const handleCopyRoadmap = async () => {
    const lines = [
      `# ${activePlan.careerTitle} Roadmap`,
      activePlan.summary,
      `Progress: ${metrics.percent}% (${metrics.completedSkills}/${metrics.totalSkills} skills · ~${metrics.totalHours}h)`,
      '',
      ...skills.flatMap((s) => [
        `## ${String(s.priorityOrder).padStart(2, '0')}. ${s.name} (${s.phase} · ~${s.estimatedHours}h)`,
        s.whyItMatters,
        ...s.checklist.map((c) => `- [${c.completed ? 'x' : ' '}] ${c.label}`),
        '',
      ]),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedRoadmap(true);
      window.setTimeout(() => setCopiedRoadmap(false), 2200);
    } catch {
      setError('Clipboard access is unavailable in this browser context.');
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

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {plans.length > 1 && (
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
          )}
          <button
            type="button"
            onClick={() => void handleCopyRoadmap()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copiedRoadmap ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                Copied Markdown
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Copy Roadmap
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onGoToCareers}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Compare Career Paths
          </button>
        </div>
      </div>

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
          <p className="text-xs text-slate-500 mb-1">Estimated Effort</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
            ~{metrics.totalHours} hrs
          </p>
          <p className="text-xs text-slate-500 mt-1">Self-paced college timeline</p>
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

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'all', label: `All Skills (${skills.length})` },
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
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-slate-500">
          Ordered sequentially from foundational prerequisites to internship readiness
        </p>
      </div>

      {/* Priority-Ordered Skill List */}
      {filteredSkills.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600 mb-3">No skills match the selected filter.</p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="text-xs font-semibold text-blue-700 hover:underline"
          >
            Show all roadmap skills
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredSkills.map((skill) => {
            const doneCount = skill.checklist.filter((c) => c.completed).length;
            const isBusy = busySkillId === skill.id;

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
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                    >
                      <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      Learn & Resources
                    </button>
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

                {/* Interactive Skill Checklist */}
                <div className="border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between gap-4 mb-3">
                    <h3 className="text-xs font-semibold text-slate-700">Skill Checklist</h3>
                    <div className="flex items-center gap-3">
                      {skill.checklist.length < 10 && addingSkillId !== skill.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddingSkillId(skill.id);
                            setNewMilestoneLabel('');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          Add Milestone
                        </button>
                      )}
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {doneCount} / {skill.checklist.length} done
                      </span>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {skill.checklist.map((item) => (
                      <label
                        key={item.id}
                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                          item.completed
                            ? 'bg-slate-50 border-slate-200 text-slate-500'
                            : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                        }`}
                      >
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
                    ))}
                  </div>
                  {addingSkillId === skill.id && (
                    <form
                      onSubmit={(e) => void handleAddMilestone(e, skill)}
                      className="mt-3 flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="text"
                        maxLength={220}
                        value={newMilestoneLabel}
                        onChange={(e) => setNewMilestoneLabel(e.target.value)}
                        placeholder="Enter a custom study or practice milestone..."
                        aria-label={`New milestone for ${skill.name}`}
                        className="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="submit"
                          disabled={isBusy || !newMilestoneLabel.trim()}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                        >
                          Save Milestone
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingSkillId(null);
                            setNewMilestoneLabel('');
                          }}
                          className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Future Project Evaluation Architectural Hook */}
                {skill.futureEvaluationSlot && (
                  <div className="border-t border-slate-100 mt-4 pt-3 flex items-center gap-2 text-xs text-slate-500">
                    <FolderKanban className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>
                      Project Milestone Ready: <strong className="font-medium text-slate-700">{skill.futureEvaluationSlot.projectPromptTitle}</strong> — Available for submission & AI evaluation
                    </span>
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
