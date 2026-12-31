import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Clock,
  CloudLightning,
  CloudRain,
  Coffee,
  FileText,
  Gauge,
  History,
  Keyboard,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Target,
  Timer,
  Trees,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { usePomodoro } from '../context/PomodoroContext';
import { db } from '../db/database';
import {
  calculateChapterProgress,
  formatClockSeconds,
  formatDateLabel,
  formatDuration,
  formatTime,
  getLocalDateKey,
} from '../lib/dateUtils';
import { requestNotificationPermission } from '../lib/sound';
import {
  countUniqueSessions,
  dedupeSessions,
  getLogicalSessionId,
  mergeSavedAndLiveSessions,
} from '../lib/studyMetrics';
import {
  getSubjectColor,
  getSubjectIconComponent,
  hexToRgba,
  StatusLabel,
  SubjectIconTile,
} from '../lib/subjectTheme';
import {
  getWallpaperById,
  isLivingEnvironment,
  LIVING_ENVIRONMENTS,
  RAINY_FOREST_PRESETS,
  STATIC_WALLPAPERS,
  type WallpaperOption,
} from '../lib/wallpapers';
import type {
  AppSettings,
  AudioMixerSettings,
  BreakSession,
  Chapter,
  FocusMode,
  StudySession,
  Subject,
  TimerPhase,
} from '../types/study';
import { ConcentrationAnalytics } from './concentration/ConcentrationAnalytics';
import { StudioBackdrop } from './concentration/StudioBackdrop';
import {
  getStudioEnvironment,
  loadSavedStudioEnvironment,
  saveStudioEnvironment,
  STUDIO_ENVIRONMENTS,
  type StudioEnvironmentId,
} from './concentration/studioEnvironments';
import { PodFace } from './pod/PodFace';

interface PomodoroTimerProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  sessions?: StudySession[];
  breakSessions?: BreakSession[];
  todayTargetMinutes?: number;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  audioActive?: boolean;
}

type StudioTab = 'studio' | 'analytics';

const PHASE_META: Record<
  TimerPhase,
  { label: string; subtitle: string; gradientFrom: string; gradientTo: string }
> = {
  focus: {
    label: 'Focus',
    subtitle: 'Wall-clock verified active study time excludes paused duration.',
    gradientFrom: '#22D3EE',
    gradientTo: '#6366F1',
  },
  short_break: {
    label: 'Short Break',
    subtitle: 'Step back and reset. Breaks are logged separately from study hours.',
    gradientFrom: '#14B8A6',
    gradientTo: '#0EA5E9',
  },
  long_break: {
    label: 'Long Break',
    subtitle: 'Take a proper recharge before starting your next study cycle.',
    gradientFrom: '#6366F1',
    gradientTo: '#A78BFA',
  },
};

const PRECISION_TICKS = Array.from({ length: 60 }, (_, i) => i);

const FALLBACK_ENV_SWATCH: Record<string, string> = {
  rain_morning: 'linear-gradient(135deg, #3c545c, #162426)',
  rain_heavy: 'linear-gradient(135deg, #1e282d, #0c1315)',
  rain_thunderstorm: 'linear-gradient(135deg, #121722, #1b2434)',
  rain_evening: 'linear-gradient(135deg, #523b32, #1b2322)',
  rain_night: 'linear-gradient(135deg, #091122, #162a42)',
  peaceful_meadow: 'linear-gradient(135deg, #5d8fb8, #4d6b3c)',
  deep_forest: 'linear-gradient(135deg, #1b2f26, #111c16)',
  rainy_forest: 'linear-gradient(135deg, #2b3a40, #101819)',
  storm_atmosphere: 'linear-gradient(135deg, #161b26, #28344b)',
  mountain_serenity: 'linear-gradient(135deg, #3b536b, #1d3c4a)',
  night_forest: 'linear-gradient(135deg, #0b1326, #15243b)',
  minimal: 'linear-gradient(135deg, #27272a, #18181b)',
};

function offsetDateKey(baseKey: string, daysDelta: number): string {
  const [y, m, d] = baseKey.split('-').map(Number);
  const dt = new Date(y, (m ?? 1) - 1, (d ?? 1) + daysDelta);
  return getLocalDateKey(dt);
}

export const PomodoroTimer: React.FC<PomodoroTimerProps> = ({
  settings,
  subjects,
  chapters,
  sessions: propSessions,
  breakSessions: propBreakSessions,
  todayTargetMinutes,
  onUpdateSettings,
  audioActive = false,
}) => {
  const {
    timer,
    remainingMs,
    elapsedActiveMs,
    pausedDurationMs,
    todayKey,
    recoveredNotice,
    dismissRecoveredNotice,
    setMode,
    setCustomDuration,
    selectSubject,
    selectChapter,
    setPendingNote,
    flushPendingNote,
    setPhase,
    start,
    pause,
    resume,
    reset,
    finishAndSave,
    skipBreak,
    isFocusFullscreen,
    setFocusFullscreen,
    lastSavedMessage,
    clearLastSavedMessage,
    lastCompletedSummary,
    dismissCompletedSummary,
    unsavedActiveSeconds,
    liveStudySessions,
  } = usePomodoro();

  const queriedSessions = useLiveQuery(() => db.sessions.toArray(), [], []);
  const queriedBreaks = useLiveQuery(() => db.breakSessions.toArray(), [], []);
  const allSessions = propSessions ?? queriedSessions;
  const allBreaks = propBreakSessions ?? queriedBreaks;

  const dailyGoalMinutes = todayTargetMinutes ?? settings.defaultDailyTargetMinutes;

  const [studioTab, setStudioTab] = useState<StudioTab>('studio');
  const [studioEnvId, setStudioEnvId] = useState<StudioEnvironmentId>(() =>
    loadSavedStudioEnvironment()
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);
  const [mixerOpen, setMixerOpen] = useState(false);
  const [livingScenesOpen, setLivingScenesOpen] = useState(false);
  const [immersiveShowClock, setImmersiveShowClock] = useState(true);
  const [immersiveShowNotes, setImmersiveShowNotes] = useState(false);
  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [savingBusy, setSavingBusy] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const prevStatusRef = useRef(timer.status);

  const activeStudioEnv = useMemo(
    () => getStudioEnvironment(studioEnvId),
    [studioEnvId]
  );

  const handleSelectStudioEnv = useCallback((id: StudioEnvironmentId) => {
    setStudioEnvId(id);
    saveStudioEnvironment(id);
  }, []);

  useEffect(() => {
    if (!isFocusFullscreen || !immersiveShowClock) return;
    setClockNow(Date.now());
    const id = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isFocusFullscreen, immersiveShowClock]);

  useEffect(() => {
    if (prevStatusRef.current !== timer.status) {
      if (timer.status === 'running') {
        setLiveAnnouncement('Concentration session started');
      } else if (timer.status === 'paused') {
        setLiveAnnouncement('Concentration session paused');
      } else if (timer.status === 'idle' && prevStatusRef.current !== 'idle') {
        setLiveAnnouncement('Concentration Studio ready');
      }
      prevStatusRef.current = timer.status;
    }
  }, [timer.status]);

  useEffect(() => {
    if (lastCompletedSummary) {
      setLiveAnnouncement(
        `${lastCompletedSummary.subjectName} session saved: ${formatDuration(
          lastCompletedSummary.durationSeconds
        )}.`
      );
    }
  }, [lastCompletedSummary]);

  const selectedSubjectId = timer.lockedSubjectId || subjects[0]?.id || '';
  const selectedSubject = subjects.find((s) => s.id === selectedSubjectId);
  const subjectColor = getSubjectColor(selectedSubject, selectedSubjectId);

  const subjectChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === selectedSubjectId)
        .sort((a, b) => a.order - b.order),
    [chapters, selectedSubjectId]
  );
  const selectedChapter = subjectChapters.find((c) => c.id === timer.lockedChapterId);

  const isStopwatch = timer.mode === 'stopwatch';
  const isCustomMode = timer.mode === 'custom';
  const isPomodoroMode = timer.mode === 'pomodoro';
  const isStudyPhase = !isPomodoroMode || timer.phase === 'focus';
  const isLocked = timer.status !== 'idle' && isStudyPhase;
  const isIdle = timer.status === 'idle';

  // Real Concentration Statistics (matches Dashboard, History, Analytics)
  const intel = useMemo(() => {
    const clean = dedupeSessions(allSessions);
    const mergedWithLive = mergeSavedAndLiveSessions(clean, liveStudySessions);
    const weekStartKey = offsetDateKey(todayKey, -6);

    let todayFocusSeconds = 0;
    let weekFocusSeconds = 0;
    let subjectTotalSeconds = 0;

    for (const s of mergedWithLive) {
      if (s.date === todayKey) todayFocusSeconds += s.durationSeconds;
      if (s.date >= weekStartKey && s.date <= todayKey) weekFocusSeconds += s.durationSeconds;
      if (s.subjectId === selectedSubjectId) subjectTotalSeconds += s.durationSeconds;
    }

    const totalCompletedSessions = countUniqueSessions(clean, { status: 'completed' });
    const todaySavedCount = countUniqueSessions(clean, { date: todayKey });
    const todayBreaks = allBreaks.filter((b) => b.date === todayKey);
    const todayBreakSeconds = todayBreaks.reduce((acc, b) => acc + b.durationSeconds, 0);

    const grouped = new Map<string, StudySession & { totalDuration: number; totalPaused: number }>();
    for (const s of clean) {
      const key = getLogicalSessionId(s);
      const prev = grouped.get(key);
      if (!prev) {
        grouped.set(key, {
          ...s,
          totalDuration: s.durationSeconds,
          totalPaused: s.pausedDurationSeconds ?? 0,
        });
      } else {
        prev.totalDuration += s.durationSeconds;
        prev.totalPaused += s.pausedDurationSeconds ?? 0;
        if (s.endTimestamp > prev.endTimestamp) {
          prev.endTimestamp = s.endTimestamp;
          prev.date = s.date;
          prev.completionStatus = s.completionStatus;
          if (s.notes) prev.notes = s.notes;
        }
        if (s.startTimestamp < prev.startTimestamp) {
          prev.startTimestamp = s.startTimestamp;
        }
      }
    }

    const recentHistory = Array.from(grouped.values())
      .sort((a, b) => b.endTimestamp - a.endTimestamp)
      .slice(0, 6);

    const recentBreaks = [...allBreaks]
      .sort((a, b) => b.endTimestamp - a.endTimestamp)
      .slice(0, 4);

    const dailyGoalPct =
      dailyGoalMinutes > 0
        ? Math.min(100, Math.round((todayFocusSeconds / (dailyGoalMinutes * 60)) * 100))
        : 0;
    const weeklyGoalPct =
      settings.weeklyGoalMinutes > 0
        ? Math.min(
            100,
            Math.round((weekFocusSeconds / (settings.weeklyGoalMinutes * 60)) * 100)
          )
        : 0;

    return {
      todayFocusSeconds,
      weekFocusSeconds,
      subjectTotalSeconds,
      totalCompletedSessions,
      todaySavedCount,
      todayBreakSeconds,
      todayBreakCount: todayBreaks.length,
      dailyGoalPct,
      weeklyGoalPct,
      recentHistory,
      recentBreaks,
    };
  }, [
    allSessions,
    liveStudySessions,
    allBreaks,
    todayKey,
    selectedSubjectId,
    dailyGoalMinutes,
    settings.weeklyGoalMinutes,
  ]);

  const progress = isStopwatch
    ? (elapsedActiveMs % 60000) / 60000
    : timer.targetDurationMs > 0
      ? Math.min(1, Math.max(0, elapsedActiveMs / timer.targetDurationMs))
      : 0;

  const displaySeconds = isStopwatch
    ? Math.floor(elapsedActiveMs / 1000)
    : Math.ceil(remainingMs / 1000);
  const activeSecondsElapsed = Math.floor(elapsedActiveMs / 1000);
  const pausedSecondsElapsed = Math.floor(pausedDurationMs / 1000);

  const cycleTotal = Math.max(2, settings.pomodoro.sessionsBeforeLongBreak);
  const meta = isStopwatch
    ? {
        label: 'Stopwatch',
        subtitle: 'Open-ended session with live wall-clock tracking and pause exclusion.',
        gradientFrom: subjectColor || activeStudioEnv.accentHex,
        gradientTo: activeStudioEnv.accentHex,
      }
    : isCustomMode
      ? {
          label: `Custom (${timer.customDurationMinutes ?? 45}m)`,
          subtitle: 'Custom focus duration with crash-safe 5-second local checkpoints.',
          gradientFrom: subjectColor || activeStudioEnv.accentHex,
          gradientTo: activeStudioEnv.secondaryHex,
        }
      : timer.phase === 'focus'
        ? {
            ...PHASE_META.focus,
            gradientFrom: activeStudioEnv.accentHex,
            gradientTo: subjectColor || activeStudioEnv.secondaryHex,
          }
        : PHASE_META[timer.phase];

  const ringRadius = 122;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - progress);
  const gradId = isFocusFullscreen ? 'studio-ring-grad-full' : 'studio-ring-grad-main';

  const statusText =
    timer.status === 'running'
      ? isStudyPhase
        ? 'Focusing'
        : 'On Break'
      : timer.status === 'paused'
        ? isStudyPhase
          ? 'Paused'
          : 'Break Paused'
        : 'Ready';

  const allLivingOptions = useMemo<WallpaperOption[]>(() => {
    const minimalOption = STATIC_WALLPAPERS.find((w) => w.id === 'minimal');
    return [
      ...RAINY_FOREST_PRESETS,
      ...LIVING_ENVIRONMENTS,
      ...(minimalOption ? [minimalOption] : []),
    ];
  }, []);

  const activeEnvOption = useMemo(
    () => getWallpaperById(settings.wallpaperId),
    [settings.wallpaperId]
  );
  const isLivingEnv = isLivingEnvironment(settings.wallpaperId);
  const isStormEnv =
    settings.wallpaperId === 'rain_thunderstorm' ||
    settings.wallpaperId === 'storm_atmosphere';
  const isAmbientPlaying =
    audioActive &&
    settings.environmentSoundEnabled &&
    !settings.environmentMuted &&
    isLivingEnv;

  const enterImmersiveFullscreen = useCallback(
    (open: boolean) => {
      setFocusFullscreen(open);
      // Safely attempt native fullscreen API if available (gracefully ignored in restricted iframes).
      if (typeof document !== 'undefined') {
        try {
          if (open && !document.fullscreenElement && document.documentElement.requestFullscreen) {
            void document.documentElement.requestFullscreen().catch(() => {});
          } else if (!open && document.fullscreenElement && document.exitFullscreen) {
            void document.exitFullscreen().catch(() => {});
          }
        } catch {
          // safe fallback to fixed CSS immersive mode
        }
      }
    },
    [setFocusFullscreen]
  );

  const handleToggleAmbientSound = useCallback(async () => {
    if (!isLivingEnv) {
      // Quick enable Rainy Forest gentle rain sound if user clicks play while on static canvas
      await onUpdateSettings({
        wallpaperId: 'rain_night',
        environmentSoundEnabled: true,
        environmentMuted: false,
      });
      return;
    }
    if (!audioActive || !settings.environmentSoundEnabled) {
      await onUpdateSettings({ environmentSoundEnabled: true, environmentMuted: false });
    } else {
      await onUpdateSettings({ environmentMuted: !settings.environmentMuted });
    }
  }, [
    audioActive,
    isLivingEnv,
    onUpdateSettings,
    settings.environmentMuted,
    settings.environmentSoundEnabled,
  ]);

  const handleSelectLivingEnv = async (id: WallpaperOption['id']) => {
    if (!isLivingEnvironment(id) && settings.environmentSoundEnabled) {
      await onUpdateSettings({ wallpaperId: id, environmentSoundEnabled: false });
      return;
    }
    await onUpdateSettings({ wallpaperId: id });
  };

  const handleMixerChange = async (key: keyof AudioMixerSettings, val: number) => {
    await onUpdateSettings({ audioMixer: { ...settings.audioMixer, [key]: val } });
  };

  const handleToggleNotifications = async () => {
    if (settings.notificationsEnabled) {
      await onUpdateSettings({ notificationsEnabled: false });
      setNotifFeedback(null);
      return;
    }
    const perm = await requestNotificationPermission();
    if (perm === 'granted') {
      await onUpdateSettings({ notificationsEnabled: true });
      setNotifFeedback('Desktop alerts enabled.');
    } else if (perm === 'denied') {
      setNotifFeedback('Alerts are blocked in browser settings.');
    } else {
      setNotifFeedback('Desktop alerts are not supported in this browser.');
    }
  };

  const handleDurationUpdate = async (
    key: 'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes' | 'sessionsBeforeLongBreak',
    raw: string
  ) => {
    if (!isIdle) return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    const min = key === 'sessionsBeforeLongBreak' ? 2 : 1;
    const max = key === 'focusMinutes' ? 180 : key === 'sessionsBeforeLongBreak' ? 12 : 90;
    const clamped = Math.min(max, Math.max(min, Math.round(val)));
    await onUpdateSettings({
      pomodoro: { ...settings.pomodoro, [key]: clamped },
    });
  };

  const handleFinishAndSave = useCallback(async () => {
    if (savingBusy) return;
    setSavingBusy(true);
    try {
      await finishAndSave();
      setConfirmReset(false);
    } finally {
      setSavingBusy(false);
    }
  }, [finishAndSave, savingBusy]);

  const handleResetClick = useCallback(() => {
    if (unsavedActiveSeconds >= 5 && !confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    reset();
  }, [confirmReset, reset, unsavedActiveSeconds]);

  // Keyboard shortcuts (ignored inside text inputs or external modal dialogs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          if (e.key === 'Escape') target.blur();
          return;
        }
      }

      const externalModalOpen = document.querySelector(
        '[role="dialog"][aria-modal="true"]:not([data-immersive-focus="true"])'
      );
      if (externalModalOpen) return;

      if (e.key === 'Escape') {
        if (confirmReset) {
          setConfirmReset(false);
        } else if (immersiveShowNotes) {
          setImmersiveShowNotes(false);
        } else if (isFocusFullscreen) {
          enterImmersiveFullscreen(false);
        }
        return;
      }

      if (e.shiftKey || studioTab !== 'studio') return;

      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        if (timer.status === 'idle') start();
        else if (timer.status === 'running') pause();
        else if (timer.status === 'paused') resume();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        enterImmersiveFullscreen(!isFocusFullscreen);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        void handleToggleAmbientSound();
      } else if (e.key.toLowerCase() === 's') {
        if (isStudyPhase && timer.status !== 'idle' && activeSecondsElapsed >= 5) {
          e.preventDefault();
          void handleFinishAndSave();
        }
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        handleResetClick();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    activeSecondsElapsed,
    confirmReset,
    enterImmersiveFullscreen,
    handleFinishAndSave,
    handleResetClick,
    handleToggleAmbientSound,
    immersiveShowNotes,
    isFocusFullscreen,
    isStudyPhase,
    pause,
    resume,
    start,
    studioTab,
    timer.status,
  ]);

  const renderProgressRing = (size: 'main' | 'immersive') => {
    const sizeClasses =
      size === 'immersive'
        ? 'h-[276px] w-[276px] sm:h-[364px] sm:w-[364px]'
        : 'h-[246px] w-[246px] sm:h-[296px] sm:w-[296px]';
    const arcTransition = settings.reducedMotion
      ? 'none'
      : timer.status === 'running'
        ? 'stroke-dashoffset 0.28s linear'
        : 'stroke-dashoffset 0.45s cubic-bezier(0.16, 1, 0.3, 1)';
    const activeAngleRad = (progress * 360 - 90) * (Math.PI / 180);
    const dotX = 140 + Math.cos(activeAngleRad) * ringRadius;
    const dotY = 140 + Math.sin(activeAngleRad) * ringRadius;

    return (
      <div className={`relative flex items-center justify-center ${sizeClasses}`}>
        {/* Atmospheric aura behind the dial */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-4 rounded-full transition-opacity duration-500"
          style={{
            background: `radial-gradient(circle, ${hexToRgba(
              meta.gradientFrom,
              timer.status === 'running' ? 0.22 : 0.1
            )} 0%, transparent 72%)`,
          }}
        />
        <svg
          viewBox="0 0 280 280"
          className="relative h-full w-full overflow-visible"
          role="img"
          aria-label={`${meta.label} progress ${Math.round(progress * 100)}%`}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={meta.gradientFrom} />
              <stop offset="100%" stopColor={meta.gradientTo} />
            </linearGradient>
          </defs>

          {/* Outer precision hairline ring */}
          <circle
            cx="140"
            cy="140"
            r={ringRadius - 14}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="0.75"
            strokeDasharray="2 5"
          />

          {/* 60-tick dial markings */}
          <g opacity="0.28">
            {PRECISION_TICKS.map((tick) => {
              const angle = (tick * 6 - 90) * (Math.PI / 180);
              const isMajor = tick % 5 === 0;
              const rOuter = 136;
              const rInner = isMajor ? 129.5 : 132.5;
              return (
                <line
                  key={tick}
                  x1={140 + Math.cos(angle) * rInner}
                  y1={140 + Math.sin(angle) * rInner}
                  x2={140 + Math.cos(angle) * rOuter}
                  y2={140 + Math.sin(angle) * rOuter}
                  stroke="#E2E8F0"
                  strokeWidth={isMajor ? 1.5 : 0.8}
                  strokeLinecap="round"
                />
              );
            })}
          </g>

          {/* Track circle */}
          <circle
            cx="140"
            cy="140"
            r={ringRadius}
            fill="none"
            stroke="rgba(255,255,255,0.11)"
            strokeWidth="7.5"
          />

          {/* Soft glow behind active progress arc */}
          {progress > 0 && (
            <circle
              cx="140"
              cy="140"
              r={ringRadius}
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="13"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringDashOffset}
              transform="rotate(-90 140 140)"
              opacity={0.28}
              style={{
                filter: 'blur(5px)',
                transition: arcTransition,
              }}
            />
          )}

          {/* Crisp foreground gradient arc */}
          <circle
            cx="140"
            cy="140"
            r={ringRadius}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="7.5"
            strokeLinecap="round"
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringDashOffset}
            transform="rotate(-90 140 140)"
            style={{ transition: arcTransition }}
          />

          {/* Leading indicator dot */}
          {progress > 0.01 && progress < 0.995 && (
            <circle
              cx={dotX}
              cy={dotY}
              r={4.2}
              fill="#FFFFFF"
              stroke={meta.gradientFrom}
              strokeWidth={2}
            />
          )}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300/85">
            <span>{meta.label}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                timer.status === 'paused'
                  ? 'text-amber-300'
                  : timer.status === 'running'
                    ? 'text-cyan-300'
                    : 'text-zinc-300'
              }
            >
              {statusText}
            </span>
          </div>

          <span
            className={`mt-2 font-mono font-semibold tracking-tight text-white tabular-nums ${
              size === 'immersive' ? 'text-7xl sm:text-[84px]' : 'text-5xl sm:text-[62px]'
            }`}
          >
            {formatClockSeconds(displaySeconds)}
          </span>

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-300/80 tabular-nums">
            {isStopwatch ? (
              <span>
                {timer.sessionStartedAt
                  ? `Started ${formatTime(timer.sessionStartedAt, settings.clockFormat)}`
                  : 'Ready to count up'}
              </span>
            ) : (
              <>
                <span>Elapsed {formatClockSeconds(activeSecondsElapsed)}</span>
                <span aria-hidden="true">·</span>
                <span>Left {formatClockSeconds(displaySeconds)}</span>
              </>
            )}
          </div>

          {pausedSecondsElapsed > 0 && (
            <p className="mt-1 text-[10.5px] font-medium text-amber-300/90 tabular-nums">
              Paused {formatClockSeconds(pausedSecondsElapsed)} excluded
            </p>
          )}
        </div>
      </div>
    );
  };

  const renderCompletionSummaryCard = (compactCard = false) => {
    if (!lastCompletedSummary) return null;
    const summarySubj = subjects.find((s) => s.id === lastCompletedSummary.subjectId);
    const summaryColor = getSubjectColor(summarySubj, lastCompletedSummary.subjectId);
    const breakReady =
      lastCompletedSummary.mode === 'pomodoro' && lastCompletedSummary.nextPhase !== 'focus';
    const nextBreakLabel =
      lastCompletedSummary.nextPhase === 'long_break' ? 'Start Long Break' : 'Start Short Break';

    return (
      <div
        className={`completion-card-enter overflow-hidden rounded-3xl border border-white/12 bg-[#090f1d]/94 text-zinc-100 shadow-2xl backdrop-blur-2xl ${
          compactCard ? 'mb-5 w-full max-w-xl' : ''
        }`}
      >
        <div
          className="h-1 w-full"
          style={{ background: `linear-gradient(90deg, ${summaryColor}, #22D3EE)` }}
        />
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3.5">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border"
                style={{
                  backgroundColor: hexToRgba(summaryColor, 0.16),
                  borderColor: hexToRgba(summaryColor, 0.4),
                  color: summaryColor,
                }}
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.75" opacity="0.35" />
                  <path
                    d="M8.2 12.4l2.5 2.5 5.3-5.6"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="completion-check-path"
                  />
                </svg>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-cyan-300">
                  {lastCompletedSummary.completionStatus === 'completed'
                    ? 'Session Completed'
                    : 'Session Saved'}
                  {' · '}
                  <span style={{ color: summaryColor }}>
                    {summarySubj?.shortName ?? lastCompletedSummary.subjectName}
                  </span>
                </p>
                <h3 className="mt-0.5 font-display text-lg font-semibold text-white">
                  {formatClockSeconds(lastCompletedSummary.durationSeconds)} focused study recorded
                </h3>
                <p className="mt-1 text-xs text-zinc-400">
                  {lastCompletedSummary.chapterName || 'General / Mixed practice'}
                  {lastCompletedSummary.pausedSeconds >= 5
                    ? ` · ${formatDuration(lastCompletedSummary.pausedSeconds)} paused excluded`
                    : ''}
                </p>
                {lastCompletedSummary.notes && (
                  <p className="mt-1.5 line-clamp-2 text-xs text-zinc-300">
                    Task / Note: {lastCompletedSummary.notes}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {breakReady && timer.status === 'idle' && (
                <button
                  type="button"
                  onClick={() => {
                    dismissCompletedSummary();
                    start();
                  }}
                  className="btn-press inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
                >
                  <Coffee className="h-3.5 w-3.5" strokeWidth={2} />
                  {nextBreakLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  dismissCompletedSummary();
                  if (isPomodoroMode && timer.phase !== 'focus') setPhase('focus');
                  start();
                }}
                className="btn-press inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.08] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/[0.14]"
              >
                <Play className="h-3.5 w-3.5" strokeWidth={2} />
                Start Another
              </button>
              <button
                type="button"
                onClick={dismissCompletedSummary}
                className="btn-press inline-flex min-h-[38px] items-center rounded-xl border border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.06]"
              >
                Done
              </button>
            </div>
          </div>

          {/* Updated Real Daily Goal Progress */}
          <div className="mt-4 border-t border-white/[0.08] pt-3.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Daily Focus Progress</span>
              <span className="font-mono text-zinc-200 tabular-nums">
                {formatDuration(intel.todayFocusSeconds)} / {formatDuration(dailyGoalMinutes * 60)} (
                {intel.dailyGoalPct}%)
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="progress-smooth h-full rounded-full bg-gradient-to-r from-cyan-400 to-indigo-400"
                style={{ width: `${Math.max(2, intel.dailyGoalPct)}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Immersive Full-Screen Concentration Screen
  if (isFocusFullscreen) {
    return (
      <div
        data-immersive-focus="true"
        className="focus-scene-enter fixed inset-0 z-50 flex flex-col items-center justify-between overflow-hidden px-4 py-5 text-white sm:px-8 sm:py-7"
        role="dialog"
        aria-modal="true"
        aria-label="Immersive Concentration Studio"
      >
        <StudioBackdrop
          environmentId={studioEnvId}
          reducedMotion={settings.reducedMotion}
          lowPower={settings.environmentLowPower}
          intensity="immersive"
        />

        <div className="sr-only" aria-live="polite">
          {liveAnnouncement}
        </div>

        {/* Minimal Top Controls */}
        <div className="relative z-10 flex w-full max-w-6xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <SubjectIconTile subject={selectedSubject} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {selectedSubject?.shortName ?? 'General Study'}
              </p>
              <p className="truncate text-xs text-zinc-300/80">
                {timer.pendingNote.trim() ||
                  selectedChapter?.name ||
                  'Distraction-free concentration session'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {immersiveShowClock && (
              <span className="hidden font-mono text-xs text-zinc-200 tabular-nums sm:inline-flex">
                {formatTime(clockNow, settings.clockFormat)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setImmersiveShowClock((v) => !v)}
              aria-label={immersiveShowClock ? 'Hide clock' : 'Show clock'}
              title="Toggle clock"
              className="focus-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-white/[0.06] text-zinc-200 backdrop-blur-xl hover:bg-white/[0.12]"
            >
              <Clock className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setImmersiveShowNotes((v) => !v)}
              aria-label="Toggle session notes"
              title="Session notes"
              className={`focus-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-xl border backdrop-blur-xl ${
                immersiveShowNotes
                  ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/12 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
              }`}
            >
              <FileText className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => void handleToggleAmbientSound()}
              aria-label={isAmbientPlaying ? 'Mute ambient sound' : 'Play ambient sound'}
              title="Toggle ambient sound"
              className="focus-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-white/[0.06] text-zinc-200 backdrop-blur-xl hover:bg-white/[0.12]"
            >
              {isAmbientPlaying ? (
                <Volume2 className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <VolumeX className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
            <button
              type="button"
              onClick={() => enterImmersiveFullscreen(false)}
              className="focus-icon-btn inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/16 bg-white/[0.1] px-3.5 text-xs font-semibold text-white backdrop-blur-xl hover:bg-white/[0.18]"
            >
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.8} />
              Exit
            </button>
          </div>
        </div>

        {/* Centerpiece Timer */}
        <div className="relative z-10 flex w-full flex-col items-center overflow-y-auto py-3">
          {renderCompletionSummaryCard(true)}
          <div className="flex flex-col items-center">
            {renderProgressRing('immersive')}

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {timer.status === 'idle' && (
                <button
                  type="button"
                  onClick={start}
                  className="focus-icon-btn inline-flex min-h-[46px] items-center gap-2 rounded-2xl bg-cyan-400 px-8 py-3 text-sm font-semibold text-slate-950 shadow-[0_12px_32px_-8px_rgba(34,211,238,0.5)] hover:bg-cyan-300"
                >
                  <Play className="h-4 w-4" strokeWidth={2.2} />
                  Start {meta.label}
                </button>
              )}
              {timer.status === 'running' && (
                <button
                  type="button"
                  onClick={pause}
                  className="focus-icon-btn inline-flex min-h-[46px] items-center gap-2 rounded-2xl border border-white/20 bg-white/[0.12] px-8 py-3 text-sm font-semibold text-white backdrop-blur-xl hover:bg-white/[0.2]"
                >
                  <Pause className="h-4 w-4" strokeWidth={2.2} />
                  Pause
                </button>
              )}
              {timer.status === 'paused' && (
                <button
                  type="button"
                  onClick={resume}
                  className="focus-icon-btn inline-flex min-h-[46px] items-center gap-2 rounded-2xl bg-cyan-400 px-8 py-3 text-sm font-semibold text-slate-950 shadow-[0_12px_32px_-8px_rgba(34,211,238,0.5)] hover:bg-cyan-300"
                >
                  <Play className="h-4 w-4" strokeWidth={2.2} />
                  Resume
                </button>
              )}
              {isStudyPhase && timer.status !== 'idle' && activeSecondsElapsed >= 5 && (
                <button
                  type="button"
                  disabled={savingBusy}
                  onClick={() => void handleFinishAndSave()}
                  className="focus-icon-btn inline-flex min-h-[46px] items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/18 px-5 py-3 text-sm font-semibold text-emerald-200 backdrop-blur-xl hover:bg-emerald-500/26 disabled:opacity-50"
                >
                  <Check className="h-4 w-4" strokeWidth={2.2} />
                  End &amp; Save
                </button>
              )}
              <button
                type="button"
                onClick={handleResetClick}
                className={`focus-icon-btn inline-flex min-h-[46px] items-center gap-1.5 rounded-2xl border px-4 py-3 text-sm font-medium backdrop-blur-xl ${
                  confirmReset
                    ? 'border-rose-400/60 bg-rose-500/22 text-rose-100'
                    : 'border-white/14 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                }`}
              >
                <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                {confirmReset ? 'Discard?' : 'Reset'}
              </button>
            </div>
          </div>

          {immersiveShowNotes && (
            <div className="focus-scene-enter mt-5 w-full max-w-md rounded-2xl border border-white/14 bg-[#070b14]/82 p-4 shadow-2xl backdrop-blur-2xl">
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="immersive-notes" className="text-xs font-semibold text-zinc-100">
                  Task / Session Notes
                </label>
                <button
                  type="button"
                  onClick={() => setImmersiveShowNotes(false)}
                  className="text-zinc-400 hover:text-white"
                  aria-label="Close session notes"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
              <textarea
                id="immersive-notes"
                rows={3}
                value={timer.pendingNote}
                onChange={(e) => setPendingNote(e.target.value)}
                onBlur={flushPendingNote}
                placeholder="Write your task target, ideas, or doubts..."
                className="w-full resize-none rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 text-xs text-white placeholder:text-zinc-400 focus:border-cyan-400/60 focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Quiet Environment Switcher & Cycle Footer */}
        <div className="relative z-10 flex w-full max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {STUDIO_ENVIRONMENTS.map((env) => {
              const active = studioEnvId === env.id;
              return (
                <button
                  key={env.id}
                  type="button"
                  onClick={() => handleSelectStudioEnv(env.id)}
                  aria-pressed={active}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white/18 text-white'
                      : 'text-zinc-300/75 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {env.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 text-xs text-zinc-300/85">
            {!isStopwatch ? (
              <>
                <span className="tabular-nums">
                  Cycle {(timer.completedFocusInCycle % cycleTotal) + 1} of {cycleTotal}
                </span>
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  {Array.from({ length: cycleTotal }, (_, i) => (
                    <span
                      key={i}
                      className="h-1.5 w-6 rounded-full"
                      style={{
                        backgroundColor:
                          i < timer.completedFocusInCycle
                            ? activeStudioEnv.accentHex
                            : 'rgba(255,255,255,0.18)',
                      }}
                    />
                  ))}
                </div>
              </>
            ) : (
              <span className="font-mono tabular-nums">
                Active {formatDuration(activeSecondsElapsed)} · Esc to exit
              </span>
            )}

            <div
              className="hidden items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-2 py-1 backdrop-blur-xl sm:flex"
              aria-label={`Study Buddy status: ${
                lastCompletedSummary
                  ? 'Happy'
                  : timer.status === 'running' && isStudyPhase
                    ? 'Focusing with you'
                    : 'Standing by'
              }`}
              title="Study Buddy"
            >
              <div className="flex h-9 w-9 items-center justify-center">
                <PodFace
                  state={
                    lastCompletedSummary
                      ? 'happy'
                      : timer.status === 'running' && isStudyPhase
                        ? 'listening'
                        : 'idle'
                  }
                  size="compact"
                  reducedMotion={settings.reducedMotion}
                  focusActive={timer.status === 'running' && isStudyPhase}
                  focusProgress={progress}
                  focusAccentColor={activeStudioEnv.accentHex}
                />
              </div>
              <span className="pr-1 text-[11px] font-medium text-zinc-300/85">
                {lastCompletedSummary
                  ? 'Session saved'
                  : timer.status === 'running' && isStudyPhase
                    ? 'Focusing'
                    : timer.status === 'paused'
                      ? 'Paused'
                      : 'Ready'}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="sr-only" aria-live="polite">
        {liveAnnouncement}
      </div>

      {/* Studio Header Bar */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Concentration Studio
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {statusText}
            <span aria-hidden="true"> · </span>
            {activeStudioEnv.label}
            <span aria-hidden="true"> · </span>
            {selectedSubject?.shortName ?? 'General Study'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-zinc-200/80 bg-zinc-100/85 p-1 dark:border-white/[0.08] dark:bg-white/[0.04]">
            <button
              type="button"
              onClick={() => setStudioTab('studio')}
              aria-pressed={studioTab === 'studio'}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                studioTab === 'studio'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-white/[0.12] dark:text-white'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <Timer className="h-3.5 w-3.5" strokeWidth={1.85} />
              Studio
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('analytics')}
              aria-pressed={studioTab === 'analytics'}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                studioTab === 'analytics'
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-white/[0.12] dark:text-white'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.85} />
              Analytics
            </button>
          </div>

          <button
            type="button"
            onClick={() => enterImmersiveFullscreen(true)}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 whitespace-nowrap dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
          >
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.9} />
            Immersive Mode
          </button>
        </div>
      </header>

      {/* Recovery / Save / Completion Banners */}
      {recoveredNotice && (
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-amber-300/70 bg-amber-50/92 px-4 py-3 text-xs font-medium text-amber-900 backdrop-blur-md dark:border-amber-500/35 dark:bg-amber-950/50 dark:text-amber-200">
          <span>{recoveredNotice}</span>
          <button
            type="button"
            onClick={dismissRecoveredNotice}
            aria-label="Dismiss recovery notice"
            className="rounded-lg p-1 hover:bg-amber-200/50 dark:hover:bg-amber-800/40"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {renderCompletionSummaryCard(false)}

      {lastSavedMessage && !lastCompletedSummary && (
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-emerald-300/70 bg-emerald-50/92 px-4 py-3 text-xs font-medium text-emerald-900 backdrop-blur-md dark:border-emerald-500/35 dark:bg-emerald-950/50 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{lastSavedMessage}</span>
          </div>
          <button
            type="button"
            onClick={clearLastSavedMessage}
            aria-label="Dismiss saved notice"
            className="rounded-lg p-1 hover:bg-emerald-200/50 dark:hover:bg-emerald-800/40"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {studioTab === 'analytics' ? (
        <ConcentrationAnalytics
          settings={settings}
          subjects={subjects}
          sessions={allSessions}
          liveStudySessions={liveStudySessions}
          breakSessions={allBreaks}
          todayKey={todayKey}
          todayTargetMinutes={dailyGoalMinutes}
          onStartSessionClick={() => setStudioTab('studio')}
        />
      ) : (
        <div className="studio-stage-enter space-y-6">
          {/* Real Concentration Dashboard KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="surface-card p-4">
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Today&apos;s Focus
              </p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
                {formatDuration(intel.todayFocusSeconds)}
              </p>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="progress-smooth h-full rounded-full bg-cyan-400"
                  style={{ width: `${Math.max(intel.todayFocusSeconds > 0 ? 4 : 0, intel.dailyGoalPct)}%` }}
                />
              </div>
              <p className="mt-1 text-[10.5px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {intel.dailyGoalPct}% of {formatDuration(dailyGoalMinutes * 60)}
              </p>
            </div>

            <div className="surface-card p-4">
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Weekly Progress
              </p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
                {formatDuration(intel.weekFocusSeconds)}
              </p>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="progress-smooth h-full rounded-full bg-indigo-400"
                  style={{ width: `${Math.max(intel.weekFocusSeconds > 0 ? 4 : 0, intel.weeklyGoalPct)}%` }}
                />
              </div>
              <p className="mt-1 text-[10.5px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {intel.weeklyGoalPct}% of {formatDuration(settings.weeklyGoalMinutes * 60)}
              </p>
            </div>

            <div className="surface-card p-4">
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Completed Sessions
              </p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
                {intel.totalCompletedSessions}
              </p>
              <p className="mt-1 text-[10.5px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {intel.todaySavedCount} saved today
              </p>
            </div>

            <div className="surface-card p-4">
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Current Subject
              </p>
              <p
                className="mt-1.5 font-mono text-xl font-semibold tabular-nums"
                style={{ color: subjectColor }}
              >
                {formatDuration(intel.subjectTotalSeconds)}
              </p>
              <p className="mt-1 truncate text-[10.5px] text-zinc-500 dark:text-zinc-400">
                {selectedSubject?.shortName ?? 'General Study'}
              </p>
            </div>

            <div className="surface-card col-span-2 p-4 lg:col-span-1">
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Breaks Today
              </p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-teal-600 tabular-nums dark:text-teal-400">
                {formatDuration(intel.todayBreakSeconds)}
              </p>
              <p className="mt-1 text-[10.5px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {intel.todayBreakCount} logged separately
              </p>
            </div>
          </div>

          {/* Main Split: Atmospheric Concentration Stage + Streamlined Configuration */}
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
            {/* LEFT: Immersive Atmospheric Timer Stage */}
            <section className="relative overflow-hidden rounded-[28px] border border-white/12 text-white shadow-2xl shadow-black/35 xl:col-span-7">
              <StudioBackdrop
                environmentId={studioEnvId}
                reducedMotion={settings.reducedMotion}
                lowPower={settings.environmentLowPower}
                intensity="subtle"
              />

              <div className="relative z-10 p-6 sm:p-8">
                {/* Mode & Phase Selectors */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.06] p-1 backdrop-blur-md">
                    {(['pomodoro', 'custom', 'stopwatch'] as FocusMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={!isIdle}
                        onClick={() => setMode(m)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors whitespace-nowrap disabled:opacity-45 ${
                          timer.mode === m
                            ? 'bg-white/18 text-white'
                            : 'text-zinc-300/80 hover:text-white'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  {isPomodoroMode && (
                    <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.06] p-1 backdrop-blur-md">
                      {(['focus', 'short_break', 'long_break'] as TimerPhase[]).map((phaseKey) => (
                        <button
                          key={phaseKey}
                          type="button"
                          disabled={!isIdle}
                          onClick={() => setPhase(phaseKey)}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
                            timer.phase === phaseKey
                              ? 'bg-white/18 text-white'
                              : 'text-zinc-300/80 hover:text-white'
                          }`}
                        >
                          {PHASE_META[phaseKey].label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Active Subject & Task Identity */}
                <div className="mt-6 flex items-center justify-center gap-3">
                  <SubjectIconTile subject={selectedSubject} size="md" />
                  <div className="min-w-0 text-left">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-display text-sm font-semibold text-white">
                        {selectedSubject?.name ?? 'General Study'}
                      </p>
                      {isLocked && (
                        <Lock
                          className="h-3.5 w-3.5 shrink-0 text-zinc-300/70"
                          strokeWidth={1.75}
                          aria-label="Subject locked during active session"
                        />
                      )}
                    </div>
                    <p className="truncate text-xs text-zinc-300/80">
                      {timer.pendingNote.trim() ||
                        (selectedChapter
                          ? `${selectedChapter.order}. ${selectedChapter.name}`
                          : 'General / Mixed practice')}
                    </p>
                  </div>
                </div>

                {/* Central Precision Progress Ring */}
                <div className="my-7 flex flex-col items-center">
                  {renderProgressRing('main')}
                  <p className="mt-4 max-w-md text-center text-xs text-zinc-300/80">
                    {meta.subtitle}
                  </p>
                </div>

                {/* Tactile Controls */}
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {timer.status === 'idle' && (
                    <button
                      type="button"
                      onClick={start}
                      className="focus-icon-btn inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-cyan-400 px-7 py-2.5 text-sm font-semibold text-slate-950 shadow-[0_12px_28px_-8px_rgba(34,211,238,0.45)] hover:bg-cyan-300 whitespace-nowrap"
                    >
                      <Play className="h-4 w-4" strokeWidth={2.2} />
                      Start {meta.label}
                    </button>
                  )}
                  {timer.status === 'running' && (
                    <button
                      type="button"
                      onClick={pause}
                      className="focus-icon-btn inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/20 bg-white/[0.14] px-7 py-2.5 text-sm font-semibold text-white backdrop-blur-md hover:bg-white/[0.22] whitespace-nowrap"
                    >
                      <Pause className="h-4 w-4" strokeWidth={2.2} />
                      Pause
                    </button>
                  )}
                  {timer.status === 'paused' && (
                    <button
                      type="button"
                      onClick={resume}
                      className="focus-icon-btn inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-cyan-400 px-7 py-2.5 text-sm font-semibold text-slate-950 shadow-[0_12px_28px_-8px_rgba(34,211,238,0.45)] hover:bg-cyan-300 whitespace-nowrap"
                    >
                      <Play className="h-4 w-4" strokeWidth={2.2} />
                      Resume
                    </button>
                  )}

                  {isStudyPhase && timer.status !== 'idle' && activeSecondsElapsed >= 5 && (
                    <button
                      type="button"
                      disabled={savingBusy}
                      onClick={() => void handleFinishAndSave()}
                      className="focus-icon-btn inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/18 px-5 py-2.5 text-sm font-semibold text-emerald-200 hover:bg-emerald-500/26 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Check className="h-4 w-4" strokeWidth={2.2} />
                      {savingBusy ? 'Saving...' : 'Finish & Save'}
                    </button>
                  )}

                  {isPomodoroMode && timer.phase !== 'focus' && (
                    <button
                      type="button"
                      onClick={skipBreak}
                      className="focus-icon-btn inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/14 bg-white/[0.06] px-4 py-2.5 text-sm font-medium text-zinc-200 hover:bg-white/[0.12] whitespace-nowrap"
                    >
                      <SkipForward className="h-4 w-4" strokeWidth={1.75} />
                      Skip Break
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleResetClick}
                    className={`focus-icon-btn inline-flex min-h-[44px] items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-medium whitespace-nowrap ${
                      confirmReset
                        ? 'border-rose-400/60 bg-rose-500/22 text-rose-100'
                        : 'border-white/14 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                    }`}
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                    {confirmReset ? 'Discard?' : 'Reset'}
                  </button>
                </div>

                {confirmReset && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-3 rounded-xl border border-rose-400/40 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-100 backdrop-blur-md">
                    <span>
                      You have <strong className="font-mono">{formatClockSeconds(activeSecondsElapsed)}</strong>{' '}
                      of active study time.
                    </span>
                    <button
                      type="button"
                      disabled={savingBusy}
                      onClick={() => void handleFinishAndSave()}
                      className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-400 disabled:opacity-50"
                    >
                      Save &amp; Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="font-semibold underline underline-offset-2"
                    >
                      Keep
                    </button>
                  </div>
                )}

                {/* Cycle & Shortcut Footer */}
                <div className="mt-7 space-y-2.5 border-t border-white/[0.1] pt-4 text-xs text-zinc-300/80">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {!isStopwatch ? (
                      <>
                        <span>Long break after {cycleTotal} completed sessions</span>
                        <div className="flex items-center gap-1.5">
                          {Array.from({ length: cycleTotal }, (_, i) => (
                            <span
                              key={i}
                              className="h-1.5 w-7 rounded-full transition-colors"
                              style={{
                                backgroundColor:
                                  i < timer.completedFocusInCycle
                                    ? activeStudioEnv.accentHex
                                    : 'rgba(255,255,255,0.16)',
                              }}
                            />
                          ))}
                        </div>
                      </>
                    ) : (
                      <>
                        <span>Live wall-clock active tracking</span>
                        <span className="font-mono tabular-nums">
                          {timer.sessionStartedAt
                            ? `Started ${formatTime(timer.sessionStartedAt, settings.clockFormat)}`
                            : 'Not started'}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="hidden flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-zinc-400 sm:flex">
                    <span className="inline-flex items-center gap-1">
                      <Keyboard className="h-3 w-3" strokeWidth={1.75} />
                      Shortcuts:
                    </span>
                    <span>
                      <kbd className="rounded border border-white/15 px-1 py-0.5 font-mono text-[10px] text-zinc-200">
                        Space
                      </kbd>{' '}
                      Start/Pause
                    </span>
                    <span>
                      <kbd className="rounded border border-white/15 px-1 py-0.5 font-mono text-[10px] text-zinc-200">
                        F
                      </kbd>{' '}
                      Fullscreen
                    </span>
                    <span>
                      <kbd className="rounded border border-white/15 px-1 py-0.5 font-mono text-[10px] text-zinc-200">
                        M
                      </kbd>{' '}
                      Audio
                    </span>
                    <span>
                      <kbd className="rounded border border-white/15 px-1 py-0.5 font-mono text-[10px] text-zinc-200">
                        S
                      </kbd>{' '}
                      Save
                    </span>
                    <span>
                      <kbd className="rounded border border-white/15 px-1 py-0.5 font-mono text-[10px] text-zinc-200">
                        R
                      </kbd>{' '}
                      Reset
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* RIGHT: Streamlined Session Configuration Panel */}
            <aside className="surface-card overflow-hidden !rounded-[28px] xl:col-span-5">
              <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.07]">
                <div className="flex items-center justify-between px-5 py-4">
                  <div>
                    <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                      Session Configuration
                    </h2>
                    <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                      {isLocked
                        ? 'Subject and chapter stay locked while studying.'
                        : 'Optional setup — start right away with defaults.'}
                    </p>
                  </div>
                  {isLocked && (
                    <Lock className="h-4 w-4 text-amber-500" strokeWidth={1.75} />
                  )}
                </div>

                {/* Subject */}
                <div className="space-y-2 px-5 py-4">
                  <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    Subject
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {subjects.map((subj) => {
                      const color = getSubjectColor(subj);
                      const Icon = getSubjectIconComponent(subj);
                      const active = subj.id === selectedSubjectId;
                      return (
                        <button
                          key={subj.id}
                          type="button"
                          disabled={isLocked}
                          onClick={() => selectSubject(subj.id)}
                          aria-pressed={active}
                          className={`focus-icon-btn flex min-h-[42px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium disabled:cursor-not-allowed disabled:opacity-55 ${
                            active
                              ? 'text-zinc-900 dark:text-white'
                              : 'border-zinc-200/80 bg-zinc-50/60 text-zinc-700 hover:bg-zinc-100/80 dark:border-white/[0.08] dark:bg-white/[0.025] dark:text-zinc-300 dark:hover:bg-white/[0.06]'
                          }`}
                          style={
                            active
                              ? {
                                  borderColor: hexToRgba(color, 0.58),
                                  backgroundColor: hexToRgba(color, 0.14),
                                }
                              : undefined
                          }
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
                              style={{ backgroundColor: hexToRgba(color, 0.18), color }}
                            >
                              <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </span>
                            <span className="truncate">{subj.shortName}</span>
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0" style={{ color }} strokeWidth={2.25} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Task & Chapter */}
                <div className="space-y-2.5 px-5 py-4">
                  <div>
                    <label
                      htmlFor="focus-task-name"
                      className="flex items-center justify-between text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      <span>Task or Focus Note</span>
                      <span className="font-normal text-zinc-400">Optional</span>
                    </label>
                    <input
                      id="focus-task-name"
                      type="text"
                      value={timer.pendingNote}
                      onChange={(e) => setPendingNote(e.target.value)}
                      onBlur={flushPendingNote}
                      placeholder="e.g. Complete 15 Trigonometry PYQs"
                      className="input-control mt-1.5 w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="focus-chapter"
                      className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      Chapter
                    </label>
                    <select
                      id="focus-chapter"
                      value={timer.lockedChapterId ?? ''}
                      disabled={isLocked}
                      onChange={(e) => selectChapter(e.target.value || null)}
                      className="input-control mt-1.5 w-full px-3 py-2 text-xs disabled:opacity-55"
                    >
                      <option value="">General / Mixed practice</option>
                      {subjectChapters.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.order}. {ch.name} ({calculateChapterProgress(ch)}%)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Session Duration & Breaks */}
                {!isStopwatch && (
                  <div className="space-y-2.5 px-5 py-4">
                    <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Duration &amp; Breaks
                    </p>
                    {isCustomMode ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {[15, 25, 45, 60, 90, 120].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              disabled={!isIdle}
                              onClick={() => setCustomDuration(mins)}
                              className={`rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold transition-colors disabled:opacity-50 ${
                                (timer.customDurationMinutes ?? 45) === mins
                                  ? 'border-cyan-400/60 bg-cyan-500/14 text-cyan-700 dark:text-cyan-300'
                                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300'
                              }`}
                            >
                              {mins}m
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2.5">
                          <label htmlFor="custom-focus-mins" className="text-xs text-zinc-500 dark:text-zinc-400">
                            Exact minutes (1–360)
                          </label>
                          <input
                            id="custom-focus-mins"
                            type="number"
                            min={1}
                            max={360}
                            disabled={!isIdle}
                            value={timer.customDurationMinutes ?? 45}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v) && v >= 1) setCustomDuration(v);
                            }}
                            className="input-control w-20 px-2.5 py-1.5 font-mono text-xs tabular-nums disabled:opacity-50"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          { key: 'focusMinutes' as const, label: 'Focus (m)', val: settings.pomodoro.focusMinutes, min: 1, max: 180 },
                          { key: 'shortBreakMinutes' as const, label: 'Short (m)', val: settings.pomodoro.shortBreakMinutes, min: 1, max: 90 },
                          { key: 'longBreakMinutes' as const, label: 'Long (m)', val: settings.pomodoro.longBreakMinutes, min: 1, max: 90 },
                          { key: 'sessionsBeforeLongBreak' as const, label: 'Cycle', val: settings.pomodoro.sessionsBeforeLongBreak, min: 2, max: 12 },
                        ].map((item) => (
                          <div key={item.key}>
                            <label className="block text-[10.5px] text-zinc-500 dark:text-zinc-400">
                              {item.label}
                            </label>
                            <input
                              type="number"
                              min={item.min}
                              max={item.max}
                              disabled={!isIdle}
                              value={item.val}
                              onChange={(e) => void handleDurationUpdate(item.key, e.target.value)}
                              className="input-control mt-1 w-full px-2 py-1.5 font-mono text-xs tabular-nums disabled:opacity-50"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 6 Concentration Studio Environments */}
                <div className="space-y-2.5 px-5 py-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Studio Environment
                    </p>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {activeStudioEnv.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {STUDIO_ENVIRONMENTS.map((env) => {
                      const active = studioEnvId === env.id;
                      return (
                        <button
                          key={env.id}
                          type="button"
                          onClick={() => handleSelectStudioEnv(env.id)}
                          aria-pressed={active}
                          title={env.subtitle}
                          className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
                            active
                              ? 'border-cyan-400 ring-2 ring-cyan-400/40'
                              : 'border-zinc-200/80 hover:border-zinc-400/70 dark:border-white/10 dark:hover:border-white/25'
                          }`}
                        >
                          <div
                            className="relative aspect-[16/10] w-full"
                            style={{ background: env.previewGradient }}
                          >
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                            {active && (
                              <span className="absolute top-1.5 right-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-cyan-400 text-slate-950">
                                <Check className="h-2.5 w-2.5" strokeWidth={3} />
                              </span>
                            )}
                            <span className="absolute inset-x-2 bottom-1.5 truncate text-[10.5px] font-semibold text-white">
                              {env.label}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {activeStudioEnv.subtitle}
                  </p>
                </div>

                {/* Background Sound & Ambient Preferences */}
                <div className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      <Wind className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Ambient Sound
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleAmbientSound()}
                        className={`focus-icon-btn inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                          isAmbientPlaying
                            ? 'border-cyan-400/50 bg-cyan-500/14 text-cyan-600 dark:text-cyan-300'
                            : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        {isAmbientPlaying ? (
                          <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                        {isAmbientPlaying ? 'Mute' : 'Play'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMixerOpen((v) => !v)}
                        className="focus-icon-btn inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
                      >
                        <SlidersHorizontal className="h-3 w-3" strokeWidth={1.75} />
                        {mixerOpen ? 'Hide' : 'Mixer'}
                      </button>
                    </div>
                  </div>

                  {isLivingEnv && (
                    <div className="flex items-center gap-2.5">
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {activeEnvOption.label}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        aria-label="Ambient master volume"
                        value={settings.environmentMuted ? 0 : settings.environmentSoundVolume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          void onUpdateSettings({
                            environmentSoundVolume: v,
                            environmentMuted: v === 0,
                          });
                        }}
                        className="flex-1 cursor-pointer accent-cyan-400"
                      />
                      <span className="w-8 text-right font-mono text-[11px] tabular-nums text-zinc-600 dark:text-zinc-300">
                        {Math.round(
                          (settings.environmentMuted ? 0 : settings.environmentSoundVolume) * 100
                        )}
                        %
                      </span>
                    </div>
                  )}

                  {mixerOpen && (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            ['rain', 'Rain', CloudRain],
                            ['wind', 'Wind', Wind],
                            ['thunder', 'Thunder', CloudLightning],
                            ['forest', 'Forest', Trees],
                          ] as Array<
                            [
                              keyof AudioMixerSettings,
                              string,
                              React.ComponentType<{ className?: string; strokeWidth?: number }>,
                            ]
                          >
                        ).map(([key, label, ChannelIcon]) => (
                          <div
                            key={key}
                            className={`rounded-xl border border-zinc-200/70 bg-zinc-50/55 px-2.5 py-2 dark:border-white/[0.07] dark:bg-white/[0.025] ${
                              key === 'thunder' && !isStormEnv ? 'opacity-65' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-200">
                                <ChannelIcon className="h-3 w-3 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
                                {label}
                              </span>
                              <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                                {Math.round(settings.audioMixer[key] * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              aria-label={`${label} volume`}
                              value={settings.audioMixer[key]}
                              onChange={(e) => void handleMixerChange(key, Number(e.target.value))}
                              className="mt-1.5 w-full cursor-pointer accent-cyan-400"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Toggle living app-wide background gallery */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setLivingScenesOpen((v) => !v)}
                          className="text-[11px] font-medium text-cyan-600 hover:underline dark:text-cyan-300"
                        >
                          {livingScenesOpen
                            ? 'Hide Rainy Forest & Nature backdrops'
                            : 'Choose Rainy Forest & Nature sound backdrop'}
                        </button>
                        {livingScenesOpen && (
                          <div className="mt-2 grid grid-cols-3 gap-1.5">
                            {allLivingOptions.map((env) => {
                              const active = settings.wallpaperId === env.id;
                              const showThumb = Boolean(env.imageUrl && !failedThumbIds[env.id]);
                              return (
                                <button
                                  key={env.id}
                                  type="button"
                                  onClick={() => void handleSelectLivingEnv(env.id)}
                                  className={`relative overflow-hidden rounded-lg border text-left ${
                                    active
                                      ? 'border-cyan-400 ring-1 ring-cyan-400'
                                      : 'border-zinc-200/70 dark:border-white/10'
                                  }`}
                                >
                                  <div
                                    className="relative aspect-[16/10] w-full"
                                    style={{ background: FALLBACK_ENV_SWATCH[env.id] ?? '#18181b' }}
                                  >
                                    {showThumb && (
                                      <img
                                        src={env.imageUrl!}
                                        alt={env.label}
                                        referrerPolicy="no-referrer"
                                        onError={() =>
                                          setFailedThumbIds((prev) => ({ ...prev, [env.id]: true }))
                                        }
                                        className="h-full w-full object-cover"
                                      />
                                    )}
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                                    <span className="absolute inset-x-1 bottom-1 truncate text-[9.5px] font-medium text-white">
                                      {env.label}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Compact Preference Controls */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
                      className={`focus-icon-btn inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        settings.soundEnabled
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                          : 'border-zinc-200 text-zinc-500 dark:border-white/10 dark:text-zinc-400'
                      }`}
                    >
                      {settings.soundEnabled ? (
                        <Volume2 className="h-3 w-3" strokeWidth={1.75} />
                      ) : (
                        <VolumeX className="h-3 w-3" strokeWidth={1.75} />
                      )}
                      Chime
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleNotifications()}
                      className={`focus-icon-btn inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        settings.notificationsEnabled
                          ? 'border-blue-500/40 bg-blue-500/12 text-blue-600 dark:text-blue-300'
                          : 'border-zinc-200 text-zinc-500 dark:border-white/10 dark:text-zinc-400'
                      }`}
                    >
                      {settings.notificationsEnabled ? (
                        <Bell className="h-3 w-3" strokeWidth={1.75} />
                      ) : (
                        <BellOff className="h-3 w-3" strokeWidth={1.75} />
                      )}
                      Alerts
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({ environmentLowPower: !settings.environmentLowPower })
                      }
                      className={`focus-icon-btn inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        settings.environmentLowPower
                          ? 'border-amber-500/40 bg-amber-500/12 text-amber-600 dark:text-amber-300'
                          : 'border-zinc-200 text-zinc-500 dark:border-white/10 dark:text-zinc-400'
                      }`}
                    >
                      <Gauge className="h-3 w-3" strokeWidth={1.75} />
                      Low-Power
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({ reducedMotion: !settings.reducedMotion })
                      }
                      className={`focus-icon-btn inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        settings.reducedMotion
                          ? 'border-violet-500/40 bg-violet-500/12 text-violet-600 dark:text-violet-300'
                          : 'border-zinc-200 text-zinc-500 dark:border-white/10 dark:text-zinc-400'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                      Reduced Motion
                    </button>
                  </div>
                  {notifFeedback && (
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{notifFeedback}</p>
                  )}
                </div>
              </div>
            </aside>
          </div>

          {/* Compact Recent Sessions & Break Summary below stage */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="surface-card overflow-hidden xl:col-span-8">
              <div className="flex items-center justify-between border-b border-zinc-200/70 px-5 py-4 dark:border-white/[0.07]">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
                  <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Recent Concentration Sessions
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setStudioTab('analytics')}
                  className="text-xs font-medium text-cyan-600 hover:underline dark:text-cyan-300"
                >
                  Full Analytics
                </button>
              </div>

              {intel.recentHistory.length === 0 ? (
                <div className="px-6 py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  No saved study sessions yet. Start a session above to begin recording real focus history.
                </div>
              ) : (
                <ul className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                  {intel.recentHistory.map((s) => {
                    const subj = subjects.find((x) => x.id === s.subjectId);
                    return (
                      <li
                        key={s.id}
                        className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <SubjectIconTile subject={subj} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {subj?.shortName ?? s.subjectName}
                              {s.chapterName ? (
                                <span className="font-normal text-zinc-500 dark:text-zinc-400">
                                  {' · '}
                                  {s.chapterName}
                                </span>
                              ) : null}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                              {formatDateLabel(s.date)} · {formatTime(s.startTimestamp, settings.clockFormat)}–
                              {formatTime(s.endTimestamp, settings.clockFormat)}
                              {s.totalPaused >= 5 ? ` · ${formatDuration(s.totalPaused)} paused` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
                            {formatDuration(s.totalDuration)}
                          </span>
                          <StatusLabel
                            label={
                              s.completionStatus === 'completed'
                                ? 'Completed'
                                : s.completionStatus === 'partial'
                                  ? 'Saved'
                                  : 'Interrupted'
                            }
                            tone={
                              s.completionStatus === 'completed'
                                ? 'green'
                                : s.completionStatus === 'partial'
                                  ? 'blue'
                                  : 'amber'
                            }
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="surface-card overflow-hidden xl:col-span-4">
              <div className="flex items-center justify-between border-b border-zinc-200/70 px-5 py-4 dark:border-white/[0.07]">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-teal-500" strokeWidth={1.75} />
                  <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Break Log
                  </h2>
                </div>
                <span className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {intel.todayBreakCount} today
                </span>
              </div>
              <div className="px-5 py-4">
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Tracked independently so breaks never inflate study duration.
                </p>
                {intel.recentBreaks.length === 0 ? (
                  <p className="py-7 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    No completed breaks yet.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                    {intel.recentBreaks.map((brk) => (
                      <li key={brk.id} className="flex items-center justify-between py-2.5 text-xs">
                        <div>
                          <p className="font-medium text-zinc-800 dark:text-zinc-200">
                            {brk.phase === 'long_break' ? 'Long Break' : 'Short Break'}
                          </p>
                          <p className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                            {formatDateLabel(brk.date)} · {formatTime(brk.startTimestamp, settings.clockFormat)}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-teal-600 tabular-nums dark:text-teal-400">
                          {formatDuration(brk.durationSeconds)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
