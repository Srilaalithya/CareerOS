import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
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

interface CareerSuggestionsModuleProps {
  profile: StudentProfile;
  suggestionSet: CareerSuggestionSet | null;
  suggestionsLoaded?: boolean;
  careerPlans: CareerPlan[];
  onGenerateSuggestions: () => Promise<void>;
  onSelectCareer: (career: CareerSuggestion) => Promise<void>;
  onOpenExistingPlan: (planId: string) => void;
  onEditProfile: () => void;
}

export const CareerSuggestionsModule: React.FC<CareerSuggestionsModuleProps> = ({
  profile,
  suggestionSet,
  suggestionsLoaded = true,
  careerPlans,
  onGenerateSuggestions,
  onSelectCareer,
  onOpenExistingPlan,
  onEditProfile,
}) => {
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [buildingCareerId, setBuildingCareerId] = useState<string | null>(null);
  const [customRoleTitle, setCustomRoleTitle] = useState('');
  const [customRoleSkills, setCustomRoleSkills] = useState('');
  const [error, setError] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);

  const currentFingerprint = buildProfileFingerprint(profile);
  const isProfileOutdated =
    Boolean(suggestionSet) && suggestionSet?.profileFingerprint !== currentFingerprint;

  const handleRefresh = async () => {
    setError(null);
    setLoadingSuggestions(true);
    try {
      await onGenerateSuggestions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate career suggestions.');
    } finally {
      setLoadingSuggestions(false);
    }
  };

  useEffect(() => {
    autoTriggeredRef.current = false;
  }, [profile.studentId]);

  useEffect(() => {
    if (suggestionsLoaded && !suggestionSet && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      void handleRefresh();
    }
  }, [suggestionsLoaded, suggestionSet, profile.studentId]);

  const handleChooseCareer = async (career: CareerSuggestion) => {
    setError(null);
    setBuildingCareerId(career.id);
    try {
      await onSelectCareer(career);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to build roadmap for this career.');
    } finally {
      setBuildingCareerId(null);
    }
  };

  const handleBuildCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTitle = customRoleTitle.trim();
    if (!cleanedTitle) {
      setError('Enter a target role title (for example, Embedded Systems Engineer).');
      return;
    }

    const slug = cleanedTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'custom-role';

    const parsedSkills = customRoleSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);

    const knownLower = new Set((profile.currentSkills || []).map((s) => s.trim().toLowerCase()));
    const matchedSkills = parsedSkills.filter((s) => knownLower.has(s.toLowerCase()));
    const missingSkills = parsedSkills.filter((s) => !knownLower.has(s.toLowerCase()));

    await handleChooseCareer({
      id: `custom-${slug}`,
      title: cleanedTitle.slice(0, 120),
      fitSummary: `Custom career path chosen by ${profile.name} aligned with ${profile.branch || 'academic'} coursework.`,
      jobDescription: `Target role: ${cleanedTitle}. Build practical skills, complete roadmap milestones, and ship portfolio projects tailored to this track.`,
      requiredSkills: parsedSkills.length > 0 ? parsedSkills : profile.careerInterests.slice(0, 4),
      matchedSkills,
      missingSkills,
      difficultyLevel: 'Moderate Ramp-Up',
      internshipOutlook: `Build 2-3 focused ${cleanedTitle} projects and verify your core stack fundamentals to become internship-ready.`,
    });
  };

  const suggestions = suggestionSet?.suggestions || [];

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
          <button
            type="button"
            onClick={onEditProfile}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            Update Profile
          </button>
          <button
            type="button"
            onClick={handleRefresh}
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
            onClick={handleRefresh}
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
            onClick={handleRefresh}
            className="text-xs font-semibold text-red-900 underline whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {(loadingSuggestions || !suggestionsLoaded) && suggestions.length === 0 ? (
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
            onClick={handleRefresh}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
          >
            Generate Career Suggestions
          </button>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-6">
          {suggestions.map((career) => {
            const existingPlan = careerPlans.find(
              (p) => p.careerId === career.id || p.careerTitle.toLowerCase() === career.title.toLowerCase()
            );
            const isBuildingThis = buildingCareerId === career.id;

            const matchedSkills = Array.isArray(career.matchedSkills) ? career.matchedSkills : [];
            const requiredSkills = Array.isArray(career.requiredSkills) ? career.requiredSkills : [];
            const missingSkills = Array.isArray(career.missingSkills) ? career.missingSkills : [];

            return (
              <article
                key={career.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between transition-colors hover:border-slate-300"
              >
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-2">
                    {career.difficultyLevel} ·{' '}
                    <span className="font-mono tabular-nums">
                      {matchedSkills.length}/{requiredSkills.length}
                    </span>{' '}
                    core skills matched
                  </p>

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

      {/* Custom Target Role Builder */}
      <form
        onSubmit={(e) => void handleBuildCustomRole(e)}
        className="mt-8 bg-white border border-slate-200 rounded-xl p-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="flex-1 space-y-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Have a Specific Career Role in Mind?
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Generate a personalized priority roadmap for any custom role beyond the 4 suggestions above.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                maxLength={100}
                value={customRoleTitle}
                onChange={(e) => setCustomRoleTitle(e.target.value)}
                placeholder="Target role (e.g., Embedded Systems Engineer)"
                aria-label="Custom target role title"
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
              />
              <input
                type="text"
                maxLength={200}
                value={customRoleSkills}
                onChange={(e) => setCustomRoleSkills(e.target.value)}
                placeholder="Optional focus skills (comma-separated, e.g., C, RTOS, I2C)"
                aria-label="Custom target role focus skills"
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={Boolean(buildingCareerId) || loadingSuggestions}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {buildingCareerId?.startsWith('custom-') ? 'Building Roadmap...' : 'Build Custom Roadmap'}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
};
