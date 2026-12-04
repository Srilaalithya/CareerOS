import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  HelpCircle,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Timer,
} from 'lucide-react';
import type {
  CareerPlan,
  GroundingSource,
  LearningResource,
  RoadmapSkill,
  SkillLevel,
  SkillPracticeQuestion,
  SkillResourceCache,
} from '../types/career';
import { subscribeSkillResources } from '../services/careerStorage';
import { fetchSkillPracticeQuestions } from '../services/aiClient';
import { formatFirestoreErrorMessage } from '../firebase';
import { isSafeHttpUrl } from '../utils/formatters';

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
    signal?: AbortSignal,
    forceRefresh?: boolean
  ) => Promise<{
    studySummary: string;
    resources: LearningResource[];
    groundingSources: GroundingSource[];
  } | null>;
  onGoToRoadmap: () => void;
}

interface PersistedPracticeState {
  practiceByKey: Record<string, SkillPracticeQuestion[]>;
  revealedAnswers: Record<string, boolean>;
  confidenceRatings: Record<string, 'review' | 'confident'>;
}

function getPracticeStorageKey(studentId: string, planId: string): string {
  return `careeros_practice_${studentId}_${planId}`;
}

function formatTimerClock(totalSeconds: number): string {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60);
  const secs = Math.max(0, totalSeconds) % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SkillDevelopmentModule: React.FC<SkillDevelopmentModuleProps> = ({
  studentId,
  activePlan,
  skills,
  skillLevel,
  selectedSkillId,
  onSelectSkillId,
  onToggleChecklistItem,
  onSaveNotes,
  onFetchAndSaveResources,
  onGoToRoadmap,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [resourceCache, setResourceCache] = useState<SkillResourceCache | null>(null);
  const [cacheLoadedForKey, setCacheLoadedForKey] = useState<string | null>(null);
  const [loadingSkillKey, setLoadingSkillKey] = useState<string | null>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);

  const [practiceByKey, setPracticeByKey] = useState<Record<string, SkillPracticeQuestion[]>>({});
  const [loadingPracticeKey, setLoadingPracticeKey] = useState<string | null>(null);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const [revealedAnswers, setRevealedAnswers] = useState<Record<string, boolean>>({});
  const [confidenceRatings, setConfidenceRatings] = useState<Record<string, 'review' | 'confident'>>({});
  const [practiceFilter, setPracticeFilter] = useState<'all' | 'Core' | 'Applied' | 'Scenario'>('all');

  // Focus Study Timer state
  const [timerPresetMinutes, setTimerPresetMinutes] = useState<number>(25);
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(25 * 60);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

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

  // Sync notes draft & clear practice error when switching skill
  useEffect(() => {
    setNotesDraft(activeSkill?.notes || '');
    setNotesSavedBanner(false);
    setPracticeError(null);
    setPracticeFilter('all');
  }, [activeSkill?.id, activeSkill?.notes]);

  // Load persisted practice questions & ratings per student + career plan
  useEffect(() => {
    if (!activePlan) {
      setPracticeByKey({});
      setRevealedAnswers({});
      setConfidenceRatings({});
      return;
    }
    try {
      const raw = window.localStorage.getItem(getPracticeStorageKey(studentId, activePlan.id));
      if (!raw) {
        setPracticeByKey({});
        setRevealedAnswers({});
        setConfidenceRatings({});
        return;
      }
      const parsed = JSON.parse(raw) as Partial<PersistedPracticeState>;
      setPracticeByKey(parsed.practiceByKey || {});
      setRevealedAnswers(parsed.revealedAnswers || {});
      setConfidenceRatings(parsed.confidenceRatings || {});
    } catch {
      // ignore corrupted local storage
    }
  }, [studentId, activePlan?.id]);

  // Persist practice progress to localStorage
  useEffect(() => {
    if (!activePlan) return;
    try {
      const payload: PersistedPracticeState = {
        practiceByKey,
        revealedAnswers,
        confidenceRatings,
      };
      window.localStorage.setItem(
        getPracticeStorageKey(studentId, activePlan.id),
        JSON.stringify(payload)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [studentId, activePlan?.id, practiceByKey, revealedAnswers, confidenceRatings]);

  // Focus Study Timer countdown tick
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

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

  const handleFetchResources = async (forceRefresh: boolean) => {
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
        controller.signal,
        forceRefresh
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
        autoFetchedSkillKeys.current.delete(targetKey);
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

  const hasCachedResources = Boolean(
    resourceCache && Array.isArray(resourceCache.resources) && resourceCache.resources.length > 0
  );

  // Auto-fetch verified free resources when skill has no cached resources yet
  useEffect(() => {
    if (
      activePlan &&
      activeSkill &&
      currentSkillKey &&
      cacheLoadedForKey === currentSkillKey &&
      !hasCachedResources &&
      !loadingSkillKey &&
      !resourceError &&
      !autoFetchedSkillKeys.current.has(currentSkillKey)
    ) {
      autoFetchedSkillKeys.current.add(currentSkillKey);
      void handleFetchResources(false);
    }
  }, [currentSkillKey, cacheLoadedForKey, hasCachedResources, loadingSkillKey, resourceError]);

  const handleSaveNotes = async () => {
    if (!activeSkill) return;
    setSavingNotes(true);
    setNotesSavedBanner(false);
    try {
      await onSaveNotes(activeSkill, notesDraft);
      setNotesSavedBanner(true);
    } catch (err) {
      setResourceError(formatFirestoreErrorMessage(err, 'Unable to save notes.'));
    } finally {
      setSavingNotes(false);
    }
  };

  const handleGeneratePractice = async (forceRefresh = false) => {
    if (!activePlan || !activeSkill || !currentSkillKey) return;
    setPracticeError(null);
    setLoadingPracticeKey(currentSkillKey);
    try {
      const questions = await fetchSkillPracticeQuestions({
        skillName: activeSkill.name,
        careerTitle: activePlan.careerTitle,
        skillLevel,
        phase: activeSkill.phase,
        forceRefresh,
      });
      setPracticeByKey((prev) => ({ ...prev, [currentSkillKey]: questions }));
      setPracticeFilter('all');
    } catch (err) {
      setPracticeError(
        formatFirestoreErrorMessage(err, 'Unable to generate practice questions right now.')
      );
    } finally {
      setLoadingPracticeKey(null);
    }
  };

  const activePracticeQuestions = useMemo(() => {
    if (!currentSkillKey) return [];
    return practiceByKey[currentSkillKey] || [];
  }, [currentSkillKey, practiceByKey]);

  const filteredPracticeQuestions = useMemo(() => {
    if (practiceFilter === 'all') return activePracticeQuestions;
    return activePracticeQuestions.filter((q) => q.difficulty === practiceFilter);
  }, [activePracticeQuestions, practiceFilter]);

  const practiceMastery = useMemo(() => {
    if (!currentSkillKey || activePracticeQuestions.length === 0) {
      return { confident: 0, total: 0 };
    }
    const confident = activePracticeQuestions.filter(
      (q) => confidenceRatings[`${currentSkillKey}:${q.id}`] === 'confident'
    ).length;
    return { confident, total: activePracticeQuestions.length };
  }, [currentSkillKey, activePracticeQuestions, confidenceRatings]);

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

              {/* Compact Focus Study Timer */}
              <div className="mb-4 px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Timer className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-slate-800">Focus Study Timer</p>
                    <p className="text-[11px] text-slate-500">
                      {timerSecondsLeft === 0
                        ? 'Session complete! Take a short break.'
                        : `Studying ${activeSkill.name}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-md text-[11px]">
                    {[15, 25, 45].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          setTimerRunning(false);
                          setTimerPresetMinutes(mins);
                          setTimerSecondsLeft(mins * 60);
                        }}
                        className={`px-2 py-1 rounded font-mono tabular-nums transition-colors ${
                          timerPresetMinutes === mins
                            ? 'bg-blue-50 text-blue-800 font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mins}m
                      </button>
                    ))}
                  </div>

                  <span className="font-mono text-sm font-bold tabular-nums text-slate-900 px-2 min-w-[56px] text-center">
                    {formatTimerClock(timerSecondsLeft)}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      if (timerSecondsLeft === 0) {
                        setTimerSecondsLeft(timerPresetMinutes * 60);
                      }
                      setTimerRunning((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    {timerRunning ? (
                      <>
                        <Pause className="w-3 h-3" aria-hidden="true" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3" aria-hidden="true" />
                        Start
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label="Reset study timer"
                    onClick={() => {
                      setTimerRunning(false);
                      setTimerSecondsLeft(timerPresetMinutes * 60);
                    }}
                    className="p-1.5 text-slate-500 hover:text-slate-900 bg-white border border-slate-200 rounded-md transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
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
              <div className="flex items-center justify-between gap-4 mb-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Verified Free Learning Resources
                  </h3>
                  <p className="text-xs text-slate-500">
                    Curated and link-verified free courses prioritizing NPTEL, YouTube courses, and official docs
                  </p>
                </div>
              </div>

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

              {(loadingResources || isCheckingCache) && !hasCachedResources ? (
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
              ) : hasCachedResources && resourceCache ? (
                <div className="space-y-6">
                  {loadingResources && (
                    <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-blue-50 border border-blue-200 rounded-lg">
                      <p className="text-xs font-medium text-blue-800">
                        Refreshing verified free learning links for {activeSkill.name}...
                      </p>
                      <button
                        type="button"
                        onClick={handleCancelFetch}
                        className="text-xs font-semibold text-blue-900 underline whitespace-nowrap shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                    <h4 className="text-xs font-semibold text-slate-700 mb-1.5">
                      Recommended Study Approach
                    </h4>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {resourceCache.studySummary}
                    </p>
                  </div>

                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {resourceCache.resources.map((res, idx) => {
                      const safeUrl = isSafeHttpUrl(res.url || '');
                      return (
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
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                            >
                              Open Link
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {Array.isArray(resourceCache.groundingSources) &&
                    resourceCache.groundingSources.length > 0 && (
                      <div className="border-t border-slate-100 pt-4">
                        <h4 className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                          Verified Source Links
                        </h4>
                        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                          {resourceCache.groundingSources.map((src, idx) => {
                            const safeSrcUrl = isSafeHttpUrl(src.url || '');
                            if (!safeSrcUrl) return null;
                            return (
                              <li key={`${src.url}-${idx}`}>
                                <a
                                  href={safeSrcUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-slate-600 hover:text-blue-700 underline inline-flex items-center gap-1"
                                >
                                  <span className="truncate max-w-[220px]">{src.title}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                </a>
                              </li>
                            );
                          })}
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

            {/* Practice & Interview Readiness Check */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-blue-700" aria-hidden="true" />
                    Interview & Concept Readiness Check
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Test your understanding of {activeSkill.name} with internship-style questions and talking points
                  </p>
                </div>

                <button
                  type="button"
                  disabled={Boolean(currentSkillKey && loadingPracticeKey === currentSkillKey)}
                  onClick={() =>
                    void handleGeneratePractice(Boolean(activePracticeQuestions.length > 0))
                  }
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      currentSkillKey && loadingPracticeKey === currentSkillKey ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  />
                  {currentSkillKey && loadingPracticeKey === currentSkillKey
                    ? 'Generating...'
                    : activePracticeQuestions.length
                      ? 'New Question Set'
                      : 'Generate Practice Questions'}
                </button>
              </div>

              {practiceError && (
                <div
                  role="alert"
                  className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start justify-between gap-3 text-xs text-red-800"
                >
                  <span>{practiceError}</span>
                  <button
                    type="button"
                    onClick={() => void handleGeneratePractice(true)}
                    className="font-semibold underline whitespace-nowrap shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}

              {currentSkillKey && loadingPracticeKey === currentSkillKey ? (
                <div className="space-y-3 animate-pulse" aria-busy="true">
                  <div className="h-20 bg-slate-100 rounded-lg" />
                  <div className="h-20 bg-slate-100 rounded-lg" />
                </div>
              ) : activePracticeQuestions.length > 0 && currentSkillKey ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {(['all', 'Core', 'Applied', 'Scenario'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setPracticeFilter(lvl)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                            practiceFilter === lvl
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {lvl === 'all' ? `All (${activePracticeQuestions.length})` : lvl}
                        </button>
                      ))}
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      Mastery: <strong className="text-emerald-700">{practiceMastery.confident}</strong>/
                      {practiceMastery.total} confident
                    </span>
                  </div>

                  <div className="space-y-3">
                    {filteredPracticeQuestions.map((q, idx) => {
                      const key = `${currentSkillKey}:${q.id}`;
                      const isOpen = Boolean(revealedAnswers[key]);
                      const rating = confidenceRatings[key];

                      return (
                        <div key={q.id} className="border border-slate-200 rounded-xl p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="text-xs text-slate-500 font-medium">
                              Q{idx + 1} · {q.difficulty} · {q.conceptTested}
                            </p>
                            <p className="text-sm font-semibold text-slate-900 leading-snug">
                              {q.question}
                            </p>
                          </div>
                          {rating && (
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                                rating === 'confident'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {rating === 'confident' ? 'Confident' : 'Needs Review'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedAnswers((prev) => ({ ...prev, [key]: !prev[key] }))
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
                          >
                            {isOpen ? (
                              <>
                                Hide Model Answer
                                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                              </>
                            ) : (
                              <>
                                Reveal Model Answer & Talking Points
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              </>
                            )}
                          </button>

                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                setConfidenceRatings((prev) => ({ ...prev, [key]: 'review' }))
                              }
                              className={`px-2.5 py-1 rounded border transition-colors ${
                                rating === 'review'
                                  ? 'bg-amber-50 text-amber-800 border-amber-300 font-medium'
                                  : 'text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              Needs Review
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfidenceRatings((prev) => ({ ...prev, [key]: 'confident' }))
                              }
                              className={`px-2.5 py-1 rounded border transition-colors ${
                                rating === 'confident'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300 font-medium'
                                  : 'text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              Got It
                            </button>
                          </div>
                        </div>

                        {isOpen && (
                          <div className="pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-700">
                            <p className="leading-relaxed">
                              <strong className="text-slate-900">Model Answer: </strong>
                              {q.modelAnswer}
                            </p>
                            {q.talkingPoints.length > 0 && (
                              <div>
                                <p className="font-semibold text-slate-800 mb-1">Key Talking Points:</p>
                                <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                                  {q.talkingPoints.map((pt, pIdx) => (
                                    <li key={pIdx}>{pt}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Click <strong>Generate Practice Questions</strong> above when you are ready to quiz yourself on {activeSkill.name}.
                </p>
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
