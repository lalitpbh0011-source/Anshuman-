/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  BarChart3,
  BookMarked,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  FileQuestion,
  FileText,
  FolderOpen,
  GraduationCap,
  History,
  LayoutDashboard,
  Lock,
  Menu,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Sun,
  Target,
  Timer,
  Trophy,
  UserRound,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { AcademicProfile } from './components/AcademicProfile';
import { AmbientBackground } from './components/AmbientBackground';
import { AIStudyAssistant } from './components/AIStudyAssistant';
import { Analytics } from './components/Analytics';
import { CommandPalette } from './components/CommandPalette';
import { DailyPlanner } from './components/DailyPlanner';
import { Dashboard } from './components/Dashboard';
import { ExamCountdown } from './components/ExamCountdown';
import { GoalsAchievements } from './components/GoalsAchievements';
import { KnowledgeCentre } from './components/KnowledgeCentre';
import { MistakeTracker } from './components/MistakeTracker';
import { PomodoroTimer } from './components/PomodoroTimer';
import { QuestionBank } from './components/QuestionBank';
import { ResourceLibrary } from './components/ResourceLibrary';
import { RevisionCentre } from './components/RevisionCentre';
import { Settings } from './components/Settings';
import { StudyHistory } from './components/StudyHistory';
import { StudyJournal } from './components/StudyJournal';
import { SubjectManager } from './components/SubjectManager';
import { PomodoroProvider, usePomodoro } from './context/PomodoroContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { db, initializeDatabase, mergeAppSettings, updateAppSettings } from './db/database';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  createDefaultStudentProfile,
  PRIMARY_PROFILE_ID,
  verifyPrivacyPin,
} from './lib/academicProfile';
import { createId, formatClockSeconds, getLocalDateKey } from './lib/dateUtils';
import { natureAudio } from './lib/natureAudio';
import { getSubjectColor, getSubjectIconComponent, hexToRgba } from './lib/subjectTheme';
import { isLivingEnvironment } from './lib/wallpapers';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type NavRoute,
  type TaskPriority,
} from './types/study';

const StudyArena = React.lazy(() =>
  import('./components/StudyArena').then((m) => ({ default: m.StudyArena }))
);
const MockTestCentre = React.lazy(() =>
  import('./components/MockTestCentre').then((m) => ({ default: m.MockTestCentre }))
);
const DigitalNotesCentre = React.lazy(() =>
  import('./components/DigitalNotesCentre').then((m) => ({ default: m.DigitalNotesCentre }))
);
const DigitalPod = React.lazy(() =>
  import('./components/pod/DigitalPod').then((m) => ({ default: m.DigitalPod }))
);

const PRIMARY_NAV: Array<{
  id: NavRoute;
  label: string;
  section: 'workspace' | 'curriculum' | 'practice' | 'insights';
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', section: 'workspace', icon: LayoutDashboard },
  { id: 'profile', label: 'Academic Profile', section: 'workspace', icon: UserRound },
  { id: 'focus', label: 'Concentration', section: 'workspace', icon: Timer },
  { id: 'planner', label: 'Study Planner', section: 'workspace', icon: CalendarCheck },
  { id: 'subjects', label: 'Subjects & Chapters', section: 'curriculum', icon: BookOpen },
  { id: 'revisions', label: 'Revision Centre', section: 'curriculum', icon: CalendarClock },
  { id: 'exams', label: 'Exam Countdown', section: 'curriculum', icon: GraduationCap },
  { id: 'arena', label: 'Study Arena', section: 'practice', icon: Trophy },
  { id: 'mock_tests', label: 'Mock Tests', section: 'practice', icon: ClipboardCheck },
  { id: 'notebooks', label: 'Digital Notes', section: 'practice', icon: NotebookPen },
  { id: 'mistakes', label: 'Mistake Tracker', section: 'practice', icon: AlertTriangle },
  { id: 'questions', label: 'Question Bank', section: 'practice', icon: FileQuestion },
  { id: 'knowledge', label: 'Knowledge Centre', section: 'practice', icon: FileText },
  { id: 'journal', label: 'Daily Journal', section: 'practice', icon: BookMarked },
  { id: 'resources', label: 'Resource Library', section: 'practice', icon: FolderOpen },
  { id: 'history', label: 'Study History', section: 'insights', icon: History },
  { id: 'analytics', label: 'Analytics', section: 'insights', icon: BarChart3 },
  { id: 'goals', label: 'Goals & Achievements', section: 'insights', icon: Target },
  { id: 'settings', label: 'Settings', section: 'insights', icon: SettingsIcon },
];

const NAV_SECTION_LABELS: Record<'workspace' | 'curriculum' | 'practice' | 'insights', string> = {
  workspace: 'Workspace',
  curriculum: 'Curriculum',
  practice: 'Practice & Notes',
  insights: 'Insights & System',
};

interface WorkspaceShellProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

const WorkspaceShell: React.FC<WorkspaceShellProps> = ({ settings, onUpdateSettings }) => {
  const [route, setRoute] = useState<NavRoute>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [focusedSubjectId, setFocusedSubjectId] = useState<string | null>(null);
  const [audioGestureUnlocked, setAudioGestureUnlocked] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);

  // Quick-add task modal state
  const [qtTitle, setQtTitle] = useState('');
  const [qtSubjectId, setQtSubjectId] = useState('');
  const [qtDate, setQtDate] = useState(() => getLocalDateKey());
  const [qtStartTime, setQtStartTime] = useState('');
  const [qtMinutes, setQtMinutes] = useState('45');
  const [qtPriority, setQtPriority] = useState<TaskPriority>('medium');

  const isOnline = useOnlineStatus();
  const { timer, remainingMs, elapsedActiveMs, selectSubject, selectChapter, start } = usePomodoro();

  const subjects = useLiveQuery(() => db.subjects.orderBy('order').toArray(), []) ?? [];
  const chapters = useLiveQuery(() => db.chapters.toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const dailyGoals = useLiveQuery(() => db.dailyGoals.toArray(), []) ?? [];
  const testResults = useLiveQuery(() => db.testResults.toArray(), []) ?? [];
  const revisions = useLiveQuery(() => db.revisions.toArray(), []) ?? [];
  const exams = useLiveQuery(() => db.exams.toArray(), []) ?? [];
  const mistakes = useLiveQuery(() => db.mistakes.toArray(), []) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const journals = useLiveQuery(() => db.journals.toArray(), []) ?? [];
  const resources = useLiveQuery(() => db.resources.toArray(), []) ?? [];
  const breakSessions = useLiveQuery(() => db.breakSessions.toArray(), []) ?? [];
  const arenaQuestions = useLiveQuery(() => db.arenaQuestions.toArray(), []) ?? [];
  const arenaAttempts = useLiveQuery(() => db.arenaAttempts.toArray(), []) ?? [];
  const arenaBookmarks = useLiveQuery(() => db.arenaBookmarks.toArray(), []) ?? [];
  const practiceSets = useLiveQuery(() => db.practiceSets.toArray(), []) ?? [];
  const mockAttempts = useLiveQuery(() => db.mockAttempts.toArray(), []) ?? [];
  const notebooks = useLiveQuery(() => db.notebooks.toArray(), []) ?? [];
  const notebookNotes = useLiveQuery(() => db.notebookNotes.toArray(), []) ?? [];
  const paperRepo = useLiveQuery(() => db.paperRepo.toArray(), []) ?? [];
  const pyqCollections = useLiveQuery(() => db.pyqCollections.toArray(), []) ?? [];
  const mockPapers = useLiveQuery(() => db.mockPapers.toArray(), []) ?? [];
  const profileRecord = useLiveQuery(() => db.profile.get(PRIMARY_PROFILE_ID), [], undefined);

  const bookmarkedIds = useMemo(
    () => new Set(arenaBookmarks.map((b) => b.questionId)),
    [arenaBookmarks]
  );

  // Optional local privacy lock (OFF by default)
  const [workspaceLocked, setWorkspaceLocked] = useState(false);
  const [lockChecked, setLockChecked] = useState(false);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const profile = useMemo(
    () =>
      profileRecord ??
      createDefaultStudentProfile({
        studentName: settings.studentName,
        academicSession: settings.academicYearLabel || '2026–27',
        dailyGoalMinutes: settings.defaultDailyTargetMinutes,
        enrolledSubjectIds: subjects.map((s) => s.id),
      }),
    [profileRecord, settings.studentName, settings.academicYearLabel, settings.defaultDailyTargetMinutes, subjects]
  );

  useEffect(() => {
    if (profileRecord !== undefined && !lockChecked) {
      setLockChecked(true);
      if (profileRecord.privacyLockEnabled && profileRecord.privacyPinHash) {
        setWorkspaceLocked(true);
      }
    }
  }, [profileRecord, lockChecked]);

  const { notify } = useToast();

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    const ok = await verifyPrivacyPin(
      unlockPin,
      profile.privacyPinHash,
      profile.privacyPinSalt
    );
    if (!ok) {
      setUnlockError('Incorrect PIN. Please try again.');
      notify({
        title: 'Access Denied',
        message: 'Incorrect privacy PIN entered.',
        tone: 'error',
      });
      return;
    }
    setUnlockPin('');
    setWorkspaceLocked(false);
    notify({
      title: 'Workspace Unlocked',
      message: 'Welcome back to STUDY OS 2027.',
      tone: 'success',
      durationMs: 2800,
    });
  };

  const todayKey = getLocalDateKey();
  const todayTargetMinutes =
    dailyGoals.find((g) => g.date === todayKey)?.targetMinutes ??
    settings.defaultDailyTargetMinutes;

  const overdueCount = revisions.filter(
    (r) => r.status === 'pending' && r.scheduledDate < todayKey
  ).length;

  const visibleNav = useMemo(() => {
    const hidden = new Set(settings.hiddenNavItems ?? []);
    return PRIMARY_NAV.filter(
      (item) => item.id === 'dashboard' || item.id === 'settings' || !hidden.has(item.id)
    );
  }, [settings.hiddenNavItems]);

  const handleNavigate = useCallback((nextRoute: NavRoute, subjectId?: string) => {
    setRoute(nextRoute);
    if (subjectId) setFocusedSubjectId(subjectId);
    else if (nextRoute !== 'subjects') setFocusedSubjectId(null);
    setMobileMenuOpen(false);
  }, []);

  const openQuickAddTask = useCallback(() => {
    setQtTitle('');
    setQtSubjectId((prev) => prev || subjects[0]?.id || '');
    setQtDate(getLocalDateKey());
    setQtStartTime('');
    setQtMinutes('45');
    setQtPriority('medium');
    setQuickTaskOpen(true);
  }, [subjects]);

  const handleStartFocusFromTask = useCallback(
    (subjectId: string, chapterId: string | null) => {
      if (timer.status === 'idle') {
        selectSubject(subjectId);
        selectChapter(chapterId);
        start();
      }
      handleNavigate('focus');
    },
    [timer.status, selectSubject, selectChapter, start, handleNavigate]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.theme === 'dark');
    root.classList.toggle('reduce-motion', settings.reducedMotion);
    root.setAttribute('data-accent', settings.accentColor || 'blue');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', settings.theme === 'dark' ? '#0d0e11' : '#f4f5f7');
    }
  }, [settings.theme, settings.reducedMotion, settings.accentColor]);

  // Never autoplay ambient sound across page reloads: require an explicit user gesture in this session
  const handleWrappedUpdateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      if (patch.environmentSoundEnabled === true) {
        setAudioGestureUnlocked(true);
      }
      if (patch.environmentMuted === false && settings.environmentSoundEnabled) {
        setAudioGestureUnlocked(true);
      }
      await onUpdateSettings(patch);
    },
    [onUpdateSettings, settings.environmentSoundEnabled]
  );

  useEffect(() => {
    natureAudio.sync({
      wallpaperId: settings.wallpaperId,
      enabled: audioGestureUnlocked && settings.environmentSoundEnabled,
      muted: settings.environmentMuted,
      volume: settings.environmentSoundVolume,
      mixer: settings.audioMixer,
    });
  }, [
    audioGestureUnlocked,
    settings.wallpaperId,
    settings.environmentSoundEnabled,
    settings.environmentMuted,
    settings.environmentSoundVolume,
    settings.audioMixer,
  ]);

  useEffect(() => {
    return () => {
      natureAudio.stop();
    };
  }, []);

  // Global keyboard shortcuts (disabled while locked; ignores inputs/textareas/selects)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (workspaceLocked && profile.privacyLockEnabled) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        setCommandOpen(false);
        setQuickTaskOpen(false);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);
      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === 'n') {
          e.preventDefault();
          openQuickAddTask();
        } else if (key === 'f') {
          e.preventDefault();
          handleNavigate('focus');
        } else if (key === 'd') {
          e.preventDefault();
          handleNavigate('dashboard');
        } else if (key === 'm') {
          e.preventDefault();
          void handleWrappedUpdateSettings({ environmentMuted: !settings.environmentMuted });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    workspaceLocked,
    profile.privacyLockEnabled,
    openQuickAddTask,
    handleNavigate,
    handleWrappedUpdateSettings,
    settings.environmentMuted,
  ]);

  const handleQuickTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(5, Math.round(Number(qtMinutes) || 45));
    if (!qtTitle.trim()) return;
    await db.tasks.add({
      id: createId('task'),
      date: qtDate || todayKey,
      startTime: qtStartTime || undefined,
      title: qtTitle.trim(),
      subjectId: qtSubjectId || subjects[0]?.id || '',
      chapterId: null,
      priority: qtPriority,
      plannedMinutes: mins,
      completed: false,
      completedAt: null,
      createdAt: Date.now(),
    });
    setQuickTaskOpen(false);
  };

  const isAmbientSoundPlaying =
    audioGestureUnlocked &&
    settings.environmentSoundEnabled &&
    isLivingEnvironment(settings.wallpaperId);

  const activeTimerSecs =
    timer.mode === 'stopwatch'
      ? Math.floor(elapsedActiveMs / 1000)
      : Math.ceil(remainingMs / 1000);

  const activeNavMeta =
    route === 'assistant'
      ? { label: 'AI Study Assistant', icon: Sparkles }
      : PRIMARY_NAV.find((n) => n.id === route) ?? { label: 'Dashboard', icon: LayoutDashboard };
  const currentNavLabel = activeNavMeta.label;
  const CurrentNavIcon = activeNavMeta.icon;

  const collapsed = settings.sidebarCollapsed;
  const isLocked = workspaceLocked && profile.privacyLockEnabled;

  if (isLocked) {
    return (
      <div className="relative min-h-screen w-full text-zinc-900 dark:text-zinc-100">
        <AmbientBackground
          wallpaperId={settings.wallpaperId}
          brightness={settings.wallpaperBrightness}
          blur={Math.max(settings.wallpaperBlur, 10)}
          ambientMotion={settings.ambientMotion}
          reducedMotion={settings.reducedMotion}
          theme={settings.theme}
          speed={settings.environmentSpeed}
          lowPower={settings.environmentLowPower}
          quality={settings.environmentQuality}
          reflections={settings.environmentReflections}
        />
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xl"
          role="dialog"
          aria-modal="true"
          aria-label="Unlock STUDY OS 2027"
        >
          <form
            onSubmit={(e) => void handleUnlockSubmit(e)}
            className="toast-enter w-full max-w-sm rounded-2xl border border-zinc-200/80 bg-white/95 p-6 shadow-2xl dark:border-white/10 dark:bg-[#12151d]/95"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#315EEA]/15 text-[#315EEA]">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-center font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              STUDY OS 2027 Locked
            </h2>
            <p className="mt-1 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Private academic records are hidden until unlocked with your local PIN.
            </p>
            <input
              autoFocus
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={unlockPin}
              onChange={(e) => setUnlockPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter PIN"
              autoComplete="off"
              className="mt-4 w-full rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-center font-mono text-base tracking-[0.35em] text-zinc-900 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
            />
            {unlockError && (
              <p className="mt-2 text-center text-xs font-medium text-rose-500">{unlockError}</p>
            )}
            <button
              type="submit"
              className="mt-4 w-full rounded-xl bg-[#315EEA] py-2.5 text-xs font-semibold text-white hover:bg-[#254bd1]"
            >
              Unlock Workspace
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen w-full text-zinc-900 dark:text-zinc-100">
      <AmbientBackground
        wallpaperId={settings.wallpaperId}
        brightness={settings.wallpaperBrightness}
        blur={settings.wallpaperBlur}
        ambientMotion={settings.ambientMotion}
        reducedMotion={settings.reducedMotion}
        theme={settings.theme}
        speed={settings.environmentSpeed}
        lowPower={settings.environmentLowPower}
        quality={settings.environmentQuality}
        reflections={settings.environmentReflections}
      />

      <div className="relative z-10 flex min-h-screen w-full overflow-x-hidden">
        {/* Fixed Collapsible Desktop Sidebar */}
        <aside
          className={`hidden lg:flex lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 flex-col border-r border-zinc-200/80 bg-white/90 backdrop-blur-2xl transition-[width] duration-200 dark:border-slate-400/12 dark:bg-[#060a14]/94 ${
            collapsed ? 'w-[68px]' : 'w-[256px]'
          }`}
        >
          <div
            className="h-px w-full shrink-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(59,130,246,0.9) 0%, rgba(34,211,238,0.85) 55%, rgba(139,92,246,0.4) 100%)',
            }}
          />
          <div
            className={`flex h-14 items-center border-b border-zinc-200/70 dark:border-slate-400/10 ${
              collapsed ? 'justify-center px-2' : 'justify-between px-4'
            }`}
          >
            {!collapsed && (
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-cyan-400 text-[11px] font-bold text-slate-950 shadow-[0_0_16px_rgba(34,211,238,0.3)]">
                  S
                </span>
                <span className="font-display text-[13px] font-bold tracking-[0.04em] text-zinc-900 whitespace-nowrap dark:text-slate-50">
                  STUDY OS 2027
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void onUpdateSettings({ sidebarCollapsed: !collapsed })}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="btn-press rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-slate-100"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label="Main navigation">
            <div className="space-y-0.5">
              {visibleNav.map((item, idx) => {
                const Icon = item.icon;
                const active = route === item.id;
                const prevSection = idx > 0 ? visibleNav[idx - 1].section : null;
                const startsNewGroup = idx > 0 && prevSection !== item.section;
                return (
                  <React.Fragment key={item.id}>
                    {startsNewGroup && (
                      <div className="my-2.5 border-t border-zinc-200/65 pt-2.5 dark:border-white/[0.06]">
                        {!collapsed && (
                          <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                            {NAV_SECTION_LABELS[item.section]}
                          </p>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => handleNavigate(item.id)}
                      className={`group relative flex w-full items-center rounded-xl py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                        collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                      } ${
                        active
                          ? 'accent-soft-bg accent-text font-semibold'
                          : 'text-zinc-600 hover:bg-zinc-200/55 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.055] dark:hover:text-zinc-100'
                      }`}
                    >
                      {active && !collapsed && (
                        <span
                          aria-hidden="true"
                          className="accent-bg absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full"
                        />
                      )}
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                      {!collapsed && item.id === 'focus' && timer.status !== 'idle' && (
                        <span className="accent-text ml-auto font-mono text-[11px] font-semibold tabular-nums">
                          {formatClockSeconds(activeTimerSecs)}
                        </span>
                      )}
                      {!collapsed && item.id === 'revisions' && overdueCount > 0 && (
                        <span className="ml-auto font-mono text-[11px] font-semibold text-rose-500 tabular-nums">
                          {overdueCount}
                        </span>
                      )}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>

            {!collapsed && subjects.length > 0 && (
              <div className="mt-4 border-t border-zinc-200/70 pt-3 dark:border-white/[0.07]">
                <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                  Subjects
                </p>
                <div className="space-y-0.5">
                  {subjects.map((subj) => {
                    const color = getSubjectColor(subj);
                    const SubjIcon = getSubjectIconComponent(subj);
                    const active = route === 'subjects' && focusedSubjectId === subj.id;
                    return (
                      <button
                        key={subj.id}
                        type="button"
                        onClick={() => handleNavigate('subjects', subj.id)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'text-zinc-900 font-semibold dark:text-white'
                            : 'text-zinc-600 hover:bg-zinc-200/55 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.055] dark:hover:text-zinc-100'
                        }`}
                        style={active ? { backgroundColor: hexToRgba(color, 0.15) } : undefined}
                      >
                        <span
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                          style={{
                            backgroundColor: hexToRgba(color, 0.15),
                            color,
                          }}
                        >
                          <SubjIcon className="h-3 w-3" strokeWidth={1.75} />
                        </span>
                        <span className="truncate">{subj.shortName}</span>
                        <span
                          className="ml-auto h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </nav>

          {/* Subtle Utilities Section (preserves optional AI Assistant) */}
          <div className="border-t border-zinc-200/60 px-2.5 py-2.5 dark:border-white/[0.06]">
            <button
              type="button"
              title={collapsed ? 'AI Assistant' : undefined}
              onClick={() => handleNavigate('assistant')}
              className={`relative flex w-full items-center rounded-xl py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
              } ${
                route === 'assistant'
                  ? 'accent-soft-bg accent-text font-semibold'
                  : 'text-zinc-500 hover:bg-zinc-200/55 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.055] dark:hover:text-zinc-100'
              }`}
            >
              <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {!collapsed && <span className="truncate">AI Assistant</span>}
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-black/55 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-68 flex-col border-r border-zinc-200/80 bg-white/95 p-4 shadow-2xl backdrop-blur-2xl dark:border-slate-400/12 dark:bg-[#060a14]/96">
              <div
                aria-hidden="true"
                className="mb-3 h-px w-full bg-gradient-to-r from-sky-500/80 via-cyan-400/80 to-violet-500/50"
              />
              <div className="mb-3 flex items-center justify-between px-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-cyan-400 text-[10px] font-bold text-slate-950 shadow-xs">
                    S
                  </span>
                  <span className="font-display text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                    STUDY OS 2027
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="btn-press rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/[0.08]"
                >
                  <X className="h-5 w-5" strokeWidth={1.75} />
                </button>
              </div>
              <nav className="flex-1 space-y-0.5 overflow-y-auto">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = route === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                        active
                          ? 'accent-soft-bg accent-text font-semibold'
                          : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.75} />
                      {item.label}
                    </button>
                  );
                })}
                {subjects.length > 0 && (
                  <div className="my-2 border-t border-zinc-200/70 pt-2 dark:border-white/[0.07]">
                    <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Subjects
                    </p>
                    {subjects.map((subj) => {
                      const color = getSubjectColor(subj);
                      const SubjIcon = getSubjectIconComponent(subj);
                      return (
                        <button
                          key={subj.id}
                          type="button"
                          onClick={() => handleNavigate('subjects', subj.id)}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06]"
                        >
                          <span
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                            style={{ backgroundColor: hexToRgba(color, 0.16), color }}
                          >
                            <SubjIcon className="h-3 w-3" strokeWidth={1.75} />
                          </span>
                          <span className="truncate">{subj.shortName}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="my-2 border-t border-zinc-200/70 dark:border-white/[0.06]" />
                <button
                  type="button"
                  onClick={() => handleNavigate('assistant')}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                    route === 'assistant'
                      ? 'accent-soft-bg accent-text font-semibold'
                      : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                  AI Assistant
                </button>
              </nav>
            </aside>
          </div>
        )}

        {/* Main Content Column */}
        <div
          className={`flex min-w-0 flex-1 flex-col transition-[padding] duration-200 ${
            collapsed ? 'lg:pl-[68px]' : 'lg:pl-[256px]'
          }`}
        >
          {/* Clean Top Bar */}
          <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-zinc-200/80 bg-white/90 px-4 backdrop-blur-2xl sm:px-6 lg:px-8 dark:border-slate-400/10 dark:bg-[#060a14]/88">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="btn-press rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/60 lg:hidden dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" strokeWidth={1.75} />
              </button>
              <span className="hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-200/80 bg-zinc-50/90 text-zinc-600 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-zinc-300">
                <CurrentNavIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
              </span>
              <span className="truncate font-display text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                {currentNavLabel}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {timer.status !== 'idle' && route !== 'focus' && (
                <button
                  type="button"
                  onClick={() => handleNavigate('focus')}
                  className="btn-press accent-border accent-soft-bg accent-text inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0"
                >
                  <Timer className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {formatClockSeconds(activeTimerSecs)}
                </button>
              )}

              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-label="Open global search"
                title="Global search (⌘K / Ctrl+K)"
                className="btn-press inline-flex h-8 items-center gap-2 rounded-lg border border-zinc-200/85 bg-white/80 px-2.5 text-xs font-medium text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:text-zinc-100"
              >
                <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Search</span>
                <kbd className="hidden md:inline rounded border border-zinc-200/80 bg-zinc-100/80 px-1 py-0.5 font-mono text-[10px] leading-none text-zinc-500 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-400">
                  ⌘K
                </kbd>
              </button>

              <button
                type="button"
                onClick={openQuickAddTask}
                aria-label="Quick add task"
                title="Quick add task (Shift+N)"
                className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200/85 bg-white/80 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:text-zinc-100"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
              </button>

              {isAmbientSoundPlaying && (
                <button
                  type="button"
                  onClick={() =>
                    void handleWrappedUpdateSettings({ environmentMuted: !settings.environmentMuted })
                  }
                  aria-label={settings.environmentMuted ? 'Unmute ambient sound' : 'Mute ambient sound'}
                  title={settings.environmentMuted ? 'Unmute ambient sound' : 'Mute ambient sound'}
                  className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200/85 bg-white/80 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:text-zinc-100"
                >
                  {settings.environmentMuted ? (
                    <VolumeX className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Volume2 className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  void handleWrappedUpdateSettings({
                    theme: settings.theme === 'dark' ? 'light' : 'dark',
                  })
                }
                aria-label="Toggle light and dark theme"
                title={settings.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200/85 bg-white/80 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:text-zinc-100"
              >
                {settings.theme === 'dark' ? (
                  <Sun className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </header>

          {/* Main View Container */}
          <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div key={route} className="page-enter">
            {route === 'dashboard' && (
              <Dashboard
                settings={settings}
                subjects={subjects}
                chapters={chapters}
                sessions={sessions}
                tasks={tasks}
                revisions={revisions}
                exams={exams}
                todayTargetMinutes={todayTargetMinutes}
                onNavigate={handleNavigate}
                onUpdateSettings={handleWrappedUpdateSettings}
                audioActive={isAmbientSoundPlaying}
                onQuickAddTask={openQuickAddTask}
              />
            )}
            {route === 'profile' && (
              <AcademicProfile
                settings={settings}
                profile={profile}
                subjects={subjects}
                chapters={chapters}
                revisions={revisions}
                onOpenSubject={(sid) => handleNavigate('subjects', sid)}
                onLockWorkspace={() => setWorkspaceLocked(true)}
              />
            )}
            {route === 'focus' && (
              <PomodoroTimer
                settings={settings}
                subjects={subjects}
                chapters={chapters}
                sessions={sessions}
                breakSessions={breakSessions}
                todayTargetMinutes={todayTargetMinutes}
                onUpdateSettings={handleWrappedUpdateSettings}
                audioActive={isAmbientSoundPlaying}
              />
            )}
            {route === 'planner' && (
              <DailyPlanner
                settings={settings}
                subjects={subjects}
                chapters={chapters}
                tasks={tasks}
                sessions={sessions}
                dailyGoals={dailyGoals}
                revisions={revisions}
                onStartFocus={handleStartFocusFromTask}
              />
            )}
            {route === 'subjects' && (
              <SubjectManager
                subjects={subjects}
                chapters={chapters}
                sessions={sessions}
                initialSubjectId={focusedSubjectId}
                onClearInitialSubject={() => setFocusedSubjectId(null)}
              />
            )}
            {route === 'revisions' && (
              <RevisionCentre
                settings={settings}
                subjects={subjects}
                chapters={chapters}
                revisions={revisions}
                onUpdateSettings={handleWrappedUpdateSettings}
              />
            )}
            {route === 'exams' && (
              <ExamCountdown
                subjects={subjects}
                exams={exams}
                profile={profile}
                chapters={chapters}
                revisions={revisions}
                tasks={tasks}
              />
            )}
            {route === 'arena' && (
              <React.Suspense
                fallback={
                  <div className="surface-card p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    Loading Study Arena...
                  </div>
                }
              >
                <StudyArena
                  settings={settings}
                  subjects={subjects}
                  chapters={chapters}
                  arenaQuestions={arenaQuestions}
                  arenaAttempts={arenaAttempts}
                  arenaBookmarks={arenaBookmarks}
                  practiceSets={practiceSets}
                  mockAttempts={mockAttempts}
                  notebookNotes={notebookNotes}
                  paperRepo={paperRepo}
                  pyqCollections={pyqCollections}
                  onUpdateSettings={handleWrappedUpdateSettings}
                  onNavigateMockTests={() => handleNavigate('mock_tests')}
                />
              </React.Suspense>
            )}
            {route === 'mock_tests' && (
              <React.Suspense
                fallback={
                  <div className="surface-card p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    Loading Mock Test Centre...
                  </div>
                }
              >
                <MockTestCentre
                  settings={settings}
                  subjects={subjects}
                  chapters={chapters}
                  arenaQuestions={arenaQuestions}
                  mockAttempts={mockAttempts}
                  mockPapers={mockPapers}
                  bookmarkedIds={bookmarkedIds}
                />
              </React.Suspense>
            )}
            {route === 'notebooks' && (
              <React.Suspense
                fallback={
                  <div className="surface-card p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    Loading Digital Notes Centre...
                  </div>
                }
              >
                <DigitalNotesCentre
                  subjects={subjects}
                  chapters={chapters}
                  notebooks={notebooks}
                  notebookNotes={notebookNotes}
                />
              </React.Suspense>
            )}
            {route === 'mistakes' && (
              <MistakeTracker subjects={subjects} chapters={chapters} mistakes={mistakes} />
            )}
            {route === 'questions' && (
              <QuestionBank subjects={subjects} chapters={chapters} questions={questions} />
            )}
            {route === 'knowledge' && (
              <KnowledgeCentre
                subjects={subjects}
                chapters={chapters}
                notes={notes}
                resources={resources}
              />
            )}
            {route === 'journal' && <StudyJournal journals={journals} sessions={sessions} />}
            {route === 'resources' && (
              <ResourceLibrary subjects={subjects} chapters={chapters} resources={resources} />
            )}
            {route === 'history' && (
              <StudyHistory
                settings={settings}
                subjects={subjects}
                chapters={chapters}
                sessions={sessions}
                onOpenBackup={() => handleNavigate('settings')}
              />
            )}
            {route === 'analytics' && (
              <Analytics
                settings={settings}
                subjects={subjects}
                chapters={chapters}
                sessions={sessions}
                revisions={revisions}
                dailyGoals={dailyGoals}
                testResults={testResults}
                tasks={tasks}
              />
            )}
            {route === 'goals' && (
              <GoalsAchievements
                settings={settings}
                profile={profile}
                subjects={subjects}
                chapters={chapters}
                sessions={sessions}
                revisions={revisions}
                testResults={testResults}
                todayTargetMinutes={todayTargetMinutes}
                onUpdateSettings={handleWrappedUpdateSettings}
              />
            )}
            {route === 'settings' && (
              <Settings settings={settings} onUpdateSettings={handleWrappedUpdateSettings} />
            )}
            {route === 'assistant' && (
              <AIStudyAssistant
                settings={settings}
                subjects={subjects}
                chapters={chapters}
                sessions={sessions}
                testResults={testResults}
              />
            )}
            </div>
          </main>
        </div>
      </div>

      {/* Global Search & Command Palette */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        navItems={PRIMARY_NAV.map((n) => ({ id: n.id, label: n.label }))}
        subjects={subjects}
        chapters={chapters}
        tasks={tasks}
        revisions={revisions}
        exams={exams}
        mistakes={mistakes}
        questions={questions}
        notes={notes}
        resources={resources}
        arenaQuestions={arenaQuestions}
        arenaBookmarks={arenaBookmarks}
        mockAttempts={mockAttempts}
        notebooks={notebooks}
        notebookNotes={notebookNotes}
        paperRepo={paperRepo}
        mockPapers={mockPapers}
        theme={settings.theme}
        audioMuted={settings.environmentMuted}
        onNavigate={handleNavigate}
        onStartFocus={() => {
          if (timer.status === 'idle') start();
          handleNavigate('focus');
        }}
        onQuickAddTask={openQuickAddTask}
        onToggleTheme={() =>
          void handleWrappedUpdateSettings({
            theme: settings.theme === 'dark' ? 'light' : 'dark',
          })
        }
        onToggleMute={() =>
          void handleWrappedUpdateSettings({ environmentMuted: !settings.environmentMuted })
        }
      />

      {/* Quick-Add Task Modal */}
      {quickTaskOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setQuickTaskOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Quick add study task"
        >
          <form
            onSubmit={handleQuickTaskSubmit}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card w-full max-w-md p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
                Quick Add Task
              </h2>
              <button
                type="button"
                onClick={() => setQuickTaskOpen(false)}
                className="btn-press rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Task Title</label>
                <input
                  autoFocus
                  type="text"
                  required
                  value={qtTitle}
                  onChange={(e) => setQtTitle(e.target.value)}
                  placeholder="e.g. Solve 15 Trigonometry PYQs"
                  className="input-control mt-1 w-full px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Subject</label>
                  <select
                    value={qtSubjectId}
                    onChange={(e) => setQtSubjectId(e.target.value)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shortName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Priority</label>
                  <select
                    value={qtPriority}
                    onChange={(e) => setQtPriority(e.target.value as TaskPriority)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Date</label>
                  <input
                    type="date"
                    value={qtDate}
                    onChange={(e) => setQtDate(e.target.value)}
                    className="input-control mt-1 w-full px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Start</label>
                  <input
                    type="time"
                    value={qtStartTime}
                    onChange={(e) => setQtStartTime(e.target.value)}
                    className="input-control mt-1 w-full px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Minutes</label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    step={5}
                    value={qtMinutes}
                    onChange={(e) => setQtMinutes(e.target.value)}
                    className="input-control mt-1 w-full px-2.5 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickTaskOpen(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press accent-bg rounded-xl px-4 py-2 text-xs font-semibold text-white"
              >
                Add Task
              </button>
            </div>
          </form>
        </div>
      )}

      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50/95 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-sm dark:border-amber-500/40 dark:bg-amber-950/95 dark:text-amber-200">
          <WifiOff className="h-3.5 w-3.5" />
          Offline Mode — Local data active
        </div>
      )}

      {/* Single persistent floating instance of STUDY BUDDY 2.0 — AI Digital Pod */}
      <React.Suspense fallback={null}>
        <DigitalPod
          currentRoute={route}
          onNavigate={handleNavigate}
          reducedMotion={settings.reducedMotion}
          subjects={subjects}
        />
      </React.Suspense>
    </div>
  );
};

export default function App() {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    initializeDatabase()
      .then(() => setReady(true))
      .catch((err) => {
        setInitError(
          err instanceof Error ? err.message : 'Could not initialize local IndexedDB database.'
        );
      });
  }, []);

  const settingsRecord = useLiveQuery(() => db.settings.get('app'), [], undefined);
  const subjects = useLiveQuery(() => db.subjects.orderBy('order').toArray(), []) ?? [];
  const chapters = useLiveQuery(() => db.chapters.toArray(), []) ?? [];

  const settings: AppSettings = settingsRecord?.value
    ? mergeAppSettings(settingsRecord.value)
    : DEFAULT_APP_SETTINGS;

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    await updateAppSettings(patch);
  };

  if (initError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0d0e11] p-6 text-center text-zinc-100">
        <div className="max-w-md rounded-2xl border border-white/10 bg-[#16161a] p-6">
          <h1 className="font-display text-lg font-semibold">Local Database Error</h1>
          <p className="mt-2 text-sm text-zinc-400">{initError}</p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen bg-[#0d0e11] text-zinc-100">
        <div className="hidden lg:block w-[256px] border-r border-white/[0.08] bg-[#0e1117] p-4 space-y-4">
          <div className="skeleton-shimmer h-6 w-36 rounded-lg" />
          <div className="space-y-2 pt-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton-shimmer h-8 w-full rounded-xl" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-6 lg:p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div className="skeleton-shimmer h-7 w-44 rounded-lg" />
            <div className="skeleton-shimmer h-8 w-32 rounded-lg" />
          </div>
          <div className="skeleton-shimmer h-40 w-full rounded-2xl" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton-shimmer h-28 rounded-2xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <ToastProvider>
      <PomodoroProvider
        settings={settings}
        subjects={subjects}
        chapters={chapters}
        defaultSubjectId={subjects[0]?.id ?? 'subj_math_041'}
      >
        <WorkspaceShell settings={settings} onUpdateSettings={handleUpdateSettings} />
      </PomodoroProvider>
    </ToastProvider>
  );
}
