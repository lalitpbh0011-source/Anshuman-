import {
  calculateChapterProgress,
  calculateStudyStreak,
  getLocalDateKey,
  getWeekStartKey,
  shiftDateKey,
  splitIntervalsByLocalDate,
} from './dateUtils';
import { getSubjectColor } from './subjectTheme';
import type {
  Chapter,
  DailyGoal,
  PersistedTimerState,
  PlannerTask,
  RevisionItem,
  StudySession,
  Subject,
} from '../types/study';

export interface ActiveInterval {
  start: number;
  end: number;
}

export interface LiveStudySessionSlice extends StudySession {
  isLive: true;
}

/**
 * Merges overlapping or adjacent time intervals so paused/resumed segments
 * and 5-second checkpoints can never double-count active study duration.
 */
export function mergeOverlappingIntervals(intervals: ActiveInterval[]): ActiveInterval[] {
  const valid = intervals
    .filter((iv) => Number.isFinite(iv.start) && Number.isFinite(iv.end) && iv.end > iv.start)
    .map((iv) => ({ start: iv.start, end: iv.end }))
    .sort((a, b) => a.start - b.start);

  if (valid.length === 0) return [];

  const merged: ActiveInterval[] = [valid[0]];
  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push(curr);
    }
  }
  return merged;
}

/**
 * Computes pure live StudySession slices from the active/paused timer state
 * so students receive immediate credit for every active minute studied even
 * before a Pomodoro/Custom/Stopwatch session is finished or saved.
 * Pauses and breaks are strictly excluded.
 */
export function buildLiveStudySessionSlices(params: {
  timer: PersistedTimerState;
  now: number;
  subjects: Subject[];
  chapters: Chapter[];
}): LiveStudySessionSlice[] {
  const { timer, now, subjects, chapters } = params;
  if (timer.status === 'idle') return [];

  const isStudyPhase = timer.mode === 'stopwatch' || timer.phase === 'focus';
  if (!isStudyPhase || !timer.sessionId) return [];

  const rawIntervals: ActiveInterval[] = [...(timer.activeIntervals ?? [])];
  if (timer.status === 'running' && timer.segmentStartedAt !== null && now > timer.segmentStartedAt) {
    const segEnd =
      timer.mode === 'pomodoro' || timer.mode === 'custom'
        ? Math.min(
            now,
            timer.segmentStartedAt + Math.max(0, timer.targetDurationMs - timer.accumulatedActiveMs)
          )
        : now;
    if (segEnd > timer.segmentStartedAt) {
      rawIntervals.push({ start: timer.segmentStartedAt, end: segEnd });
    }
  }

  const merged = mergeOverlappingIntervals(rawIntervals);
  if (merged.length === 0) return [];

  const slices = splitIntervalsByLocalDate(merged);
  if (slices.length === 0) return [];

  const subject = subjects.find((s) => s.id === timer.lockedSubjectId);
  const chapter = timer.lockedChapterId
    ? chapters.find((c) => c.id === timer.lockedChapterId)
    : undefined;

  return slices.map((slice, idx) => ({
    id: slices.length === 1 ? timer.sessionId! : `${timer.sessionId!}_d${idx + 1}`,
    parentSessionId: slices.length > 1 ? timer.sessionId! : undefined,
    date: slice.date,
    startTimestamp: slice.startTimestamp,
    endTimestamp: slice.endTimestamp,
    durationSeconds: slice.durationSeconds,
    pausedDurationSeconds: 0,
    subjectId: timer.lockedSubjectId || subjects[0]?.id || '',
    subjectName: subject?.name ?? 'Study Session',
    chapterId: chapter ? chapter.id : null,
    chapterName: chapter ? chapter.name : '',
    sessionType: timer.mode === 'stopwatch' ? 'stopwatch' : 'focus',
    completionStatus: 'partial',
    notes: timer.pendingNote?.trim() ?? '',
    createdAt: timer.updatedAt || now,
    isLive: true,
  }));
}

/**
 * Deduplicates StudySession rows by ID and rejects invalid/negative records.
 * Preserves accurate historical records without mutation.
 */
export function dedupeSessions(rawSessions: StudySession[]): StudySession[] {
  const seen = new Map<string, StudySession>();
  for (const s of rawSessions) {
    if (!s || typeof s.id !== 'string' || typeof s.date !== 'string') continue;
    if (!Number.isFinite(s.durationSeconds) || s.durationSeconds <= 0) continue;
    const prev = seen.get(s.id);
    if (!prev || (s.createdAt ?? 0) >= (prev.createdAt ?? 0)) {
      seen.set(s.id, s);
    }
  }
  return Array.from(seen.values());
}

/**
 * Returns the logical session identity so sessions split across local midnight
 * (sharing a parentSessionId) are NEVER counted twice in session counts.
 */
export function getLogicalSessionId(session: StudySession): string {
  return session.parentSessionId || session.id;
}

/**
 * Combines saved StudySession records with live unsaved active slices.
 * Whenever a logical session ID already exists in savedSessions, live slices
 * for that logical ID are skipped so double counting is mathematically impossible.
 */
export function mergeSavedAndLiveSessions(
  savedSessions: StudySession[],
  liveSessions?: StudySession[]
): StudySession[] {
  const savedClean = dedupeSessions(savedSessions);
  if (!liveSessions || liveSessions.length === 0) return savedClean;

  const savedLogicalIds = new Set(savedClean.map((s) => getLogicalSessionId(s)));
  const extras = dedupeSessions(liveSessions).filter(
    (live) => !savedLogicalIds.has(getLogicalSessionId(live))
  );
  return extras.length > 0 ? [...savedClean, ...extras] : savedClean;
}

/**
 * Counts distinct logical sessions, optionally filtered by completionStatus.
 * A midnight-split session counts as 1 session, while its duration sums accurately
 * on each respective calendar date.
 */
export function countUniqueSessions(
  rawSessions: StudySession[],
  filter?: {
    date?: string;
    fromDate?: string;
    toDate?: string;
    status?: StudySession['completionStatus'];
  }
): number {
  const sessions = dedupeSessions(rawSessions);
  const byLogical = new Map<string, StudySession>();

  for (const s of sessions) {
    if (filter?.date && s.date !== filter.date) continue;
    if (filter?.fromDate && s.date < filter.fromDate) continue;
    if (filter?.toDate && s.date > filter.toDate) continue;
    if (filter?.status && s.completionStatus !== filter.status) continue;

    const key = getLogicalSessionId(s);
    const prev = byLogical.get(key);
    if (!prev || s.endTimestamp > prev.endTimestamp) {
      byLogical.set(key, s);
    }
  }

  return byLogical.size;
}

export interface SubjectStudySummary {
  subject: Subject;
  color: string;
  chapterCount: number;
  completedCount: number;
  inProgressCount: number;
  avgPct: number;
  totalSeconds: number;
  todaySeconds: number;
  weekSeconds: number;
  rolling7dSeconds: number;
  liveSeconds: number;
  completedSessionsCount: number;
  savedSessionsCount: number;
}

export interface HeatmapCell {
  dateKey: string;
  dayShort: string;
  dayNum: number;
  seconds: number;
  minutes: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
}

export interface PlannedVsActualDay {
  date: string;
  label: string;
  shortLabel: string;
  plannedMinutes: number;
  actualMinutes: number;
  plannedHours: number;
  actualHours: number;
  adherencePct: number;
  isToday: boolean;
}

export interface CanonicalStudyStats {
  sessions: StudySession[];
  savedSessions: StudySession[];
  liveSessions: StudySession[];
  todayKey: string;
  weekStartKey: string;
  rolling7dStartKey: string;
  todaySeconds: number;
  todaySavedSeconds: number;
  todayLiveSeconds: number;
  weekSeconds: number;
  rolling7dSeconds: number;
  lifetimeSeconds: number;
  liveTotalSeconds: number;
  liveActiveSessionsCount: number;
  targetSeconds: number;
  targetPct: number;
  remainingTargetSecs: number;
  weeklyTargetSecs: number;
  weeklyPct: number;
  streak: number;
  todaySavedSessionsCount: number;
  todayCompletedSessionsCount: number;
  totalSavedSessionsCount: number;
  totalCompletedSessionsCount: number;
  totalPartialSessionsCount: number;
  totalInterruptedSessionsCount: number;
  subjectSummaries: SubjectStudySummary[];
  donutData: Array<{
    name: string;
    subjectId: string;
    seconds: number;
    hours: number;
    pct: number;
    color: string;
  }>;
  weekTrend: Array<{
    label: string;
    date: string;
    hours: number;
    minutes: number;
    seconds: number;
    color: string;
  }>;
  plannedVsActual7d: PlannedVsActualDay[];
  plannedTotal7dMinutes: number;
  actualTotal7dMinutes: number;
  adherence7dPct: number;
  miniHeatmap28d: HeatmapCell[];
  recentSessions: StudySession[];
  lastSavedSession: StudySession | null;
}

export function getActivityLevel(seconds: number): 0 | 1 | 2 | 3 | 4 {
  const mins = seconds / 60;
  if (mins >= 180) return 4;
  if (mins >= 90) return 3;
  if (mins >= 45) return 2;
  if (mins >= 1) return 1;
  return 0;
}

/**
 * Single source of truth for Dashboard, Subject-Wise cards, Planner, Goals, and Analytics
 * so daily, weekly, rolling-7-day, and lifetime totals stay 100% consistent and reflect
 * real-time active study minutes immediately.
 */
export function computeCanonicalStudyStats(params: {
  sessions: StudySession[];
  liveSessions?: StudySession[];
  subjects: Subject[];
  chapters: Chapter[];
  tasks: PlannerTask[];
  todayKey?: string;
  todayTargetMinutes: number;
  weeklyGoalMinutes: number;
}): CanonicalStudyStats {
  const todayKey = params.todayKey ?? getLocalDateKey();
  const weekStartKey = getWeekStartKey(todayKey);
  const rolling7dStartKey = shiftDateKey(todayKey, -6);
  const savedSessions = dedupeSessions(params.sessions);
  const savedLogicalIds = new Set(savedSessions.map((s) => getLogicalSessionId(s)));
  const activeLiveSessions = dedupeSessions(params.liveSessions ?? []).filter(
    (s) => !savedLogicalIds.has(getLogicalSessionId(s))
  );
  const sessions = activeLiveSessions.length > 0 ? [...savedSessions, ...activeLiveSessions] : savedSessions;

  let todaySeconds = 0;
  let todaySavedSeconds = 0;
  let todayLiveSeconds = 0;
  let weekSeconds = 0;
  let rolling7dSeconds = 0;
  let lifetimeSeconds = 0;
  let liveTotalSeconds = 0;

  const secondsByDate = new Map<string, number>();
  const subjectTotal = new Map<string, number>();
  const subjectToday = new Map<string, number>();
  const subjectWeek = new Map<string, number>();
  const subjectRolling7d = new Map<string, number>();
  const subjectLive = new Map<string, number>();
  const subjectCompletedIds = new Map<string, Set<string>>();
  const subjectSavedIds = new Map<string, Set<string>>();

  const todaySavedIds = new Set<string>();
  const todayCompletedIds = new Set<string>();
  const totalSavedIds = new Set<string>();
  const totalCompletedIds = new Set<string>();
  const totalPartialIds = new Set<string>();
  const totalInterruptedIds = new Set<string>();
  const liveLogicalIds = new Set<string>();

  for (const s of savedSessions) {
    const logicalId = getLogicalSessionId(s);
    lifetimeSeconds += s.durationSeconds;
    secondsByDate.set(s.date, (secondsByDate.get(s.date) ?? 0) + s.durationSeconds);

    subjectTotal.set(s.subjectId, (subjectTotal.get(s.subjectId) ?? 0) + s.durationSeconds);
    totalSavedIds.add(logicalId);

    if (!subjectSavedIds.has(s.subjectId)) subjectSavedIds.set(s.subjectId, new Set());
    subjectSavedIds.get(s.subjectId)!.add(logicalId);

    if (s.completionStatus === 'completed') {
      totalCompletedIds.add(logicalId);
      if (!subjectCompletedIds.has(s.subjectId)) subjectCompletedIds.set(s.subjectId, new Set());
      subjectCompletedIds.get(s.subjectId)!.add(logicalId);
    } else if (s.completionStatus === 'partial') {
      totalPartialIds.add(logicalId);
    } else {
      totalInterruptedIds.add(logicalId);
    }

    if (s.date === todayKey) {
      todaySeconds += s.durationSeconds;
      todaySavedSeconds += s.durationSeconds;
      subjectToday.set(s.subjectId, (subjectToday.get(s.subjectId) ?? 0) + s.durationSeconds);
      todaySavedIds.add(logicalId);
      if (s.completionStatus === 'completed') todayCompletedIds.add(logicalId);
    }

    if (s.date >= weekStartKey && s.date <= todayKey) {
      weekSeconds += s.durationSeconds;
      subjectWeek.set(s.subjectId, (subjectWeek.get(s.subjectId) ?? 0) + s.durationSeconds);
    }

    if (s.date >= rolling7dStartKey && s.date <= todayKey) {
      rolling7dSeconds += s.durationSeconds;
      subjectRolling7d.set(s.subjectId, (subjectRolling7d.get(s.subjectId) ?? 0) + s.durationSeconds);
    }
  }

  for (const s of activeLiveSessions) {
    const logicalId = getLogicalSessionId(s);
    liveLogicalIds.add(logicalId);
    liveTotalSeconds += s.durationSeconds;
    lifetimeSeconds += s.durationSeconds;
    secondsByDate.set(s.date, (secondsByDate.get(s.date) ?? 0) + s.durationSeconds);

    subjectTotal.set(s.subjectId, (subjectTotal.get(s.subjectId) ?? 0) + s.durationSeconds);
    subjectLive.set(s.subjectId, (subjectLive.get(s.subjectId) ?? 0) + s.durationSeconds);

    if (s.date === todayKey) {
      todaySeconds += s.durationSeconds;
      todayLiveSeconds += s.durationSeconds;
      subjectToday.set(s.subjectId, (subjectToday.get(s.subjectId) ?? 0) + s.durationSeconds);
    }

    if (s.date >= weekStartKey && s.date <= todayKey) {
      weekSeconds += s.durationSeconds;
      subjectWeek.set(s.subjectId, (subjectWeek.get(s.subjectId) ?? 0) + s.durationSeconds);
    }

    if (s.date >= rolling7dStartKey && s.date <= todayKey) {
      rolling7dSeconds += s.durationSeconds;
      subjectRolling7d.set(s.subjectId, (subjectRolling7d.get(s.subjectId) ?? 0) + s.durationSeconds);
    }
  }

  const targetSeconds = Math.max(60, params.todayTargetMinutes * 60);
  const targetPct = Math.min(100, Math.round((todaySeconds / targetSeconds) * 100));
  const remainingTargetSecs = Math.max(0, targetSeconds - todaySeconds);

  const weeklyTargetSecs = Math.max(60, params.weeklyGoalMinutes * 60);
  const weeklyPct = Math.min(100, Math.round((weekSeconds / weeklyTargetSecs) * 100));
  const streak = calculateStudyStreak(sessions, todayKey);

  const subjectSummaries: SubjectStudySummary[] = params.subjects.map((subj) => {
    const subjChapters = params.chapters.filter((c) => c.subjectId === subj.id);
    const completedCount = subjChapters.filter((c) => c.status === 'completed').length;
    const inProgressCount = subjChapters.filter((c) => c.status === 'in_progress').length;
    const avgPct =
      subjChapters.length === 0
        ? 0
        : Math.round(
            subjChapters.reduce((a, c) => a + calculateChapterProgress(c), 0) / subjChapters.length
          );
    return {
      subject: subj,
      color: getSubjectColor(subj),
      chapterCount: subjChapters.length,
      completedCount,
      inProgressCount,
      avgPct,
      totalSeconds: subjectTotal.get(subj.id) ?? 0,
      todaySeconds: subjectToday.get(subj.id) ?? 0,
      weekSeconds: subjectWeek.get(subj.id) ?? 0,
      rolling7dSeconds: subjectRolling7d.get(subj.id) ?? 0,
      liveSeconds: subjectLive.get(subj.id) ?? 0,
      completedSessionsCount: subjectCompletedIds.get(subj.id)?.size ?? 0,
      savedSessionsCount: subjectSavedIds.get(subj.id)?.size ?? 0,
    };
  });

  const donutData = subjectSummaries
    .filter((c) => c.totalSeconds > 0)
    .map((c) => ({
      name: c.subject.shortName,
      subjectId: c.subject.id,
      seconds: c.totalSeconds,
      hours: Number((c.totalSeconds / 3600).toFixed(2)),
      pct: lifetimeSeconds > 0 ? Math.round((c.totalSeconds / lifetimeSeconds) * 100) : 0,
      color: c.color,
    }))
    .sort((a, b) => b.seconds - a.seconds);

  const weekTrend = Array.from({ length: 7 }, (_, i) => {
    const dk = shiftDateKey(todayKey, i - 6);
    const secs = secondsByDate.get(dk) ?? 0;
    return {
      label: new Date(dk + 'T00:00:00').toLocaleDateString([], { weekday: 'short' }),
      date: dk,
      hours: Number((secs / 3600).toFixed(2)),
      minutes: Math.round(secs / 60),
      seconds: secs,
      color: dk === todayKey ? '#315EEA' : '#078C99',
    };
  });

  const plannedMinsByDate = new Map<string, number>();
  for (const t of params.tasks) {
    if (!Number.isFinite(t.plannedMinutes) || t.plannedMinutes <= 0) continue;
    plannedMinsByDate.set(t.date, (plannedMinsByDate.get(t.date) ?? 0) + t.plannedMinutes);
  }

  let plannedTotal7dMinutes = 0;
  let actualTotal7dSeconds = 0;
  const plannedVsActual7d: PlannedVsActualDay[] = Array.from({ length: 7 }, (_, i) => {
    const dk = shiftDateKey(todayKey, i - 6);
    const plannedMins = Math.round(plannedMinsByDate.get(dk) ?? 0);
    const actualSecs = secondsByDate.get(dk) ?? 0;
    const actualMins = Math.round(actualSecs / 60);
    plannedTotal7dMinutes += plannedMins;
    actualTotal7dSeconds += actualSecs;
    const dt = new Date(dk + 'T00:00:00');
    return {
      date: dk,
      label: dt.toLocaleDateString([], { weekday: 'short', day: 'numeric' }),
      shortLabel: dt.toLocaleDateString([], { weekday: 'short' }),
      plannedMinutes: plannedMins,
      actualMinutes: actualMins,
      plannedHours: Number((plannedMins / 60).toFixed(2)),
      actualHours: Number((actualSecs / 3600).toFixed(2)),
      adherencePct: plannedMins > 0 ? Math.min(200, Math.round((actualMins / plannedMins) * 100)) : 0,
      isToday: dk === todayKey,
    };
  });

  const actualTotal7dMinutes = Math.round(actualTotal7dSeconds / 60);
  const adherence7dPct =
    plannedTotal7dMinutes > 0
      ? Math.min(200, Math.round((actualTotal7dMinutes / plannedTotal7dMinutes) * 100))
      : 0;

  const miniHeatmap28d: HeatmapCell[] = Array.from({ length: 28 }, (_, i) => {
    const dk = shiftDateKey(weekStartKey, i - 21);
    const secs = dk <= todayKey ? (secondsByDate.get(dk) ?? 0) : 0;
    const dt = new Date(dk + 'T00:00:00');
    return {
      dateKey: dk,
      dayShort: dt.toLocaleDateString([], { weekday: 'short' }),
      dayNum: dt.getDate(),
      seconds: secs,
      minutes: Math.round(secs / 60),
      level: getActivityLevel(secs),
      isToday: dk === todayKey,
    };
  });

  const sortedSavedByEnd = [...savedSessions].sort((a, b) => b.endTimestamp - a.endTimestamp);

  return {
    sessions,
    savedSessions,
    liveSessions: activeLiveSessions,
    todayKey,
    weekStartKey,
    rolling7dStartKey,
    todaySeconds,
    todaySavedSeconds,
    todayLiveSeconds,
    weekSeconds,
    rolling7dSeconds,
    lifetimeSeconds,
    liveTotalSeconds,
    liveActiveSessionsCount: liveLogicalIds.size,
    targetSeconds,
    targetPct,
    remainingTargetSecs,
    weeklyTargetSecs,
    weeklyPct,
    streak,
    todaySavedSessionsCount: todaySavedIds.size,
    todayCompletedSessionsCount: todayCompletedIds.size,
    totalSavedSessionsCount: totalSavedIds.size,
    totalCompletedSessionsCount: totalCompletedIds.size,
    totalPartialSessionsCount: totalPartialIds.size,
    totalInterruptedSessionsCount: totalInterruptedIds.size,
    subjectSummaries,
    donutData,
    weekTrend,
    plannedVsActual7d,
    plannedTotal7dMinutes,
    actualTotal7dMinutes,
    adherence7dPct,
    miniHeatmap28d,
    recentSessions: sortedSavedByEnd.slice(0, 6),
    lastSavedSession: sortedSavedByEnd[0] ?? null,
  };
}

export type AnalyticsRangePreset = '7d' | '30d' | '90d' | 'custom';

export interface AnalyticsRangeResult {
  fromDate: string;
  toDate: string;
  dayCount: number;
  totalSeconds: number;
  avgDailySeconds: number;
  goalMetDays: number;
  sessionCount: number;
  plannedTotalMinutes: number;
  actualTotalMinutes: number;
  adherencePct: number;
  dailySeries: Array<{
    date: string;
    label: string;
    actualHours: number;
    actualMinutes: number;
    plannedMinutes: number;
    plannedHours: number;
    targetHours: number;
  }>;
  subjectBreakdown: Array<{
    subjectId: string;
    name: string;
    shortName: string;
    color: string;
    seconds: number;
    hours: number;
    pct: number;
    sessionsCount: number;
  }>;
  revisionPerformance: {
    completedInRange: number;
    scheduledInRange: number;
    overdueNow: number;
    pendingTotal: number;
    completionRate: number;
    bySubject: Array<{
      subjectId: string;
      name: string;
      color: string;
      completedCount: number;
      pendingCount: number;
      overdueCount: number;
      revisedChaptersPct: number;
    }>;
  };
  chapterCompletionTrend: Array<{
    label: string;
    completedCount: number;
    cumulativeCompleted: number;
    totalChapters: number;
    completionPct: number;
  }>;
}

/**
 * Pure Analytics aggregation supporting 7d / 30d / 90d / Custom date range filters,
 * Revision Performance metrics, and Chapter Completion Trends.
 */
export function computeAnalyticsRangeStats(params: {
  rangePreset: AnalyticsRangePreset;
  customFrom?: string;
  customTo?: string;
  todayKey?: string;
  sessions: StudySession[];
  liveSessions?: StudySession[];
  subjects: Subject[];
  chapters: Chapter[];
  tasks: PlannerTask[];
  revisions: RevisionItem[];
  dailyGoals: DailyGoal[];
  defaultDailyTargetMinutes: number;
}): AnalyticsRangeResult {
  const todayKey = params.todayKey ?? getLocalDateKey();
  let toDate = todayKey;
  let fromDate = shiftDateKey(todayKey, -6);

  if (params.rangePreset === '30d') {
    fromDate = shiftDateKey(todayKey, -29);
  } else if (params.rangePreset === '90d') {
    fromDate = shiftDateKey(todayKey, -89);
  } else if (params.rangePreset === 'custom' && params.customFrom && params.customTo) {
    fromDate = params.customFrom <= params.customTo ? params.customFrom : params.customTo;
    toDate = params.customTo >= params.customFrom ? params.customTo : params.customFrom;
  }

  const startMs = new Date(fromDate + 'T00:00:00').getTime();
  const endMs = new Date(toDate + 'T00:00:00').getTime();
  const dayCount = Math.max(1, Math.min(366, Math.round((endMs - startMs) / 86400000) + 1));

  const mergedSessions = mergeSavedAndLiveSessions(params.sessions, params.liveSessions);
  const rangeSessions = mergedSessions.filter((s) => s.date >= fromDate && s.date <= toDate);

  const secsByDate = new Map<string, number>();
  const secsBySubject = new Map<string, number>();
  const logicalIdsBySubject = new Map<string, Set<string>>();

  let totalSeconds = 0;
  for (const s of rangeSessions) {
    totalSeconds += s.durationSeconds;
    secsByDate.set(s.date, (secsByDate.get(s.date) ?? 0) + s.durationSeconds);
    secsBySubject.set(s.subjectId, (secsBySubject.get(s.subjectId) ?? 0) + s.durationSeconds);
    if (!logicalIdsBySubject.has(s.subjectId)) logicalIdsBySubject.set(s.subjectId, new Set());
    logicalIdsBySubject.get(s.subjectId)!.add(getLogicalSessionId(s));
  }

  const plannedByDate = new Map<string, number>();
  for (const t of params.tasks) {
    if (t.date >= fromDate && t.date <= toDate && Number.isFinite(t.plannedMinutes)) {
      plannedByDate.set(t.date, (plannedByDate.get(t.date) ?? 0) + t.plannedMinutes);
    }
  }

  const goalByDate = new Map(params.dailyGoals.map((g) => [g.date, g.targetMinutes]));
  let goalMetDays = 0;
  let plannedTotalMinutes = 0;

  const dailySeries = Array.from({ length: dayCount }, (_, i) => {
    const dk = shiftDateKey(fromDate, i);
    const secs = secsByDate.get(dk) ?? 0;
    const targetMins = goalByDate.get(dk) ?? params.defaultDailyTargetMinutes;
    const plannedMins = Math.round(plannedByDate.get(dk) ?? 0);
    plannedTotalMinutes += plannedMins;
    if (secs >= targetMins * 60) goalMetDays += 1;

    const dt = new Date(dk + 'T00:00:00');
    return {
      date: dk,
      label:
        dayCount <= 14
          ? dt.toLocaleDateString([], { month: 'short', day: 'numeric' })
          : dt.toLocaleDateString([], { month: 'short', day: 'numeric' }),
      actualHours: Number((secs / 3600).toFixed(2)),
      actualMinutes: Math.round(secs / 60),
      plannedMinutes: plannedMins,
      plannedHours: Number((plannedMins / 60).toFixed(2)),
      targetHours: Number((targetMins / 60).toFixed(2)),
    };
  });

  const subjectBreakdown = params.subjects.map((subj) => {
    const secs = secsBySubject.get(subj.id) ?? 0;
    return {
      subjectId: subj.id,
      name: subj.name,
      shortName: subj.shortName,
      color: getSubjectColor(subj),
      seconds: secs,
      hours: Number((secs / 3600).toFixed(2)),
      pct: totalSeconds > 0 ? Math.round((secs / totalSeconds) * 100) : 0,
      sessionsCount: logicalIdsBySubject.get(subj.id)?.size ?? 0,
    };
  });

  const actualTotalMinutes = Math.round(totalSeconds / 60);
  const adherencePct =
    plannedTotalMinutes > 0 ? Math.min(200, Math.round((actualTotalMinutes / plannedTotalMinutes) * 100)) : 0;

  // Revision Performance across range + current status
  const completedInRange = params.revisions.filter((r) => {
    if (r.status !== 'completed') return false;
    const doneDate = r.completedAt ? getLocalDateKey(r.completedAt) : r.scheduledDate;
    return doneDate >= fromDate && doneDate <= toDate;
  }).length;
  const scheduledInRange = params.revisions.filter(
    (r) => r.scheduledDate >= fromDate && r.scheduledDate <= toDate
  ).length;
  const overdueNow = params.revisions.filter(
    (r) => r.status === 'pending' && r.scheduledDate < todayKey
  ).length;
  const pendingTotal = params.revisions.filter((r) => r.status === 'pending').length;
  const completionRate =
    params.revisions.length > 0
      ? Math.round(
          (params.revisions.filter((r) => r.status === 'completed').length / params.revisions.length) * 100
        )
      : 0;

  const revBySubject = params.subjects.map((subj) => {
    const subjRevs = params.revisions.filter((r) => r.subjectId === subj.id);
    const subjChs = params.chapters.filter((c) => c.subjectId === subj.id);
    const revisedChs = subjChs.filter((c) => c.revisionDates.length > 0).length;
    return {
      subjectId: subj.id,
      name: subj.shortName,
      color: getSubjectColor(subj),
      completedCount: subjRevs.filter((r) => r.status === 'completed').length,
      pendingCount: subjRevs.filter((r) => r.status === 'pending').length,
      overdueCount: subjRevs.filter((r) => r.status === 'pending' && r.scheduledDate < todayKey).length,
      revisedChaptersPct: subjChs.length > 0 ? Math.round((revisedChs / subjChs.length) * 100) : 0,
    };
  });

  // Chapter Completion Trends grouped in up to 8 buckets over [fromDate, toDate]
  const totalChapters = params.chapters.length;
  const completedChapters = params.chapters.filter((c) => c.status === 'completed');
  const getCompletedDate = (c: Chapter) =>
    getLocalDateKey(c.completedAt ?? c.updatedAt ?? c.createdAt);

  const bucketCount = dayCount <= 10 ? dayCount : Math.min(8, Math.max(4, Math.ceil(dayCount / 7)));
  const bucketSpan = dayCount / bucketCount;
  const baseCompletedBefore = completedChapters.filter((c) => getCompletedDate(c) < fromDate).length;
  let runningCumulative = baseCompletedBefore;

  const chapterCompletionTrend = Array.from({ length: bucketCount }, (_, idx) => {
    const offsetStart = Math.floor(idx * bucketSpan);
    const offsetEnd = Math.min(dayCount - 1, Math.floor((idx + 1) * bucketSpan) - 1);
    const bFrom = shiftDateKey(fromDate, offsetStart);
    const bTo = shiftDateKey(fromDate, Math.max(offsetStart, offsetEnd));
    const newlyCompleted = completedChapters.filter((c) => {
      const d = getCompletedDate(c);
      return d >= bFrom && d <= bTo;
    }).length;
    runningCumulative += newlyCompleted;

    const dtStart = new Date(bFrom + 'T00:00:00');
    const dtEnd = new Date(bTo + 'T00:00:00');
    const label =
      bFrom === bTo
        ? dtStart.toLocaleDateString([], { month: 'short', day: 'numeric' })
        : `${dtStart.toLocaleDateString([], { month: 'short', day: 'numeric' })}–${dtEnd.getDate()}`;

    return {
      label,
      completedCount: newlyCompleted,
      cumulativeCompleted: runningCumulative,
      totalChapters,
      completionPct: totalChapters > 0 ? Math.round((runningCumulative / totalChapters) * 100) : 0,
    };
  });

  return {
    fromDate,
    toDate,
    dayCount,
    totalSeconds,
    avgDailySeconds: Math.round(totalSeconds / dayCount),
    goalMetDays,
    sessionCount: countUniqueSessions(rangeSessions),
    plannedTotalMinutes,
    actualTotalMinutes,
    adherencePct,
    dailySeries,
    subjectBreakdown,
    revisionPerformance: {
      completedInRange,
      scheduledInRange,
      overdueNow,
      pendingTotal,
      completionRate,
      bySubject: revBySubject,
    },
    chapterCompletionTrend,
  };
}
