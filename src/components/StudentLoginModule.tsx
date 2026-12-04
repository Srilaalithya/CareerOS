import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Check, Compass, Copy, History, KeyRound, LogOut, Save, X } from 'lucide-react';
import type { SkillLevel, StudentProfile, YearOfStudy } from '../types/career';
import { formatFirestoreErrorMessage } from '../firebase';
import { copyTextToClipboard } from '../utils/formatters';
import { TagInput } from './TagInput';

const RECENT_PROFILES_KEY = 'careeros_recent_students';

interface RecentStudentEntry {
  studentId: string;
  name: string;
  branch: string;
  yearOfStudy: YearOfStudy;
  skillLevel: SkillLevel;
}

function loadRecentStudents(): RecentStudentEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENT_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentStudent(profile: StudentProfile): RecentStudentEntry[] {
  const existing = loadRecentStudents().filter((r) => r.studentId !== profile.studentId);
  const next: RecentStudentEntry[] = [
    {
      studentId: profile.studentId,
      name: profile.name,
      branch: profile.branch,
      yearOfStudy: profile.yearOfStudy,
      skillLevel: profile.skillLevel,
    },
    ...existing,
  ].slice(0, 5);
  try {
    window.localStorage.setItem(RECENT_PROFILES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

interface StudentLoginModuleProps {
  profile: StudentProfile | null;
  showOnboardingForm: boolean;
  onStartOnboarding: () => void;
  onCancelOnboarding: () => void;
  onResumeById: (studentId: string) => Promise<void>;
  onCreateOrSaveProfile: (input: {
    name: string;
    yearOfStudy: YearOfStudy;
    branch: string;
    skillLevel: SkillLevel;
    currentSkills: string[];
    areasOfInterest: string[];
    careerInterests: string[];
  }) => Promise<void>;
  onGoToCareers: () => void;
  onLogout: () => void;
}

const YEARS: YearOfStudy[] = ['1st Year', '2nd Year', '3rd Year', '4th Year', 'Graduate'];
const SKILL_LEVELS: SkillLevel[] = ['Beginner', 'Intermediate', 'Advanced'];

const BRANCH_SUGGESTIONS = [
  'Computer Science & Engineering',
  'Information Technology',
  'AI & Data Science',
  'Electronics & Communication',
  'Electrical Engineering',
  'Mechanical Engineering',
];

const SKILL_SUGGESTIONS = [
  'Python',
  'HTML/CSS',
  'JavaScript',
  'TypeScript',
  'React',
  'C++',
  'Java',
  'SQL',
  'Git',
  'Data Structures',
  'Machine Learning',
  'Figma',
];

const AREA_SUGGESTIONS = [
  'Web Development',
  'Artificial Intelligence',
  'Data Science',
  'Cloud & DevOps',
  'Mobile Engineering',
  'Cybersecurity',
  'UI/UX Systems',
  'Distributed Systems',
];

const CAREER_SUGGESTIONS = [
  'Frontend Developer',
  'Full Stack Developer',
  'AI/ML Engineer',
  'Backend Engineer',
  'Data Scientist',
  'Cloud Engineer',
  'Mobile Developer',
  'Product Engineer',
];

export const StudentLoginModule: React.FC<StudentLoginModuleProps> = ({
  profile,
  showOnboardingForm,
  onStartOnboarding,
  onCancelOnboarding,
  onResumeById,
  onCreateOrSaveProfile,
  onGoToCareers,
  onLogout,
}) => {
  const [name, setName] = useState(profile?.name || '');
  const [yearOfStudy, setYearOfStudy] = useState<YearOfStudy>(profile?.yearOfStudy || '2nd Year');
  const [branch, setBranch] = useState(profile?.branch || '');
  const [skillLevel, setSkillLevel] = useState<SkillLevel>(profile?.skillLevel || 'Beginner');
  const [currentSkills, setCurrentSkills] = useState<string[]>(profile?.currentSkills || []);
  const [areasOfInterest, setAreasOfInterest] = useState<string[]>(profile?.areasOfInterest || []);
  const [careerInterests, setCareerInterests] = useState<string[]>(profile?.careerInterests || []);

  const [resumeIdInput, setResumeIdInput] = useState('');
  const [resuming, setResuming] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [recentProfiles, setRecentProfiles] = useState<RecentStudentEntry[]>(loadRecentStudents);

  useEffect(() => {
    if (profile) {
      setName(profile.name);
      setYearOfStudy(profile.yearOfStudy);
      setBranch(profile.branch || '');
      setSkillLevel(profile.skillLevel);
      setCurrentSkills(profile.currentSkills || []);
      setAreasOfInterest(profile.areasOfInterest || []);
      setCareerInterests(profile.careerInterests || []);
      setRecentProfiles(saveRecentStudent(profile));
    } else {
      setName('');
      setYearOfStudy('2nd Year');
      setBranch('');
      setSkillLevel('Beginner');
      setCurrentSkills([]);
      setAreasOfInterest([]);
      setCareerInterests([]);
    }
  }, [profile]);

  const handleResumeWithId = async (targetId: string) => {
    setResumeError(null);
    const cleaned = targetId.trim();
    if (!cleaned) {
      setResumeError('Enter your Student ID (for example, COS-7K9M2P4Q8R).');
      return;
    }
    setResuming(true);
    try {
      await onResumeById(cleaned);
    } catch (err) {
      setResumeError(
        formatFirestoreErrorMessage(err, 'Unable to find a student profile for that ID.')
      );
    } finally {
      setResuming(false);
    }
  };

  const handleResumeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleResumeWithId(resumeIdInput);
  };

  const handleRemoveRecent = (targetId: string) => {
    const next = recentProfiles.filter((entry) => entry.studentId !== targetId);
    setRecentProfiles(next);
    try {
      window.localStorage.setItem(RECENT_PROFILES_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const handleCopyId = async () => {
    if (!profile?.studentId) return;
    const copied = await copyTextToClipboard(profile.studentId);
    if (copied) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    }
  };

  const profileCompleteness = useMemo(() => {
    const checks = [
      name.trim().length > 0,
      branch.trim().length > 0,
      currentSkills.length > 0,
      areasOfInterest.length > 0,
      careerInterests.length > 0,
    ];
    const completed = checks.filter(Boolean).length;
    return {
      completed,
      total: checks.length,
      percent: Math.round((completed / checks.length) * 100),
    };
  }, [name, branch, currentSkills.length, areasOfInterest.length, careerInterests.length]);

  const handleSubmit = async (e: React.FormEvent, proceedToCareers: boolean) => {
    e.preventDefault();
    setFormError(null);
    setSaveMessage(null);

    if (!name.trim()) {
      setFormError('Please enter your full name.');
      return;
    }

    if (!branch.trim()) {
      setFormError('Please enter your academic branch or major.');
      return;
    }

    if (areasOfInterest.length === 0 && careerInterests.length === 0) {
      setFormError(
        'Add at least one area of interest or career interest so Gemini AI can tailor recommendations.'
      );
      return;
    }

    setSaving(true);
    try {
      await onCreateOrSaveProfile({
        name: name.trim(),
        yearOfStudy,
        branch: branch.trim(),
        skillLevel,
        currentSkills,
        areasOfInterest,
        careerInterests,
      });
      setSaveMessage('Student profile saved.');
      if (proceedToCareers) {
        onGoToCareers();
      }
    } catch (err) {
      setFormError(formatFirestoreErrorMessage(err, 'Unable to save profile.'));
    } finally {
      setSaving(false);
    }
  };

  // Welcome Landing View (No Picture)
  if (!profile && !showOnboardingForm) {
    return (
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-start pb-12 border-b border-slate-200">
          <div className="lg:col-span-7">
            <p className="text-xs font-medium text-blue-700 mb-3">
              Student Career Companion · From First Coursework to Internship Ready
            </p>
            <h1
              className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] mb-5"
              style={{ textWrap: 'balance' }}
            >
              Turn your college skills into a clear career roadmap.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
              CareerOS helps college students at every stage—from first-year beginners to
              advanced builders—discover matching tech roles, follow a priority-ordered
              skill checklist, and study from verified free resources.
            </p>

            <button
              type="button"
              onClick={onStartOnboarding}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Get Started
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Lightweight Returning Student Resume by Student ID */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
              <KeyRound className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <span>Returning Student?</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed mb-4">
              Enter your unique Student ID (for example, <span className="font-mono">COS-7K9M2P4Q8R</span>) to restore your profile, career roadmap, checklists, and study notes.
            </p>
            <form onSubmit={handleResumeSubmit} className="space-y-3">
              <input
                type="text"
                value={resumeIdInput}
                onChange={(e) => {
                  setResumeIdInput(e.target.value);
                  setResumeError(null);
                }}
                placeholder="Enter your Student ID"
                aria-label="Student ID"
                className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 placeholder:normal-case placeholder:font-sans focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
              <button
                type="submit"
                disabled={resuming}
                className="w-full px-4 py-2.5 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                {resuming ? 'Loading Profile...' : 'Resume Progress'}
              </button>
            </form>
            {resumeError && (
              <p role="alert" className="mt-3 text-xs text-red-700">
                {resumeError}
              </p>
            )}

            {recentProfiles.length > 0 && (
              <div className="mt-5 pt-4 border-t border-slate-100 space-y-2.5">
                <p className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Recent Profiles on This Browser
                </p>
                <div className="space-y-1.5">
                  {recentProfiles.map((entry) => (
                    <div
                      key={entry.studentId}
                      className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg hover:border-blue-300 transition-colors"
                    >
                      <button
                        type="button"
                        disabled={resuming}
                        onClick={() => void handleResumeWithId(entry.studentId)}
                        className="text-left min-w-0 flex-1 disabled:opacity-50"
                      >
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {entry.name}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          <span className="font-mono text-slate-700">{entry.studentId}</span> ·{' '}
                          {entry.yearOfStudy} · {entry.branch}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveRecent(entry.studentId)}
                        aria-label={`Remove saved ID ${entry.studentId}`}
                        className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="pt-10 grid sm:grid-cols-3 gap-8">
          <div>
            <p className="text-xs font-mono tabular-nums text-slate-500 mb-1.5">01</p>
            <h2 className="text-sm font-semibold text-slate-900 mb-1">Instant Student ID</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Enter your academic profile and receive a unique ID—no account barriers.
            </p>
          </div>
          <div>
            <p className="text-xs font-mono tabular-nums text-slate-500 mb-1.5">02</p>
            <h2 className="text-sm font-semibold text-slate-900 mb-1">AI Career Fit</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Explore roles matched to your branch, current skills, and internship goals.
            </p>
          </div>
          <div>
            <p className="text-xs font-mono tabular-nums text-slate-500 mb-1.5">03</p>
            <h2 className="text-sm font-semibold text-slate-900 mb-1">Free Skill Studio</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Track priority checklists alongside real NPTEL, YouTube, and docs links.
            </p>
          </div>
        </div>
      </section>
    );
  }

  // Student Profile Creation / Editing Form (No Google Auth Required)
  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 mb-8">
        <div>
          {profile ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1.5">
              <span>Module 1 · Student Profile</span>
              <span aria-hidden="true">·</span>
              <span>
                Student ID:{' '}
                <strong className="font-mono text-slate-900 select-all">
                  {profile.studentId}
                </strong>
              </span>
              <button
                type="button"
                onClick={handleCopyId}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded transition-colors"
              >
                {copiedId ? (
                  <>
                    <Check className="w-3 h-3" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" aria-hidden="true" />
                    Copy ID
                  </>
                )}
              </button>
            </div>
          ) : (
            <p className="text-xs text-slate-500 mb-1">
              Module 1 · New Student Onboarding · Unique Student ID generated automatically
            </p>
          )}
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {profile ? 'Your Academic & Skill Profile' : 'Enter Your Student Details'}
          </h1>
          {profile && (
            <p className="text-xs text-slate-500 mt-1">
              Save your Student ID (<span className="font-mono">{profile.studentId}</span>) to
              revisit your roadmap and checklist progress anytime.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {!profile && (
            <button
              type="button"
              onClick={onCancelOnboarding}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              ← Back / Resume with ID
            </button>
          )}
          {profile && (
            <>
              <button
                type="button"
                onClick={onGoToCareers}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <Compass className="w-4 h-4" aria-hidden="true" />
                View Career Suggestions
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Log out
              </button>
            </>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => handleSubmit(e, true)}
        className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-8"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <p className="text-xs font-semibold text-slate-800">Profile Signals for AI Matching</p>
            <p className="text-xs text-slate-500">
              Stronger skill and interest inputs improve career path accuracy.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-28 h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-700 rounded-full transition-all"
                style={{ width: `${profileCompleteness.percent}%` }}
              />
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
              {profileCompleteness.completed}/{profileCompleteness.total} ready
            </span>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800"
          >
            {formError}
          </div>
        )}

        {saveMessage && (
          <div
            role="status"
            className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900 flex items-center justify-between gap-4"
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              {saveMessage}
            </span>
            <button
              type="button"
              onClick={onGoToCareers}
              className="text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0"
            >
              Open Career Paths →
            </button>
          </div>
        )}

        {/* Identity, Branch & Skill Level */}
        <div className="grid sm:grid-cols-2 gap-6">
          <div>
            <label htmlFor="student-name" className="block text-sm font-semibold text-slate-900 mb-1.5">
              Full Name
            </label>
            <p className="text-xs text-slate-500 mb-2">Used to personalize your career workspace.</p>
            <input
              id="student-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Aarav Sharma"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <div>
            <span className="block text-sm font-semibold text-slate-900 mb-1.5">
              Current Skill Level
            </span>
            <p className="text-xs text-slate-500 mb-2">
              Calibrates roadmap depth from foundations to advanced topics.
            </p>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {SKILL_LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSkillLevel(lvl)}
                  className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    skillLevel === lvl
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div>
            <label
              htmlFor="student-branch"
              className="block text-sm font-semibold text-slate-900 mb-1.5"
            >
              Branch / Major
            </label>
            <p className="text-xs text-slate-500 mb-2">
              Your degree stream or academic department.
            </p>
            <input
              id="student-branch"
              type="text"
              required
              maxLength={100}
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="e.g., Computer Science & Engineering"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 mb-2.5"
            />
            <div className="flex flex-wrap gap-1.5">
              {BRANCH_SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setBranch(item)}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    branch.toLowerCase() === item.toLowerCase()
                      ? 'bg-blue-50 text-blue-800 border-blue-200 font-medium'
                      : 'text-slate-600 border-slate-200 hover:text-blue-700 hover:bg-blue-50'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-sm font-semibold text-slate-900 mb-1.5">Year of Study</span>
            <p className="text-xs text-slate-500 mb-2">
              Helps tailor internship readiness timelines to your graduation horizon.
            </p>
            <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
              {YEARS.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setYearOfStudy(yr)}
                  className={`py-2 px-3.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    yearOfStudy === yr
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="border-t border-slate-200 pt-6">
          <TagInput
            id="current-skills"
            label="Current Skills Known"
            helperText="List programming languages, tools, or coursework skills you already know (leave empty if you are just starting out)."
            placeholder="Type a skill and press Enter (e.g., Python, HTML/CSS, SQL)"
            values={currentSkills}
            onChange={setCurrentSkills}
            suggestions={SKILL_SUGGESTIONS}
            maxItems={30}
          />
        </div>

        <div className="border-t border-slate-200 pt-6">
          <TagInput
            id="areas-of-interest"
            label="Areas of Interest"
            helperText="Broad academic or technology domains that excite you."
            placeholder="Type a domain and press Enter (e.g., Artificial Intelligence, Web Systems)"
            values={areasOfInterest}
            onChange={setAreasOfInterest}
            suggestions={AREA_SUGGESTIONS}
            maxItems={20}
          />
        </div>

        <div className="border-t border-slate-200 pt-6">
          <TagInput
            id="career-interests"
            label="Career Interests"
            helperText="Target roles or career paths you want to explore."
            placeholder="Type a role and press Enter (e.g., Frontend Developer, AI/ML Engineer)"
            values={careerInterests}
            onChange={setCareerInterests}
            suggestions={CAREER_SUGGESTIONS}
            maxItems={20}
          />
        </div>

        <div className="border-t border-slate-200 pt-6 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            Saved in Cloud Firestore under your unique Student ID so progress persists across refreshes.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {profile && (
              <button
                type="button"
                disabled={saving}
                onClick={(e) => handleSubmit(e, false)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              {saving
                ? profile
                  ? 'Saving...'
                  : 'Creating Student Profile...'
                : profile
                  ? 'Save & Discover Careers'
                  : 'Get Started'}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </form>
    </section>
  );
};
