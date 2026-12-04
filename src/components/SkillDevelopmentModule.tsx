import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  Globe,
  Plus,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react';
import type {
  CareerPlan,
  GroundingSource,
  LearningResource,
  LearningResourceType,
  RoadmapSkill,
  SkillLevel,
  SkillResourceCache,
} from '../types/career';
import { subscribeSkillResources } from '../services/careerStorage';
import { isValidHttpsUrl } from '../utils/formatters';

interface SkillDevelopmentModuleProps {
  studentId: string;
  activePlan: CareerPlan | null;
  skills: RoadmapSkill[];
  skillLevel: SkillLevel;
  selectedSkillId: string | null;
  onSelectSkillId: (skillId: string) => void;
  onToggleChecklistItem: (skill: RoadmapSkill, itemId: string) => Promise<void>;
  onSaveNotes: (skill: RoadmapSkill, notes: string) => Promise<void>;
  onFetchAndSaveResources: (
    skill: RoadmapSkill,
    hasExistingCache: boolean,
    signal?: AbortSignal
  ) => Promise<{
    studySummary: string;
    resources: LearningResource[];
    groundingSources: GroundingSource[];
  } | null>;
  onAddCustomResource: (
    skill: RoadmapSkill,
    existingCache: SkillResourceCache | null,
    resource: LearningResource
  ) => Promise<void>;
  onGoToRoadmap: () => void;
}

export const SkillDevelopmentModule: React.FC<SkillDevelopmentModuleProps> = ({
  studentId,
  activePlan,
  skills,
  selectedSkillId,
  onSelectSkillId,
  onToggleChecklistItem,
  onSaveNotes,
  onFetchAndSaveResources,
  onAddCustomResource,
  onGoToRoadmap,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [resourceCache, setResourceCache] = useState<SkillResourceCache | null>(null);
  const [cacheLoadedForKey, setCacheLoadedForKey] = useState<string | null>(null);
  const [loadingSkillKey, setLoadingSkillKey] = useState<string | null>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);

  const [showAddResourceForm, setShowAddResourceForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customProvider, setCustomProvider] = useState('');
  const [customType, setCustomType] = useState<LearningResourceType>('Course');
  const [savingCustomResource, setSavingCustomResource] = useState(false);

  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSavedBanner, setNotesSavedBanner] = useState(false);

  const autoFetchedSkillKeys = useRef<Set<string>>(new Set());
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);
  const activeSkillKeyRef = useRef<string | null>(null);

  const activeSkill = useMemo(() => {
    if (skills.length === 0) return null;
    return skills.find((s) => s.id === selectedSkillId) || skills[0];
  }, [skills, selectedSkillId]);

  const currentSkillKey =
    activePlan && activeSkill ? `${activePlan.id}:${activeSkill.id}` : null;
  activeSkillKeyRef.current = currentSkillKey;

  const isCheckingCache = Boolean(currentSkillKey && cacheLoadedForKey !== currentSkillKey);
  const loadingResources = Boolean(currentSkillKey && loadingSkillKey === currentSkillKey);

  // Sync notes draft when switching skill
  useEffect(() => {
    setNotesDraft(activeSkill?.notes || '');
    setNotesSavedBanner(false);
  }, [activeSkill?.id, activeSkill?.notes]);

  // Abort in-flight request on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Subscribe to cached learning resources in Firestore for the selected skill
  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestSeqRef.current += 1;
    setLoadingSkillKey(null);
    setResourceCache(null);
    setResourceError(null);
    setCacheLoadedForKey(null);
    setShowAddResourceForm(false);

    if (!activePlan || !activeSkill || !currentSkillKey) {
      return;
    }

    const subKey = currentSkillKey;
    let settled = false;

    const fallbackTimer = window.setTimeout(() => {
      if (!settled && activeSkillKeyRef.current === subKey) {
        setCacheLoadedForKey(subKey);
      }
    }, 3500);

    const unsubscribe = subscribeSkillResources(
      studentId,
      activePlan.id,
      activeSkill.id,
      (cache) => {
        if (activeSkillKeyRef.current !== subKey) return;
        settled = true;
        window.clearTimeout(fallbackTimer);
        setResourceCache(cache);
        setCacheLoadedForKey(subKey);
      },
      (err) => {
        if (activeSkillKeyRef.current !== subKey) return;
        settled = true;
        window.clearTimeout(fallbackTimer);
        setResourceError(err.message);
        setCacheLoadedForKey(subKey);
      }
    );

    return () => {
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [studentId, currentSkillKey]);

  const handleCancelFetch = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestSeqRef.current += 1;
    setLoadingSkillKey(null);
  };

  const handleFetchResources = async (_forceRefresh: boolean) => {
    if (!activePlan || !activeSkill || !currentSkillKey) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const targetSkill = activeSkill;
    const targetPlanId = activePlan.id;
    const targetKey = currentSkillKey;
    const hadCache = Boolean(resourceCache);
    const seq = ++requestSeqRef.current;

    setResourceError(null);
    setLoadingSkillKey(targetKey);

    try {
      const saved = await onFetchAndSaveResources(
        targetSkill,
        hadCache,
        controller.signal
      );
      if (
        controller.signal.aborted ||
        requestSeqRef.current !== seq ||
        activeSkillKeyRef.current !== targetKey
      ) {
        return;
      }
      if (saved) {
        setResourceCache({
          studentId,
          planId: targetPlanId,
          skillId: targetSkill.id,
          skillName: targetSkill.name,
          studySummary: saved.studySummary,
          resources: saved.resources,
          groundingSources: saved.groundingSources,
        });
      }
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        controller.signal.aborted ||
        requestSeqRef.current !== seq ||
        activeSkillKeyRef.current !== targetKey
      ) {
        return;
      }
      setResourceError(
        err instanceof Error ? err.message : 'Unable to fetch verified learning resources.'
      );
    } finally {
      if (requestSeqRef.current === seq) {
        setLoadingSkillKey(null);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    }
  };

  // Auto-fetch verified free resources when skill has no cached resources yet
  useEffect(() => {
    if (
      activePlan &&
      activeSkill &&
      currentSkillKey &&
      cacheLoadedForKey === currentSkillKey &&
      resourceCache === null &&
      !loadingSkillKey &&
      !resourceError &&
      !autoFetchedSkillKeys.current.has(currentSkillKey)
    ) {
      autoFetchedSkillKeys.current.add(currentSkillKey);
      void handleFetchResources(false);
    }
  }, [currentSkillKey, cacheLoadedForKey, resourceCache, loadingSkillKey, resourceError]);

  const handleSaveNotes = async () => {
    if (!activeSkill) return;
    setSavingNotes(true);
    setNotesSavedBanner(false);
    try {
      await onSaveNotes(activeSkill, notesDraft);
      setNotesSavedBanner(true);
    } catch (err) {
      setResourceError(err instanceof Error ? err.message : 'Unable to save notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSaveCustomResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSkill) return;
    const title = customTitle.trim();
    const rawUrl = customUrl.trim();
    if (!title || !rawUrl) {
      setResourceError('Enter both a resource title and a valid https:// URL.');
      return;
    }
    if (!isValidHttpsUrl(rawUrl)) {
      setResourceError(
        'Please enter a valid public https:// URL (for example, https://react.dev/learn).'
      );
      return;
    }
    const parsedUrl = new URL(rawUrl);

    setResourceError(null);
    setSavingCustomResource(true);
    try {
      const resource: LearningResource = {
        title: title.slice(0, 140),
        url: parsedUrl.toString(),
        provider: customProvider.trim().slice(0, 60) || parsedUrl.hostname.replace(/^www\./, ''),
        type: customType,
        isFree: true,
        description: `Student-bookmarked study reference for ${activeSkill.name}.`,
      };
      await onAddCustomResource(activeSkill, resourceCache, resource);
      setCustomTitle('');
      setCustomUrl('');
      setCustomProvider('');
      setCustomType('Course');
      setShowAddResourceForm(false);
    } catch (err) {
      setResourceError(err instanceof Error ? err.message : 'Unable to save custom resource.');
    } finally {
      setSavingCustomResource(false);
    }
  };

  const filteredSkills = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.phase.toLowerCase().includes(q)
    );
  }, [skills, searchTerm]);

  if (!activePlan || skills.length === 0) {
    return (
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <BookOpen className="w-9 h-9 text-blue-700 mx-auto mb-3" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-slate-900 mb-2">
            Connect a Career Roadmap to Open Skill Studio
          </h1>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
            Skill Development pulls skills directly from your active career roadmap and finds
            verified free learning resources from NPTEL, YouTube, and official documentation.
          </p>
          <button
            type="button"
            onClick={onGoToRoadmap}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
          >
            Go to Roadmap
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 mb-8">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Module 4 · Skill Development Studio · Connected to {activePlan.careerTitle}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Free Learning Resources & Study Workspace
          </h1>
        </div>
        <button
          type="button"
          onClick={onGoToRoadmap}
          className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          ← Back to Roadmap
        </button>
      </div>

      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Left Navigation Rail: Roadmap Skills */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4">
          <div className="relative mb-3">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter roadmap skills..."
              aria-label="Filter roadmap skills"
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
            />
          </div>

          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {filteredSkills.map((skill) => {
              const isSelected = activeSkill?.id === skill.id;
              const doneItems = skill.checklist.filter((c) => c.completed).length;

              return (
                <button
                  key={skill.id}
                  type="button"
                  onClick={() => onSelectSkillId(skill.id)}
                  className={`w-full text-left px-3 py-3 transition-colors flex items-start justify-between gap-3 rounded-lg my-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    isSelected
                      ? 'bg-blue-50 text-blue-950'
                      : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono tabular-nums text-slate-500">
                      {String(skill.priorityOrder).padStart(2, '0')} · {skill.phase}
                    </p>
                    <p
                      className={`text-sm font-semibold truncate ${
                        isSelected ? 'text-blue-800' : 'text-slate-900'
                      }`}
                    >
                      {skill.name}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="text-xs font-mono tabular-nums text-slate-500 block">
                      {doneItems}/{skill.checklist.length}
                    </span>
                    {skill.isCompleted && (
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-emerald-700 ml-auto mt-0.5"
                        aria-label="Completed"
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Stage: Selected Skill Study Studio */}
        {activeSkill && (
          <div className="lg:col-span-8 space-y-6">
            {/* Skill Overview + Synced Checklist */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-100 mb-4">
                <div>
                  <p className="text-xs text-slate-500 mb-1">
                    Priority {String(activeSkill.priorityOrder).padStart(2, '0')} ·{' '}
                    {activeSkill.phase} ·{' '}
                    {activeSkill.category === 'existing' ? 'Existing Skill' : 'Required Skill'} ·{' '}
                    <span className="font-mono tabular-nums">~{activeSkill.estimatedHours}h</span>
                  </p>
                  <h2 className="font-display text-2xl font-bold text-slate-900">
                    {activeSkill.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => void handleFetchResources(true)}
                  disabled={loadingResources}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loadingResources ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {loadingResources ? 'Searching Web...' : 'Refresh Free Resources'}
                </button>
              </div>

              <p className="text-sm text-slate-700 leading-relaxed mb-4">
                <strong className="font-semibold text-slate-900">Practical Goal: </strong>
                {activeSkill.learningOpportunity}
              </p>

              <div className="border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
                  Checklist Milestones (Synced with Roadmap)
                </h3>
                <div className="space-y-2">
                  {activeSkill.checklist.map((item) => (
                    <label
                      key={item.id}
                      className="flex items-start gap-3 p-2.5 rounded-lg border border-slate-200 hover:border-slate-300 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={item.completed}
                        onChange={() => void onToggleChecklistItem(activeSkill, item.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                      />
                      <span
                        className={`text-sm ${
                          item.completed ? 'line-through text-slate-500' : 'text-slate-800'
                        }`}
                      >
                        {item.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Search-Grounded Free Learning Resources */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Verified Free Learning Resources
                  </h3>
                  <p className="text-xs text-slate-500">
                    Curated and link-verified free courses prioritizing NPTEL, YouTube courses, and official docs
                  </p>
                </div>
                {(resourceCache?.resources?.length ?? 0) < 15 && (
                  <button
                    type="button"
                    onClick={() => setShowAddResourceForm((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    {showAddResourceForm ? 'Close Form' : 'Add Custom Resource'}
                  </button>
                )}
              </div>

              {showAddResourceForm && (
                <form
                  onSubmit={(e) => void handleSaveCustomResource(e)}
                  className="mb-5 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                >
                  <p className="text-xs font-semibold text-slate-800">
                    Save Your Own Study Link for {activeSkill.name}
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Resource title (e.g., Official Docs Guide)"
                      aria-label="Custom resource title"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                    <input
                      type="url"
                      required
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                      placeholder="https://..."
                      aria-label="Custom resource URL"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={customProvider}
                      onChange={(e) => setCustomProvider(e.target.value)}
                      placeholder="Provider (e.g., NPTEL, YouTube, MDN)"
                      aria-label="Custom resource provider"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                    <select
                      value={customType}
                      onChange={(e) => setCustomType(e.target.value as LearningResourceType)}
                      aria-label="Custom resource type"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      <option value="Course">Course</option>
                      <option value="Video Lecture">Video Lecture</option>
                      <option value="Documentation">Documentation</option>
                      <option value="Interactive Practice">Interactive Practice</option>
                      <option value="Article">Article</option>
                    </select>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddResourceForm(false)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingCustomResource}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50"
                    >
                      {savingCustomResource ? 'Saving...' : 'Save Resource Link'}
                    </button>
                  </div>
                </form>
              )}

              {resourceError && (
                <div
                  role="alert"
                  className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2 text-sm text-red-800">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{resourceError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFetchResources(true)}
                    className="text-xs font-semibold text-red-900 underline whitespace-nowrap shrink-0"
                  >
                    Retry Search
                  </button>
                </div>
              )}

              {(loadingResources || isCheckingCache) && !resourceCache ? (
                <div className="space-y-4" aria-busy="true">
                  <div className="flex items-center justify-between gap-3 px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-xs font-medium text-slate-600">
                      {isCheckingCache
                        ? `Loading saved resources for ${activeSkill.name}...`
                        : `Finding and verifying free learning links for ${activeSkill.name}...`}
                    </p>
                    {loadingResources && (
                      <button
                        type="button"
                        onClick={handleCancelFetch}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline whitespace-nowrap shrink-0"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                  <div className="space-y-3 animate-pulse">
                    <div className="h-14 bg-slate-100 rounded-lg" />
                    <div className="h-24 bg-slate-100 rounded-lg" />
                    <div className="h-24 bg-slate-100 rounded-lg" />
                  </div>
                </div>
              ) : resourceCache ? (
                <div className="space-y-6">
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                    <h4 className="text-xs font-semibold text-slate-700 mb-1.5">
                      Recommended Study Approach
                    </h4>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {resourceCache.studySummary}
                    </p>
                  </div>

                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {resourceCache.resources.map((res, idx) => (
                      <div
                        key={`${res.url}-${idx}`}
                        className="p-4 sm:p-5 bg-white hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-xs text-slate-500 mb-1">
                            <span className="font-semibold text-slate-700">{res.provider}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{res.type}</span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-medium text-emerald-700">
                              {res.isFree ? 'Free Resource' : 'Audit Available'}
                            </span>
                          </p>
                          <h4 className="text-sm font-semibold text-slate-900 mb-1">
                            {res.title}
                          </h4>
                          {res.description && (
                            <p className="text-xs text-slate-600 leading-relaxed">
                              {res.description}
                            </p>
                          )}
                        </div>
                        <a
                          href={res.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                        >
                          Open Link
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    ))}
                  </div>

                  {resourceCache.groundingSources.length > 0 && (
                    <div className="border-t border-slate-100 pt-4">
                      <h4 className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                        Verified Source Links
                      </h4>
                      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                        {resourceCache.groundingSources.map((src, idx) => (
                          <li key={`${src.url}-${idx}`}>
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-slate-600 hover:text-blue-700 underline inline-flex items-center gap-1"
                            >
                              <span className="truncate max-w-[220px]">{src.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 border border-slate-200 rounded-lg text-center">
                  <p className="text-sm text-slate-600 mb-3">
                    Find verified free courses, NPTEL lectures, and official docs for{' '}
                    <strong>{activeSkill.name}</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleFetchResources(false)}
                    disabled={loadingResources}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                  >
                    Find Free Resources
                  </button>
                </div>
              )}
            </div>

            {/* Personal Study Notes */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between gap-4 mb-2">
                <label
                  htmlFor="skill-study-notes"
                  className="font-display text-base font-bold text-slate-900"
                >
                  Personal Study Notes
                </label>
                {notesSavedBanner && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Notes saved
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mb-3">
                Record key takeaways, GitHub repo links, or questions while studying {activeSkill.name}.
              </p>
              <textarea
                id="skill-study-notes"
                rows={4}
                maxLength={4000}
                value={notesDraft}
                onChange={(e) => {
                  setNotesDraft(e.target.value);
                  setNotesSavedBanner(false);
                }}
                placeholder="Write notes, project ideas, or links you want to revisit..."
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 mb-3"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleSaveNotes()}
                  disabled={savingNotes}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  {savingNotes ? 'Saving...' : 'Save Study Notes'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
