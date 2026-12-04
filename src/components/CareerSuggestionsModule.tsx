import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Columns3,
  Compass,
  RefreshCw,
} from 'lucide-react';
import type {
  CareerPlan,
  CareerSuggestion,
  CareerSuggestionSet,
  StudentProfile,
} from '../types/career';
import { buildProfileFingerprint } from '../services/careerStorage';
import { formatFirestoreErrorMessage } from '../firebase';

interface CareerSuggestionsModuleProps {
  profile: StudentProfile;
  suggestionSet: CareerSuggestionSet | null;
  careerPlans: CareerPlan[];
  onGenerateSuggestions: (forceRefresh?: boolean) => Promise<void>;
  onSelectCareer: (career: CareerSuggestion) => Promise<void>;
  onOpenExistingPlan: (planId: string) => void;
  onEditProfile: () => void;
}

type DifficultyFilter = 'all' | CareerSuggestion['difficultyLevel'];

export const CareerSuggestionsModule: React.FC<CareerSuggestionsModuleProps> = ({
  profile,
  suggestionSet,
  careerPlans,
  onGenerateSuggestions,
  onSelectCareer,
  onOpenExistingPlan,
  onEditProfile,
}) => {
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [buildingCareerId, setBuildingCareerId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>('all');
  const autoTriggeredRef = useRef(false);

  const currentFingerprint = buildProfileFingerprint(profile);
  const isProfileOutdated =
    Boolean(suggestionSet) && suggestionSet?.profileFingerprint !== currentFingerprint;

  const handleRefresh = async (forceRefresh = true) => {
    setError(null);
    setLoadingSuggestions(true);
    try {
      await onGenerateSuggestions(forceRefresh);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to generate career suggestions.'));
    } finally {
      setLoadingSuggestions(false);
    }
  };

  useEffect(() => {
    if (!suggestionSet && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      void handleRefresh(false);
    }
  }, [suggestionSet]);

  const suggestions = suggestionSet?.suggestions || [];

  const filteredSuggestions = useMemo(() => {
    if (difficultyFilter === 'all') return suggestions;
    return suggestions.filter((s) => s.difficultyLevel === difficultyFilter);
  }, [suggestions, difficultyFilter]);

  useEffect(() => {
    if (suggestions.length >= 2 && compareIds.length === 0) {
      setCompareIds(suggestions.slice(0, 3).map((s) => s.id));
    }
  }, [suggestions.length]);

  const comparedCareers = useMemo(
    () => suggestions.filter((s) => compareIds.includes(s.id)).slice(0, 3),
    [suggestions, compareIds]
  );

  const toggleCompareCareer = (careerId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(careerId)) {
        return prev.filter((id) => id !== careerId);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), careerId];
      }
      return [...prev, careerId];
    });
  };

  const handleChooseCareer = async (career: CareerSuggestion) => {
    setError(null);
    setBuildingCareerId(career.id);
    try {
      await onSelectCareer(career);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to build roadmap for this career.'));
    } finally {
      setBuildingCareerId(null);
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 mb-8">
        <div>
          <p className="text-xs text-slate-500 mb-1">
            Module 2 · Career Discovery · {profile.name} · {profile.yearOfStudy} ·{' '}
            {profile.branch || 'General'} · {profile.skillLevel}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Personalized Career Suggestions
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Gemini AI analyzed your known skills ({(profile.currentSkills || []).length || 'starting fresh'}),
            academic year, and interests to recommend internship-ready career paths.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {suggestions.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowCompare((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                showCompare
                  ? 'bg-blue-50 text-blue-800 border border-blue-200'
                  : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
              {showCompare ? 'Hide Comparison' : 'Compare Paths'}
            </button>
          )}
          <button
            type="button"
            onClick={onEditProfile}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            Update Profile
          </button>
          <button
            type="button"
            onClick={() => void handleRefresh(true)}
            disabled={loadingSuggestions || Boolean(buildingCareerId)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingSuggestions ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loadingSuggestions ? 'Analyzing Profile...' : 'Refresh AI Suggestions'}
          </button>
        </div>
      </div>

      {isProfileOutdated && !loadingSuggestions && (
        <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-amber-900">
            Your student profile has changed since these suggestions were generated.
          </p>
          <button
            type="button"
            onClick={() => void handleRefresh(true)}
            className="px-3.5 py-1.5 text-xs font-semibold text-amber-950 bg-amber-200/70 hover:bg-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Regenerate Suggestions
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start justify-between gap-4"
        >
          <div className="flex items-start gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleRefresh(true)}
            className="text-xs font-semibold text-red-900 underline whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {showCompare && suggestions.length >= 2 && (
        <div className="mb-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Side-by-Side Career Path Comparison
              </h2>
              <p className="text-xs text-slate-500">
                Select up to 3 recommended roles to compare skill gaps and internship ramp-up.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((c) => {
                const selected = compareIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleCompareCareer(c.id)}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                      selected
                        ? 'bg-blue-50 text-blue-800 border-blue-300 font-medium'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {c.title}
                  </button>
                );
              })}
            </div>
          </div>

          {comparedCareers.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold w-36">Criteria</th>
                    {comparedCareers.map((c) => (
                      <th key={c.id} className="py-2.5 px-3 font-bold text-sm text-slate-900 min-w-[210px]">
                        {c.title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-3 pr-4 font-medium text-slate-500">Ramp-Up Tier</td>
                    {comparedCareers.map((c) => (
                      <td key={c.id} className="py-3 px-3 font-medium text-slate-800">
                        {c.difficultyLevel}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-medium text-slate-500">Skill Match</td>
                    {comparedCareers.map((c) => {
                      const matched = Array.isArray(c.matchedSkills) ? c.matchedSkills.length : 0;
                      const total = Array.isArray(c.requiredSkills) ? c.requiredSkills.length : 0;
                      const pct = total > 0 ? Math.round((matched / total) * 100) : 0;
                      return (
                        <td key={c.id} className="py-3 px-3 font-mono tabular-nums text-slate-900">
                          {matched}/{total} ({pct}%)
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-medium text-slate-500 align-top">Skills to Build</td>
                    {comparedCareers.map((c) => (
                      <td key={c.id} className="py-3 px-3 text-slate-700 align-top leading-relaxed">
                        {(Array.isArray(c.missingSkills) && c.missingSkills.length > 0
                          ? c.missingSkills
                          : c.requiredSkills || []
                        ).join(' · ')}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-medium text-slate-500 align-top">Internship Outlook</td>
                    {comparedCareers.map((c) => (
                      <td key={c.id} className="py-3 px-3 text-slate-600 align-top leading-relaxed">
                        {c.internshipOutlook}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {loadingSuggestions && suggestions.length === 0 ? (
        <div className="grid md:grid-cols-2 gap-6" aria-busy="true" aria-label="Loading career suggestions">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse"
            >
              <div className="h-3 w-40 bg-slate-200 rounded" />
              <div className="h-6 w-56 bg-slate-200 rounded" />
              <div className="h-16 w-full bg-slate-100 rounded" />
              <div className="h-12 w-full bg-slate-100 rounded" />
              <div className="h-9 w-44 bg-slate-200 rounded-lg" />
            </div>
          ))}
        </div>
      ) : suggestions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Compass className="w-8 h-8 text-blue-700 mx-auto mb-3" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-slate-900 mb-1">
            Ready to discover your career matches
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
            Generate tailored career recommendations based on your coursework, known skills, and interests.
          </p>
          <button
            type="button"
            onClick={() => void handleRefresh(true)}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
          >
            Generate Career Suggestions
          </button>
        </div>
      ) : (
        <>
          {suggestions.length >= 2 && (
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: `All Paths (${suggestions.length})` },
                    {
                      id: 'Accessible Now',
                      label: `Accessible Now (${suggestions.filter((s) => s.difficultyLevel === 'Accessible Now').length})`,
                    },
                    {
                      id: 'Moderate Ramp-Up',
                      label: `Moderate Ramp-Up (${suggestions.filter((s) => s.difficultyLevel === 'Moderate Ramp-Up').length})`,
                    },
                    {
                      id: 'Stretch Goal',
                      label: `Stretch Goal (${suggestions.filter((s) => s.difficultyLevel === 'Stretch Goal').length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDifficultyFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      difficultyFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Showing {filteredSuggestions.length} of {suggestions.length} roles
              </span>
            </div>
          )}

          {filteredSuggestions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <p className="text-sm text-slate-600 mb-3">
                No career recommendations match the selected ramp-up tier.
              </p>
              <button
                type="button"
                onClick={() => setDifficultyFilter('all')}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                Show all career paths
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-6">
              {filteredSuggestions.map((career) => {
                const existingPlan = careerPlans.find(
                  (p) => p.careerId === career.id || p.careerTitle.toLowerCase() === career.title.toLowerCase()
                );
                const isBuildingThis = buildingCareerId === career.id;

                const matchedSkills = Array.isArray(career.matchedSkills) ? career.matchedSkills : [];
                const requiredSkills = Array.isArray(career.requiredSkills) ? career.requiredSkills : [];
                const missingSkills = Array.isArray(career.missingSkills) ? career.missingSkills : [];
                const matchPercent =
                  requiredSkills.length > 0
                    ? Math.min(100, Math.round((matchedSkills.length / requiredSkills.length) * 100))
                    : 0;

                return (
                  <article
                    key={career.id}
                    className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between transition-colors hover:border-slate-300"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <p className="text-xs font-medium text-slate-500">
                          {career.difficultyLevel} ·{' '}
                          <span className="font-mono tabular-nums">
                            {matchedSkills.length}/{requiredSkills.length}
                          </span>{' '}
                          core skills matched
                        </p>
                        <span className="text-xs font-mono tabular-nums font-semibold text-blue-700">
                          {matchPercent}% fit
                        </span>
                      </div>

                      <div className="h-1 bg-slate-100 rounded-full overflow-hidden mb-3">
                        <div
                          className="h-full bg-blue-700 rounded-full transition-all"
                          style={{ width: `${matchPercent}%` }}
                        />
                      </div>

                      <h2 className="font-display text-xl font-bold text-slate-900 mb-2">
                        {career.title}
                      </h2>

                  <p className="text-sm text-slate-800 leading-relaxed mb-3">
                    {career.fitSummary}
                  </p>

                  <div className="border-t border-slate-100 pt-3 mb-4">
                    <h3 className="text-xs font-semibold text-slate-500 mb-1">Job Description</h3>
                    <p className="text-sm text-slate-600 leading-relaxed">{career.jobDescription}</p>
                  </div>

                  <div className="border-t border-slate-100 pt-3 mb-4 space-y-2.5">
                    <h3 className="text-xs font-semibold text-slate-500">Skills Required</h3>

                    {matchedSkills.length > 0 && (
                      <div className="text-xs text-slate-700 leading-relaxed">
                        <span className="font-semibold text-emerald-700 inline-flex items-center gap-1 mr-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Already Known:
                        </span>
                        <span>{matchedSkills.join(' · ')}</span>
                      </div>
                    )}

                    <div className="text-xs text-slate-700 leading-relaxed">
                      <span className="font-semibold text-slate-900 mr-1.5">To Build:</span>
                      <span>
                        {(missingSkills.length > 0 ? missingSkills : requiredSkills).join(' · ')}
                      </span>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-3 mb-6">
                    <p className="text-xs text-slate-600 leading-relaxed">
                      <span className="font-semibold text-slate-800">Internship Outlook: </span>
                      {career.internshipOutlook}
                    </p>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center justify-between gap-3">
                  {existingPlan ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenExistingPlan(existingPlan.id)}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                      >
                        <Briefcase className="w-4 h-4" aria-hidden="true" />
                        Open Saved Roadmap
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChooseCareer(career)}
                        disabled={Boolean(buildingCareerId)}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 underline whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {isBuildingThis ? 'Regenerating...' : 'Rebuild Roadmap'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleChooseCareer(career)}
                      disabled={Boolean(buildingCareerId)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                    >
                      {isBuildingThis ? 'Building Roadmap...' : 'Select Path & Build Roadmap'}
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
};
