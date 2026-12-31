import type {
  Chapter,
  PlannerTask,
  RecurrenceRule,
  RevisionItem,
  StudySession,
  Subject,
  TaskPriority,
} from '../types/study';
import { calculateChapterProgress, formatDuration, shiftDateKey } from './dateUtils';
import { mergeSavedAndLiveSessions } from './studyMetrics';

export interface SuggestedBlock {
  id: string;
  kind: 'study' | 'revision' | 'break' | 'rest';
  title: string;
  subjectId: string;
  subjectName: string;
  chapterId: string | null;
  priority: TaskPriority;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  durationMinutes: number;
  reason: string;
}

export interface TaskOverlap {
  aId: string;
  bId: string;
  aTitle: string;
  bTitle: string;
  overlapMinutes: number;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function minutesToTime(totalMins: number): string {
  const clamped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Detects overlapping scheduled tasks for a given day using startTime + plannedMinutes.
 */
export function detectTaskOverlaps(tasks: PlannerTask[]): TaskOverlap[] {
  const timed = tasks
    .filter((t) => Boolean(t.startTime) && !t.completed)
    .map((t) => ({
      task: t,
      start: timeToMinutes(t.startTime!),
      end: timeToMinutes(t.startTime!) + Math.max(5, t.plannedMinutes),
    }))
    .sort((a, b) => a.start - b.start);

  const overlaps: TaskOverlap[] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      if (timed[j].start < timed[i].end) {
        const overlapMinutes = Math.min(timed[i].end, timed[j].end) - timed[j].start;
        overlaps.push({
          aId: timed[i].task.id,
          bId: timed[j].task.id,
          aTitle: timed[i].task.title,
          bTitle: timed[j].task.title,
          overlapMinutes,
        });
      }
    }
  }
  return overlaps;
}

/**
 * Expands a starting date key across a recurrence pattern cleanly.
 */
export function expandRecurringTaskDates(
  startDateKey: string,
  recurrence: RecurrenceRule,
  count?: number
): string[] {
  if (recurrence === 'none') return [startDateKey];

  if (recurrence === 'daily') {
    const total = Math.max(1, Math.min(30, count ?? 7));
    return Array.from({ length: total }, (_, idx) => shiftDateKey(startDateKey, idx));
  }

  if (recurrence === 'weekdays') {
    const total = Math.max(1, Math.min(30, count ?? 7));
    const dates: string[] = [];
    let offset = 0;
    while (dates.length < total && offset < 60) {
      const dk = shiftDateKey(startDateKey, offset);
      const day = new Date(dk + 'T00:00:00').getDay();
      if (offset === 0 || (day !== 0 && day !== 6)) {
        dates.push(dk);
      }
      offset += 1;
    }
    return dates;
  }

  // weekly
  const total = Math.max(1, Math.min(12, count ?? 4));
  return Array.from({ length: total }, (_, idx) => shiftDateKey(startDateKey, idx * 7));
}

/**
 * Finds the earliest non-overlapping HH:MM slot on a date at or after preferredStartHHMM
 * for a block of durationMinutes. Falls back safely if the day is already full.
 */
export function shiftBlockAvoidingOverlaps(
  existingTasks: PlannerTask[],
  preferredStartHHMM: string,
  durationMinutes: number
): string {
  const occupied = existingTasks
    .filter((t) => Boolean(t.startTime) && !t.completed)
    .map((t) => {
      const start = timeToMinutes(t.startTime!);
      return { start, end: start + Math.max(5, t.plannedMinutes) };
    })
    .sort((a, b) => a.start - b.start);

  const dur = Math.max(5, durationMinutes);
  let candidate = timeToMinutes(preferredStartHHMM);
  const maxStart = 23 * 60 + 55 - dur;

  for (const slot of occupied) {
    if (candidate + dur <= slot.start) break;
    if (candidate < slot.end) {
      candidate = slot.end;
    }
  }

  return minutesToTime(Math.min(candidate, Math.max(0, maxStart)));
}

/**
 * Builds a realistic, non-overlapping daily study schedule from pending tasks,
 * overdue/due revisions, and incomplete chapters, with automatic breaks & rest.
 */
export function generateSmartDailySchedule(params: {
  todayKey: string;
  availableMinutes: number;
  startTimeHHMM: string;
  breakMinutes: number;
  subjects: Subject[];
  chapters: Chapter[];
  tasks: PlannerTask[];
  revisions: RevisionItem[];
  priorityOverrides?: Record<string, TaskPriority>;
}): SuggestedBlock[] {
  const {
    todayKey,
    availableMinutes,
    startTimeHHMM,
    breakMinutes,
    subjects,
    chapters,
    tasks,
    revisions,
    priorityOverrides = {},
  } = params;

  const priorityRank: Record<TaskPriority, number> = { high: 3, medium: 2, low: 1 };
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  type Candidate = {
    id: string;
    kind: 'study' | 'revision';
    title: string;
    subjectId: string;
    chapterId: string | null;
    priority: TaskPriority;
    durationMinutes: number;
    reason: string;
  };

  const candidates: Candidate[] = [];

  // 1. Due / overdue revisions come first
  const dueRevs = revisions
    .filter((r) => r.status === 'pending' && r.scheduledDate <= todayKey)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  for (const rev of dueRevs.slice(0, 4)) {
    const ch = chapters.find((c) => c.id === rev.chapterId);
    const subj = subjectMap.get(rev.subjectId);
    const isOverdue = rev.scheduledDate < todayKey;
    candidates.push({
      id: `rev_${rev.id}`,
      kind: 'revision',
      title: `Revise: ${ch?.name ?? subj?.shortName ?? 'Chapter'}`,
      subjectId: rev.subjectId,
      chapterId: rev.chapterId,
      priority: priorityOverrides[`rev_${rev.id}`] ?? (isOverdue ? 'high' : 'medium'),
      durationMinutes: 30,
      reason: isOverdue ? `Overdue revision (due ${rev.scheduledDate})` : 'Scheduled for today',
    });
  }

  // 2. Pending tasks for today (or without completion)
  const pendingToday = tasks.filter((t) => t.date === todayKey && !t.completed);
  for (const t of pendingToday) {
    candidates.push({
      id: `task_${t.id}`,
      kind: 'study',
      title: t.title,
      subjectId: t.subjectId,
      chapterId: t.chapterId,
      priority: priorityOverrides[`task_${t.id}`] ?? t.priority,
      durationMinutes: Math.min(90, Math.max(15, t.plannedMinutes)),
      reason: t.dueDate ? `Due ${t.dueDate}` : 'Pending task',
    });
  }

  // 3. Incomplete chapters (in progress first, then not started)
  const incompleteChapters = chapters
    .filter((c) => c.status !== 'completed')
    .sort((a, b) => {
      if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
      if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
      return calculateChapterProgress(b) - calculateChapterProgress(a);
    });
  for (const ch of incompleteChapters.slice(0, 8)) {
    if (candidates.some((c) => c.chapterId === ch.id)) continue;
    const pct = calculateChapterProgress(ch);
    candidates.push({
      id: `ch_${ch.id}`,
      kind: 'study',
      title: ch.name,
      subjectId: ch.subjectId,
      chapterId: ch.id,
      priority: priorityOverrides[`ch_${ch.id}`] ?? (ch.status === 'in_progress' ? 'high' : 'low'),
      durationMinutes: 45,
      reason: ch.status === 'in_progress' ? `In progress (${pct}%)` : 'Not started chapter',
    });
  }

  candidates.sort((a, b) => priorityRank[b.priority] - priorityRank[a.priority]);

  // Pack non-overlapping blocks with short breaks and a rest block after ~2 hours
  const schedule: SuggestedBlock[] = [];
  let cursor = timeToMinutes(startTimeHHMM);
  let remaining = Math.max(30, availableMinutes);
  let studySinceRest = 0;

  for (const cand of candidates) {
    if (remaining < 15) break;
    const blockDuration = Math.min(cand.durationMinutes, remaining);
    const subj = subjectMap.get(cand.subjectId);

    schedule.push({
      id: cand.id,
      kind: cand.kind,
      title: cand.title,
      subjectId: cand.subjectId,
      subjectName: subj?.shortName ?? 'General',
      chapterId: cand.chapterId,
      priority: cand.priority,
      startTime: minutesToTime(cursor),
      endTime: minutesToTime(cursor + blockDuration),
      durationMinutes: blockDuration,
      reason: cand.reason,
    });

    cursor += blockDuration;
    remaining -= blockDuration;
    studySinceRest += blockDuration;

    if (remaining >= breakMinutes + 20) {
      if (studySinceRest >= 110) {
        const restMins = Math.min(25, remaining);
        schedule.push({
          id: `rest_${cursor}`,
          kind: 'rest',
          title: 'Rest & Recharge Break',
          subjectId: '',
          subjectName: 'Rest',
          chapterId: null,
          priority: 'low',
          startTime: minutesToTime(cursor),
          endTime: minutesToTime(cursor + restMins),
          durationMinutes: restMins,
          reason: 'Longer rest after sustained focus',
        });
        cursor += restMins;
        remaining -= restMins;
        studySinceRest = 0;
      } else if (breakMinutes >= 5) {
        schedule.push({
          id: `brk_${cursor}`,
          kind: 'break',
          title: 'Short Break',
          subjectId: '',
          subjectName: 'Break',
          chapterId: null,
          priority: 'low',
          startTime: minutesToTime(cursor),
          endTime: minutesToTime(cursor + breakMinutes),
          durationMinutes: breakMinutes,
          reason: 'Hydrate & rest eyes',
        });
        cursor += breakMinutes;
        remaining -= breakMinutes;
      }
    }
  }

  return schedule;
}

export interface RevisionSuggestion {
  chapter: Chapter;
  subject: Subject | undefined;
  daysSinceLast: number | null;
  suggestedInterval: number;
  suggestedDate: string;
  reason: string;
}

/**
 * Recommends next spaced revisions for chapters that have no pending reminder yet.
 */
export function buildRevisionSuggestions(params: {
  todayKey: string;
  chapters: Chapter[];
  subjects: Subject[];
  revisions: RevisionItem[];
  intervals: number[];
}): RevisionSuggestion[] {
  const { todayKey, chapters, subjects, revisions, intervals } = params;
  const sortedIntervals = [...intervals].filter((n) => n >= 1).sort((a, b) => a - b);
  const fallbackIntervals = sortedIntervals.length > 0 ? sortedIntervals : [1, 3, 7, 14, 30];
  const pendingChapterIds = new Set(revisions.filter((r) => r.status === 'pending').map((r) => r.chapterId));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const suggestions: RevisionSuggestion[] = [];
  for (const ch of chapters) {
    if (pendingChapterIds.has(ch.id)) continue;
    const pct = calculateChapterProgress(ch);
    if (pct === 0 && ch.revisionDates.length === 0) continue;

    const sortedDates = [...ch.revisionDates].sort();
    const lastDate = sortedDates[sortedDates.length - 1] ?? null;
    const nextIdx = Math.min(sortedDates.length, fallbackIntervals.length - 1);
    const suggestedInterval = fallbackIntervals[nextIdx];

    let daysSinceLast: number | null = null;
    if (lastDate) {
      const diffMs =
        new Date(todayKey + 'T00:00:00').getTime() - new Date(lastDate + 'T00:00:00').getTime();
      daysSinceLast = Math.max(0, Math.round(diffMs / 86400000));
    }

    const reason =
      lastDate === null
        ? `Progress at ${pct}% — no revision logged yet`
        : daysSinceLast! >= suggestedInterval
          ? `Last revised ${daysSinceLast}d ago (interval ${suggestedInterval}d)`
          : `Next spaced interval after ${sortedDates.length} revision(s)`;

    const suggestedDate =
      daysSinceLast !== null && daysSinceLast >= suggestedInterval
        ? todayKey
        : shiftDateKey(todayKey, suggestedInterval);

    suggestions.push({
      chapter: ch,
      subject: subjectMap.get(ch.subjectId),
      daysSinceLast,
      suggestedInterval,
      suggestedDate,
      reason,
    });
  }

  return suggestions
    .sort((a, b) => {
      if (a.suggestedDate !== b.suggestedDate) return a.suggestedDate.localeCompare(b.suggestedDate);
      return (b.daysSinceLast ?? 999) - (a.daysSinceLast ?? 999);
    })
    .slice(0, 12);
}

export interface SubjectInsight {
  subject: Subject;
  totalSeconds: number;
  recent7dSeconds: number;
  completedChapters: number;
  totalChapters: number;
  avgProgress: number;
  practiceDone: number;
  pyqDone: number;
  neglected: boolean;
}

export function buildPerformanceInsights(params: {
  todayKey: string;
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  liveSessions?: StudySession[];
  tasks: PlannerTask[];
}): {
  subjectInsights: SubjectInsight[];
  neglectedSubjects: SubjectInsight[];
  incompleteChapters: Chapter[];
  plannedVsActual7d: { plannedMinutes: number; actualMinutes: number };
  weeklyReportText: string;
} {
  const { todayKey, subjects, chapters, tasks } = params;
  const sessions = mergeSavedAndLiveSessions(params.sessions, params.liveSessions);
  const weekAgoKey = shiftDateKey(todayKey, -6);

  const subjectInsights: SubjectInsight[] = subjects.map((subj) => {
    const subjChapters = chapters.filter((c) => c.subjectId === subj.id);
    const subjSessions = sessions.filter((s) => s.subjectId === subj.id);
    const totalSeconds = subjSessions.reduce((a, s) => a + s.durationSeconds, 0);
    const recent7dSeconds = subjSessions
      .filter((s) => s.date >= weekAgoKey && s.date <= todayKey)
      .reduce((a, s) => a + s.durationSeconds, 0);
    const completedChapters = subjChapters.filter((c) => c.status === 'completed').length;
    const avgProgress =
      subjChapters.length > 0
        ? Math.round(subjChapters.reduce((a, c) => a + calculateChapterProgress(c), 0) / subjChapters.length)
        : 0;
    const practiceDone = subjChapters.filter((c) => c.practiceDone).length;
    const pyqDone = subjChapters.filter((c) => c.pyqDone).length;
    const neglected = recent7dSeconds < 1800 && subjChapters.length > completedChapters;

    return {
      subject: subj,
      totalSeconds,
      recent7dSeconds,
      completedChapters,
      totalChapters: subjChapters.length,
      avgProgress,
      practiceDone,
      pyqDone,
      neglected,
    };
  });

  const neglectedSubjects = subjectInsights.filter((s) => s.neglected);
  const incompleteChapters = chapters.filter((c) => c.status !== 'completed');

  const plannedMinutes = tasks
    .filter((t) => t.date >= weekAgoKey && t.date <= todayKey)
    .reduce((a, t) => a + t.plannedMinutes, 0);
  const actualSeconds7d = sessions
    .filter((s) => s.date >= weekAgoKey && s.date <= todayKey)
    .reduce((a, s) => a + s.durationSeconds, 0);
  const actualMinutes = Math.round(actualSeconds7d / 60);

  const lines = [
    `STUDY OS 2027 — Weekly Progress Report (${weekAgoKey} to ${todayKey})`,
    `Actual Study Time: ${formatDuration(actualSeconds7d)} (${actualMinutes} min)`,
    `Planned Task Time: ${formatDuration(plannedMinutes * 60)} (${plannedMinutes} min)`,
    '',
    'Subject Breakdown (Last 7 days):',
    ...subjectInsights.map(
      (i) =>
        `- ${i.subject.shortName}: ${formatDuration(i.recent7dSeconds)} | ${i.completedChapters}/${i.totalChapters} chapters completed | Practice ${i.practiceDone}/${i.totalChapters} | PYQ ${i.pyqDone}/${i.totalChapters}`
    ),
    '',
    neglectedSubjects.length > 0
      ? `Subjects needing attention: ${neglectedSubjects.map((s) => s.subject.shortName).join(', ')}`
      : 'All subjects received focused study time this week.',
  ];

  return {
    subjectInsights,
    neglectedSubjects,
    incompleteChapters,
    plannedVsActual7d: { plannedMinutes, actualMinutes },
    weeklyReportText: lines.join('\n'),
  };
}
