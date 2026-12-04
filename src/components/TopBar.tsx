import React from 'react';
import { LogOut } from 'lucide-react';
import type { AppModule } from '../types/career';

interface TopBarProps {
  activeModule: AppModule;
  onNavigate: (mod: AppModule) => void;
  hasProfile: boolean;
  hasActivePlan: boolean;
  studentName?: string;
  studentId?: string;
  onGetStarted: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: AppModule; label: string }> = [
  { id: 'login', label: 'Profile' },
  { id: 'careers', label: 'Career Paths' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'skills', label: 'Skill Studio' },
  { id: 'projects', label: 'Projects' },
  { id: 'evaluation', label: 'Evaluation' },
  { id: 'dashboard', label: 'Dashboard' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeModule,
  onNavigate,
  hasProfile,
  hasActivePlan,
  studentName,
  studentId,
  onGetStarted,
  onLogout,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('login')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 rounded"
        >
          CareerOS
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary modules"
          className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeModule === item.id;
            const needsProfile = item.id !== 'login' && !hasProfile;
            const needsPlan =
              (item.id === 'roadmap' ||
                item.id === 'skills' ||
                item.id === 'projects' ||
                item.id === 'evaluation') &&
              !hasActivePlan;
            const isGuidedLocked = needsProfile || needsPlan;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'text-blue-700'
                    : isGuidedLocked
                      ? 'text-slate-400 hover:text-slate-700'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-700"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Signed-in identity + Log Out action */}
        <div className="flex items-center gap-3 shrink-0">
          {hasProfile ? (
            <>
              {studentName && (
                <span
                  title={studentId ? `${studentName} (${studentId})` : studentName}
                  className="hidden xl:inline text-xs text-slate-600 truncate max-w-[180px]"
                >
                  {studentName}
                  {studentId && (
                    <span className="font-mono text-slate-400"> · {studentId}</span>
                  )}
                </span>
              )}
              <button
                type="button"
                onClick={onLogout}
                aria-label="Log out of current student session"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Log Out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onGetStarted}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Get Started
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
