import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  loadPersistedTimerState,
  recordBreakSessionAtomic,
  recordFocusSessionAtomic,
  savePersistedTimerState,
} from '../db/database';
import { createId, formatClockSeconds, formatDuration, getLocalDateKey } from '../lib/dateUtils';
import { playChime, showDesktopNotification } from '../lib/sound';
import {
  buildLiveStudySessionSlices,
  mergeOverlappingIntervals,
  type LiveStudySessionSlice,
} from '../lib/studyMetrics';
import { useToast } from './ToastContext';
import type {
  AppSettings,
  Chapter,
  FocusMode,
  PersistedTimerState,
  Subject,
  TimerPhase,
} from '../types/study';

export interface CompletedSessionSummary {
  id: string;
  subjectId: string;
  subjectName: string;
  chapterId: string | null;
  chapterName: string;
  mode: FocusMode;
  completionStatus: 'completed' | 'partial';
  durationSeconds: number;
  pausedSeconds: number;
  notes: string;
  completedAt: number;
  nextPhase: TimerPhase;
}

interface PomodoroContextValue {
  timer: PersistedTimerState;
  remainingMs: number;
  elapsedActiveMs: number;
  pausedDurationMs: number;
  todayKey: string;
  liveStudySessions: LiveStudySessionSlice[];
  lastCheckpointAt: number | null;
  recoveredNotice: string | null;
  dismissRecoveredNotice: () => void;
  setMode: (mode: FocusMode) => void;
  setCustomDuration: (minutes: number) => void;
  selectSubject: (subjectId: string) => void;
  selectChapter: (chapterId: string | null) => void;
  setPendingNote: (note: string) => void;
  flushPendingNote: () => void;
  setPhase: (phase: TimerPhase) => void;
  start: () => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  finishAndSave: () => Promise<{ saved: boolean; durationSeconds: number; pausedSeconds: number }>;
  skipBreak: () => void;
  isFocusFullscreen: boolean;
  setFocusFullscreen: (open: boolean) => void;
  lastSavedMessage: string | null;
  clearLastSavedMessage: () => void;
  lastSavedAt: number | null;
  lastCompletedSummary: CompletedSessionSummary | null;
  dismissCompletedSummary: () => void;
  unsavedActiveSeconds: number;
}

const PomodoroContext = createContext<PomodoroContextValue | null>(null);

const CHECKPOINT_INTERVAL_MS = 5000;
const TIMER_LS_KEY = 'study_os_2027_timer_state';

function phaseDurationMs(
  phase: TimerPhase,
  settings: AppSettings,
  mode: FocusMode = 'pomodoro',
  customMinutes = 45
): number {
  if (mode === 'custom') {
    return Math.min(360, Math.max(1, Math.round(customMinutes))) * 60 * 1000;
  }
  if (phase === 'focus') return Math.max(1, settings.pomodoro.focusMinutes) * 60 * 1000;
  if (phase === 'short_break') return Math.max(1, settings.pomodoro.shortBreakMinutes) * 60 * 1000;
  return Math.max(1, settings.pomodoro.longBreakMinutes) * 60 * 1000;
}

function createInitialTimerState(
  settings: AppSettings,
  defaultSubjectId: string,
  mode: FocusMode = 'pomodoro',
  customDurationMinutes = 45
): PersistedTimerState {
  return {
    mode,
    phase: 'focus',
    status: 'idle',
    targetDurationMs: phaseDurationMs('focus', settings, mode, customDurationMinutes),
    customDurationMinutes,
    accumulatedActiveMs: 0,
    accumulatedPausedMs: 0,
    pausedAt: null,
    segmentStartedAt: null,
    sessionStartedAt: null,
    lastCheckpointAt: null,
    sessionId: null,
    lockedSubjectId: defaultSubjectId,
    lockedChapterId: null,
    completedFocusInCycle: 0,
    updatedAt: Date.now(),
    activeIntervals: [],
    pendingNote: '',
  };
}

function computeActiveMs(state: PersistedTimerState, now: number): number {
  if (state.status === 'running' && state.segmentStartedAt !== null) {
    return state.accumulatedActiveMs + Math.max(0, now - state.segmentStartedAt);
  }
  return state.accumulatedActiveMs;
}

function computePausedMs(state: PersistedTimerState, now: number): number {
  const base = Math.max(0, state.accumulatedPausedMs ?? 0);
  if (state.status === 'paused' && state.pausedAt) {
    return base + Math.max(0, now - state.pausedAt);
  }
  return base;
}

interface ProviderProps {
  settings: AppSettings;
  defaultSubjectId: string;
  subjects?: Subject[];
  chapters?: Chapter[];
  children: React.ReactNode;
}

export const PomodoroProvider: React.FC<ProviderProps> = ({
  settings,
  defaultSubjectId,
  subjects = [],
  chapters = [],
  children,
}) => {
  const [timer, setTimer] = useState<PersistedTimerState>(() =>
    createInitialTimerState(settings, defaultSubjectId)
  );
  const [now, setNow] = useState<number>(() => Date.now());
  const [todayKey, setTodayKey] = useState<string>(() => getLocalDateKey());
  const [hydrated, setHydrated] = useState(false);
  const [recoveredNotice, setRecoveredNotice] = useState<string | null>(null);
  const [lastSavedMessage, setLastSavedMessage] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [lastCompletedSummary, setLastCompletedSummary] = useState<CompletedSessionSummary | null>(null);
  const [isFocusFullscreen, setFocusFullscreen] = useState(false);
  const { notify } = useToast();

  const timerRef = useRef<PersistedTimerState>(timer);
  const settingsRef = useRef<AppSettings>(settings);
  const completingRef = useRef(false);
  const hydratedOnceRef = useRef(false);
  const noteFlushTimerRef = useRef<number | null>(null);

  timerRef.current = timer;
  settingsRef.current = settings;

  const persist = useCallback((next: PersistedTimerState) => {
    const stamped: PersistedTimerState = {
      ...next,
      accumulatedPausedMs: Math.max(0, next.accumulatedPausedMs ?? 0),
      pausedAt: next.pausedAt ?? null,
      updatedAt: Date.now(),
    };
    timerRef.current = stamped;
    setTimer(stamped);
    void savePersistedTimerState(stamped);
  }, []);

  const persistLocalOnly = useCallback((next: PersistedTimerState) => {
    const stamped: PersistedTimerState = {
      ...next,
      accumulatedPausedMs: Math.max(0, next.accumulatedPausedMs ?? 0),
      pausedAt: next.pausedAt ?? null,
      updatedAt: Date.now(),
    };
    timerRef.current = stamped;
    setTimer(stamped);
    try {
      localStorage.setItem(TIMER_LS_KEY, JSON.stringify(stamped));
    } catch {
      // ignore storage errors
    }
  }, []);

  /**
   * Flushes any open active segment `[segmentStartedAt, checkpointTime]` cleanly into
   * `activeIntervals` and advances `segmentStartedAt = checkpointTime` so crashes/reloads
   * lose less than 5 seconds and active study intervals never overlap or double-count.
   */
  const commitActiveCheckpoint = useCallback(
    (persistToIndexedDb: boolean) => {
      const current = timerRef.current;
      if (current.status !== 'running' || current.segmentStartedAt === null) {
        if (persistToIndexedDb) {
          void savePersistedTimerState({ ...current, updatedAt: Date.now() });
        }
        return;
      }

      const cpTime = Date.now();
      const segMs = Math.max(0, cpTime - current.segmentStartedAt);
      if (segMs < 250) return;

      const intervals = mergeOverlappingIntervals([
        ...current.activeIntervals,
        { start: current.segmentStartedAt, end: cpTime },
      ]);
      const activeFromIntervals = intervals.reduce((acc, iv) => acc + (iv.end - iv.start), 0);

      const nextState: PersistedTimerState = {
        ...current,
        accumulatedActiveMs: activeFromIntervals,
        segmentStartedAt: cpTime,
        lastCheckpointAt: cpTime,
        activeIntervals: intervals,
        updatedAt: cpTime,
      };

      timerRef.current = nextState;
      setTimer(nextState);

      try {
        localStorage.setItem(TIMER_LS_KEY, JSON.stringify(nextState));
      } catch {
        // ignore storage quota
      }
      if (persistToIndexedDb) {
        void savePersistedTimerState(nextState);
      }
    },
    []
  );

  // Recover unfinished timer/stopwatch/custom state ONCE on mount after reload or restart
  useEffect(() => {
    if (hydratedOnceRef.current) return;
    hydratedOnceRef.current = true;

    let active = true;
    (async () => {
      const saved = await loadPersistedTimerState();
      if (!active) return;

      if (saved && (saved.status === 'running' || saved.status === 'paused')) {
        const subjectId = saved.lockedSubjectId || defaultSubjectId;
        const recoveredIntervals = mergeOverlappingIntervals(
          Array.isArray(saved.activeIntervals) ? saved.activeIntervals : []
        );
        const recovered: PersistedTimerState = {
          ...saved,
          mode: saved.mode ?? 'pomodoro',
          customDurationMinutes: saved.customDurationMinutes ?? 45,
          lockedSubjectId: subjectId,
          accumulatedPausedMs: Math.max(0, saved.accumulatedPausedMs ?? 0),
          pausedAt: saved.status === 'paused' ? (saved.pausedAt ?? saved.updatedAt ?? Date.now()) : null,
          activeIntervals: recoveredIntervals,
        };
        timerRef.current = recovered;
        setTimer(recovered);
        setNow(Date.now());
        const label =
          recovered.mode === 'stopwatch'
            ? 'stopwatch session'
            : recovered.mode === 'custom'
              ? 'custom focus timer'
              : recovered.phase === 'focus'
                ? 'focus session'
                : recovered.phase === 'short_break'
                  ? 'short break'
                  : 'long break';
        setRecoveredNotice(
          recovered.status === 'running'
            ? `Recovered your active ${label} after reload using saved checkpoints.`
            : `Recovered your paused ${label}. Resume or save whenever ready.`
        );
      } else {
        const fresh = createInitialTimerState(
          settingsRef.current,
          saved?.lockedSubjectId || defaultSubjectId,
          saved?.mode ?? 'pomodoro',
          saved?.customDurationMinutes ?? 45
        );
        fresh.completedFocusInCycle = saved?.completedFocusInCycle ?? 0;
        timerRef.current = fresh;
        setTimer(fresh);
      }
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, [defaultSubjectId]);

  useEffect(() => {
    if (!hydrated) return;
    if (!timerRef.current.lockedSubjectId && defaultSubjectId) {
      persist({ ...timerRef.current, lockedSubjectId: defaultSubjectId });
    }
  }, [hydrated, defaultSubjectId, persist]);

  // Sync idle Pomodoro durations when user edits settings
  useEffect(() => {
    if (!hydrated) return;
    if (timerRef.current.status === 'idle' && timerRef.current.mode === 'pomodoro') {
      const expected = phaseDurationMs(timerRef.current.phase, settings, 'pomodoro');
      if (timerRef.current.targetDurationMs !== expected) {
        persist({
          ...timerRef.current,
          targetDurationMs: expected,
          lockedSubjectId: timerRef.current.lockedSubjectId || defaultSubjectId,
        });
      }
    }
  }, [
    hydrated,
    settings.pomodoro.focusMinutes,
    settings.pomodoro.shortBreakMinutes,
    settings.pomodoro.longBreakMinutes,
    defaultSubjectId,
    persist,
  ]);

  // Track midnight rollover even when timer is idle
  useEffect(() => {
    const checkDate = () => {
      const currentKey = getLocalDateKey();
      setTodayKey((prev) => (prev === currentKey ? prev : currentKey));
    };
    const id = window.setInterval(checkDate, 15000);
    document.addEventListener('visibilitychange', checkDate);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', checkDate);
    };
  }, []);

  // Continuous <= 5-second persistent checkpoint loop while running
  useEffect(() => {
    if (!hydrated || timer.status !== 'running') return;
    const id = window.setInterval(() => {
      commitActiveCheckpoint(true);
    }, CHECKPOINT_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [hydrated, timer.status, commitActiveCheckpoint]);

  // Flush checkpoints and pending notes cleanly on tab hide, pagehide, and beforeunload
  useEffect(() => {
    const flushNow = () => {
      if (noteFlushTimerRef.current !== null) {
        window.clearTimeout(noteFlushTimerRef.current);
        noteFlushTimerRef.current = null;
      }
      commitActiveCheckpoint(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
    };
  }, [commitActiveCheckpoint]);

  const completeSessionInternal = useCallback(
    async (
      completionStatus: 'completed' | 'partial'
    ): Promise<{ saved: boolean; durationSeconds: number; pausedSeconds: number }> => {
      if (completingRef.current) return { saved: false, durationSeconds: 0, pausedSeconds: 0 };
      completingRef.current = true;

      if (noteFlushTimerRef.current !== null) {
        window.clearTimeout(noteFlushTimerRef.current);
        noteFlushTimerRef.current = null;
      }

      try {
        const current = timerRef.current;
        const currentSettings = settingsRef.current;
        const finishTime = Date.now();

        const intervals = [...current.activeIntervals];
        let totalActiveMs = current.accumulatedActiveMs;

        if (current.status === 'running' && current.segmentStartedAt !== null) {
          const isCountdown = current.mode === 'pomodoro' || current.mode === 'custom';
          const rawEnd =
            isCountdown && completionStatus === 'completed'
              ? Math.min(
                  finishTime,
                  current.segmentStartedAt + Math.max(0, current.targetDurationMs - current.accumulatedActiveMs)
                )
              : finishTime;
          if (rawEnd > current.segmentStartedAt) {
            intervals.push({ start: current.segmentStartedAt, end: rawEnd });
            totalActiveMs += rawEnd - current.segmentStartedAt;
          }
        }

        const mergedIntervals = mergeOverlappingIntervals(intervals);
        const mergedMs = mergedIntervals.reduce((acc, iv) => acc + (iv.end - iv.start), 0);
        const totalSeconds = Math.round(
          (mergedIntervals.length > 0 ? mergedMs : totalActiveMs) / 1000
        );
        const totalPausedSeconds = Math.round(computePausedMs(current, finishTime) / 1000);
        let saved = false;

        const isStudyPhase =
          current.mode === 'stopwatch' || current.mode === 'custom' || current.phase === 'focus';
        let savedRecordMeta: {
          subjectName: string;
          chapterName: string;
          finalStatus: 'completed' | 'partial';
        } | null = null;

        if (isStudyPhase && current.sessionId && totalSeconds >= 5) {
          const finalStatus = current.mode === 'stopwatch' ? 'completed' : completionStatus;
          const records = await recordFocusSessionAtomic({
            sessionId: current.sessionId,
            intervals: mergedIntervals,
            subjectId: current.lockedSubjectId || defaultSubjectId,
            chapterId: current.lockedChapterId,
            sessionType: current.mode === 'stopwatch' ? 'stopwatch' : 'focus',
            completionStatus: finalStatus,
            pausedDurationSeconds: totalPausedSeconds,
            notes: current.pendingNote,
          });
          saved = records.length > 0;
          if (saved) {
            const firstRec = records[0];
            savedRecordMeta = {
              subjectName: firstRec.subjectName,
              chapterName: firstRec.chapterName,
              finalStatus: finalStatus === 'completed' ? 'completed' : 'partial',
            };
            const mins = Math.floor(totalSeconds / 60);
            const secs = totalSeconds % 60;
            const label = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
            const modeLabel =
              current.mode === 'stopwatch'
                ? 'stopwatch'
                : current.mode === 'custom'
                  ? 'custom focus'
                  : 'focus';
            setLastSavedMessage(
              `Saved ${label} ${modeLabel} session${totalPausedSeconds >= 5 ? ` (${formatDuration(totalPausedSeconds)} paused excluded)` : ''} to Study History.`
            );
            setLastSavedAt(Date.now());
            notify({
              title: finalStatus === 'completed' ? 'Session Completed & Saved' : 'Partial Session Saved',
              message: `${label} (${formatDuration(totalSeconds)}) finalized for ${firstRec.subjectName}.`,
              tone: finalStatus === 'completed' ? 'success' : 'info',
            });
          }
        } else if (!isStudyPhase && current.mode === 'pomodoro' && totalSeconds >= 5) {
          const breakId = current.sessionId || createId('brk');
          await recordBreakSessionAtomic({
            breakId,
            phase: current.phase === 'long_break' ? 'long_break' : 'short_break',
            intervals: mergedIntervals,
          });
        }

        // Sequence next phase
        let nextPhase: TimerPhase = 'focus';
        let nextCycleCount = current.completedFocusInCycle;
        const cycleLimit = Math.max(2, currentSettings.pomodoro.sessionsBeforeLongBreak);

        if (current.mode === 'pomodoro') {
          if (current.phase === 'focus') {
            if (completionStatus === 'completed') {
              nextCycleCount = current.completedFocusInCycle + 1;
              if (nextCycleCount >= cycleLimit) {
                nextPhase = 'long_break';
                nextCycleCount = 0;
              } else {
                nextPhase = 'short_break';
              }
            } else {
              nextPhase = 'focus';
            }
            if (currentSettings.soundEnabled) playChime('complete');
            if (currentSettings.notificationsEnabled) {
              showDesktopNotification(
                completionStatus === 'completed' ? 'Focus session complete' : 'Focus session saved',
                nextPhase === 'long_break'
                  ? 'Great work. Enjoy a long break.'
                  : nextPhase === 'short_break'
                    ? 'Time for a short break.'
                    : 'Your active study time has been recorded.'
              );
            }
          } else {
            nextPhase = 'focus';
            if (currentSettings.soundEnabled) playChime('break');
            if (currentSettings.notificationsEnabled) {
              showDesktopNotification('Break finished', 'Ready for your next focus session.');
            }
          }
        } else {
          if (currentSettings.soundEnabled) playChime('complete');
          if (currentSettings.notificationsEnabled && current.mode === 'custom' && completionStatus === 'completed') {
            showDesktopNotification('Custom timer complete', 'Your study block has been saved.');
          }
        }

        const shouldAutoStart =
          current.mode === 'pomodoro' &&
          completionStatus === 'completed' &&
          ((nextPhase === 'focus' && currentSettings.pomodoro.autoStartFocus) ||
            (nextPhase !== 'focus' && currentSettings.pomodoro.autoStartBreaks));

        const nextDurationMs = phaseDurationMs(
          nextPhase,
          currentSettings,
          current.mode,
          current.customDurationMinutes ?? 45
        );
        const startNow = Date.now();
        const nextState: PersistedTimerState = {
          mode: current.mode,
          phase: current.mode === 'pomodoro' ? nextPhase : 'focus',
          status: shouldAutoStart ? 'running' : 'idle',
          targetDurationMs: nextDurationMs,
          customDurationMinutes: current.customDurationMinutes ?? 45,
          accumulatedActiveMs: 0,
          accumulatedPausedMs: 0,
          pausedAt: null,
          segmentStartedAt: shouldAutoStart ? startNow : null,
          sessionStartedAt: shouldAutoStart ? startNow : null,
          lastCheckpointAt: null,
          sessionId: shouldAutoStart
            ? createId(nextPhase === 'focus' ? 'sess' : 'brk')
            : null,
          lockedSubjectId: current.lockedSubjectId || defaultSubjectId,
          lockedChapterId: current.lockedChapterId,
          completedFocusInCycle: nextCycleCount,
          updatedAt: startNow,
          activeIntervals: [],
          pendingNote: '',
        };

        persist(nextState);
        setRecoveredNotice(null);
        if (saved && savedRecordMeta && isStudyPhase && current.sessionId) {
          setLastCompletedSummary({
            id: current.sessionId,
            subjectId: current.lockedSubjectId || defaultSubjectId,
            subjectName: savedRecordMeta.subjectName,
            chapterId: current.lockedChapterId,
            chapterName: savedRecordMeta.chapterName,
            mode: current.mode,
            completionStatus: savedRecordMeta.finalStatus,
            durationSeconds: totalSeconds,
            pausedSeconds: totalPausedSeconds,
            notes: current.pendingNote.trim(),
            completedAt: startNow,
            nextPhase: current.mode === 'pomodoro' ? nextPhase : 'focus',
          });
        }
        return {
          saved,
          durationSeconds: isStudyPhase ? totalSeconds : 0,
          pausedSeconds: isStudyPhase ? totalPausedSeconds : 0,
        };
      } finally {
        completingRef.current = false;
      }
    },
    [defaultSubjectId, persist, notify]
  );

  // Wall-clock timestamp tick loop (never trusts interval count alone)
  useEffect(() => {
    if (!hydrated || timer.status === 'idle') return;

    const tick = () => {
      const currentNow = Date.now();
      setNow(currentNow);
      const currentKey = getLocalDateKey(currentNow);
      setTodayKey((prev) => (prev === currentKey ? prev : currentKey));
      const current = timerRef.current;
      if (current.status === 'running' && (current.mode === 'pomodoro' || current.mode === 'custom')) {
        const activeMs = computeActiveMs(current, currentNow);
        if (activeMs >= current.targetDurationMs) {
          void completeSessionInternal('completed');
        }
      }
    };

    tick();
    const intervalMs = timer.status === 'running' ? 250 : 1000;
    const id = window.setInterval(tick, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrated, timer.status, completeSessionInternal]);

  const elapsedActiveMs = computeActiveMs(timer, now);
  const pausedDurationMs = computePausedMs(timer, now);
  const remainingMs =
    timer.mode === 'stopwatch' ? elapsedActiveMs : Math.max(0, timer.targetDurationMs - elapsedActiveMs);
  const isStudyPhase = timer.mode === 'stopwatch' || timer.mode === 'custom' || timer.phase === 'focus';
  const unsavedActiveSeconds =
    timer.status !== 'idle' && isStudyPhase ? Math.floor(elapsedActiveMs / 1000) : 0;

  // Live per-second study session slices for real-time analytics/dashboard/planner credit
  const activeTickKey = timer.status === 'running' ? Math.floor(now / 1000) : timer.updatedAt;
  const liveStudySessions = useMemo(
    () =>
      buildLiveStudySessionSlices({
        timer,
        now: timer.status === 'running' ? activeTickKey * 1000 + 500 : now,
        subjects,
        chapters,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      timer.status,
      timer.mode,
      timer.phase,
      timer.sessionId,
      timer.lockedSubjectId,
      timer.lockedChapterId,
      timer.accumulatedActiveMs,
      timer.segmentStartedAt,
      timer.pendingNote,
      activeTickKey,
      subjects,
      chapters,
    ]
  );

  // Dynamic browser tab title while active
  const titleSeconds =
    timer.mode === 'stopwatch'
      ? Math.floor(elapsedActiveMs / 1000)
      : Math.ceil(remainingMs / 1000);
  useEffect(() => {
    if (timer.status === 'running') {
      const timeText = formatClockSeconds(titleSeconds);
      const label =
        timer.mode === 'stopwatch'
          ? 'Stopwatch'
          : timer.mode === 'custom'
            ? 'Custom Focus'
            : timer.phase === 'focus'
              ? 'Focus'
              : 'Break';
      document.title = `${timeText} · ${label} — STUDY OS 2027`;
    } else if (timer.status === 'paused') {
      const timeText = formatClockSeconds(titleSeconds);
      document.title = `Paused (${timeText}) — STUDY OS 2027`;
    } else {
      document.title = 'STUDY OS 2027 — CBSE Class 10 Academic Workspace';
    }
  }, [timer.status, timer.mode, timer.phase, titleSeconds]);

  const setMode = useCallback(
    (mode: FocusMode) => {
      if (timerRef.current.status !== 'idle') return;
      const customMins = timerRef.current.customDurationMinutes ?? 45;
      persist({
        ...timerRef.current,
        mode,
        phase: 'focus',
        targetDurationMs: phaseDurationMs('focus', settingsRef.current, mode, customMins),
        customDurationMinutes: customMins,
        accumulatedActiveMs: 0,
        accumulatedPausedMs: 0,
        pausedAt: null,
        segmentStartedAt: null,
        sessionStartedAt: null,
        lastCheckpointAt: null,
        sessionId: null,
        activeIntervals: [],
      });
    },
    [persist]
  );

  const setCustomDuration = useCallback(
    (minutes: number) => {
      if (timerRef.current.status !== 'idle') return;
      const clamped = Math.min(360, Math.max(1, Math.round(minutes)));
      persist({
        ...timerRef.current,
        mode: 'custom',
        phase: 'focus',
        customDurationMinutes: clamped,
        targetDurationMs: clamped * 60 * 1000,
      });
    },
    [persist]
  );

  const selectSubject = useCallback(
    (subjectId: string) => {
      if (
        timerRef.current.status !== 'idle' &&
        (timerRef.current.mode === 'stopwatch' ||
          timerRef.current.mode === 'custom' ||
          timerRef.current.phase === 'focus')
      ) {
        return;
      }
      persist({ ...timerRef.current, lockedSubjectId: subjectId, lockedChapterId: null });
    },
    [persist]
  );

  const selectChapter = useCallback(
    (chapterId: string | null) => {
      if (
        timerRef.current.status !== 'idle' &&
        (timerRef.current.mode === 'stopwatch' ||
          timerRef.current.mode === 'custom' ||
          timerRef.current.phase === 'focus')
      ) {
        return;
      }
      persist({ ...timerRef.current, lockedChapterId: chapterId });
    },
    [persist]
  );

  const setPendingNote = useCallback(
    (note: string) => {
      persistLocalOnly({ ...timerRef.current, pendingNote: note });
      if (noteFlushTimerRef.current !== null) {
        window.clearTimeout(noteFlushTimerRef.current);
      }
      noteFlushTimerRef.current = window.setTimeout(() => {
        noteFlushTimerRef.current = null;
        void savePersistedTimerState({ ...timerRef.current, updatedAt: Date.now() });
      }, 350);
    },
    [persistLocalOnly]
  );

  const flushPendingNote = useCallback(() => {
    if (noteFlushTimerRef.current !== null) {
      window.clearTimeout(noteFlushTimerRef.current);
      noteFlushTimerRef.current = null;
    }
    void savePersistedTimerState({ ...timerRef.current, updatedAt: Date.now() });
  }, []);

  const setPhase = useCallback(
    (phase: TimerPhase) => {
      if (timerRef.current.status !== 'idle' || timerRef.current.mode !== 'pomodoro') return;
      persist({
        ...timerRef.current,
        phase,
        targetDurationMs: phaseDurationMs(phase, settingsRef.current, 'pomodoro'),
        accumulatedActiveMs: 0,
        accumulatedPausedMs: 0,
        pausedAt: null,
        segmentStartedAt: null,
        sessionStartedAt: null,
        lastCheckpointAt: null,
        sessionId: null,
        activeIntervals: [],
      });
    },
    [persist]
  );

  const start = useCallback(() => {
    const t = Date.now();
    const current = timerRef.current;
    if (current.status === 'running') return;
    setLastSavedMessage(null);
    setLastCompletedSummary(null);
    setRecoveredNotice(null);
    setNow(t);
    const isStudy = current.mode === 'stopwatch' || current.mode === 'custom' || current.phase === 'focus';
    persist({
      ...current,
      status: 'running',
      segmentStartedAt: t,
      sessionStartedAt: current.sessionStartedAt ?? t,
      lastCheckpointAt: t,
      pausedAt: null,
      sessionId:
        current.sessionId ??
        createId(isStudy ? (current.mode === 'stopwatch' ? 'sw' : 'sess') : 'brk'),
      lockedSubjectId: current.lockedSubjectId || defaultSubjectId,
      targetDurationMs:
        current.targetDurationMs ||
        phaseDurationMs(
          current.phase,
          settingsRef.current,
          current.mode,
          current.customDurationMinutes ?? 45
        ),
    });
    if (settingsRef.current.soundEnabled) playChime('click');
  }, [defaultSubjectId, persist]);

  const pause = useCallback(() => {
    const t = Date.now();
    const current = timerRef.current;
    if (current.status !== 'running' || current.segmentStartedAt === null) return;
    const segMs = Math.max(0, t - current.segmentStartedAt);
    const intervals =
      segMs > 0
        ? mergeOverlappingIntervals([
            ...current.activeIntervals,
            { start: current.segmentStartedAt, end: t },
          ])
        : [...current.activeIntervals];
    const activeFromIntervals = intervals.reduce((acc, iv) => acc + (iv.end - iv.start), 0);
    setNow(t);
    persist({
      ...current,
      status: 'paused',
      accumulatedActiveMs: activeFromIntervals,
      pausedAt: t,
      segmentStartedAt: null,
      lastCheckpointAt: t,
      activeIntervals: intervals,
    });
  }, [persist]);

  const resume = useCallback(() => {
    const t = Date.now();
    const current = timerRef.current;
    if (current.status !== 'paused') return;
    const extraPause = current.pausedAt ? Math.max(0, t - current.pausedAt) : 0;
    setRecoveredNotice(null);
    setNow(t);
    persist({
      ...current,
      status: 'running',
      accumulatedPausedMs: Math.max(0, current.accumulatedPausedMs ?? 0) + extraPause,
      pausedAt: null,
      segmentStartedAt: t,
      lastCheckpointAt: t,
    });
  }, [persist]);

  const reset = useCallback(() => {
    const current = timerRef.current;
    if (noteFlushTimerRef.current !== null) {
      window.clearTimeout(noteFlushTimerRef.current);
      noteFlushTimerRef.current = null;
    }
    setRecoveredNotice(null);
    setNow(Date.now());
    persist({
      ...current,
      status: 'idle',
      targetDurationMs: phaseDurationMs(
        current.phase,
        settingsRef.current,
        current.mode,
        current.customDurationMinutes ?? 45
      ),
      accumulatedActiveMs: 0,
      accumulatedPausedMs: 0,
      pausedAt: null,
      segmentStartedAt: null,
      sessionStartedAt: null,
      lastCheckpointAt: null,
      sessionId: null,
      activeIntervals: [],
      pendingNote: '',
    });
  }, [persist]);

  const finishAndSave = useCallback(async () => {
    return await completeSessionInternal('partial');
  }, [completeSessionInternal]);

  const skipBreak = useCallback(() => {
    const current = timerRef.current;
    if (current.mode !== 'pomodoro' || current.phase === 'focus') return;
    setNow(Date.now());
    persist({
      ...current,
      phase: 'focus',
      status: 'idle',
      targetDurationMs: phaseDurationMs('focus', settingsRef.current, 'pomodoro'),
      accumulatedActiveMs: 0,
      accumulatedPausedMs: 0,
      pausedAt: null,
      segmentStartedAt: null,
      sessionStartedAt: null,
      lastCheckpointAt: null,
      sessionId: null,
      activeIntervals: [],
      pendingNote: '',
    });
  }, [persist]);

  return (
    <PomodoroContext.Provider
      value={{
        timer,
        remainingMs,
        elapsedActiveMs,
        pausedDurationMs,
        todayKey,
        liveStudySessions,
        lastCheckpointAt: timer.lastCheckpointAt ?? null,
        recoveredNotice,
        dismissRecoveredNotice: () => setRecoveredNotice(null),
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
        clearLastSavedMessage: () => setLastSavedMessage(null),
        lastSavedAt,
        lastCompletedSummary,
        dismissCompletedSummary: () => setLastCompletedSummary(null),
        unsavedActiveSeconds,
      }}
    >
      {children}
    </PomodoroContext.Provider>
  );
};

export function usePomodoro(): PomodoroContextValue {
  const ctx = useContext(PomodoroContext);
  if (!ctx) throw new Error('usePomodoro must be used inside PomodoroProvider');
  return ctx;
}
