import { computeExamCountdown, type ExamCountdownSnapshot } from './academicProfile';
import { calculateChapterProgress, shiftDateKey } from './dateUtils';
import { minutesToTime, shiftBlockAvoidingOverlaps, timeToMinutes } from './planningEngine';
import type {
  Chapter,
  ExamCategory,
  ExamEvent,
  PlannerTask,
  RevisionItem,
  Subject,
  TaskPriority,
} from '../types/study';

export const EXAM_CATEGORIES: Array<{
  id: ExamCategory;
  label: string;
  shortLabel: string;
  color: string;
}> = [
  { id: 'board', label: 'Board Examination', shortLabel: 'Board', color: '#315EEA' },
  { id: 'pre_board', label: 'Pre-Board Exam', shortLabel: 'Pre-Board', color: '#8051C9' },
  { id: 'school', label: 'School Examination', shortLabel: 'School', color: '#078C99' },
  { id: 'unit_test', label: 'Unit Test', shortLabel: 'Unit Test', color: '#D97716' },
  { id: 'practical', label: 'Practical Exam', shortLabel: 'Practical', color: '#159653' },
  { id: 'custom', label: 'Custom Exam', shortLabel: 'Custom', color: '#C13D7C' },
];

export function getExamCategoryMeta(category?: ExamCategory) {
  return EXAM_CATEGORIES.find((c) => c.id === category) ?? EXAM_CATEGORIES[5];
}

/**
 * DST-safe whole-calendar-day difference between two YYYY-MM-DD local date strings.
 * Uses UTC midnight math so 23h / 25h DST days never shift calendar day counts.
 */
export function getCalendarDaysBetween(fromDateKey: string, toDateKey: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDateKey) || !/^\d{4}-\d{2}-\d{2}$/.test(toDateKey)) {
    return 0;
  }
  const [fy, fm, fd] = fromDateKey.split('-').map(Number);
  const [ty, tm, td] = toDateKey.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86400000);
}

export type ExamLiveStatus = 'upcoming' | 'today' | 'completed';

export function getExamLiveStatus(
  snapshot: ExamCountdownSnapshot,
  examDate: string,
  todayKey: string
): ExamLiveStatus {
  if (!snapshot.valid) return 'upcoming';
  if (examDate === todayKey) {
    return snapshot.totalMs > 0 ? 'today' : 'completed';
  }
  if (snapshot.isPast || examDate < todayKey) return 'completed';
  return 'upcoming';
}

export interface ExamUrgencyInfo {
  phaseLabel: string;
  level: 'strategic' | 'momentum' | 'intensive' | 'critical' | 'today' | 'completed';
  color: string;
  description: string;
}

export function getExamUrgency(
  snapshot: ExamCountdownSnapshot,
  status: ExamLiveStatus
): ExamUrgencyInfo {
  if (status === 'completed') {
    return {
      phaseLabel: 'Completed',
      level: 'completed',
      color: '#159653',
      description: 'Scheduled examination window has finished',
    };
  }
  if (status === 'today') {
    return {
      phaseLabel: 'Exam Day',
      level: 'today',
      color: '#D97716',
      description: 'Happening today — stay calm and review key formulas only',
    };
  }
  if (snapshot.days <= 7) {
    return {
      phaseLabel: 'Final Sprint',
      level: 'critical',
      color: '#DC2626',
      description: `${snapshot.days}d remaining — prioritize high-weightage revision & past papers`,
    };
  }
  if (snapshot.days <= 21) {
    return {
      phaseLabel: 'Intensive Phase',
      level: 'intensive',
      color: '#D97716',
      description: `${snapshot.days}d remaining — close incomplete chapters and schedule spaced recall`,
    };
  }
  if (snapshot.days <= 60) {
    return {
      phaseLabel: 'Momentum Phase',
      level: 'momentum',
      color: '#315EEA',
      description: `${snapshot.days}d remaining — steady chapter completion & timed practice`,
    };
  }
  return {
    phaseLabel: 'Strategic Horizon',
    level: 'strategic',
    color: '#078C99',
    description: `${snapshot.days}d remaining — build deep conceptual mastery chapter by chapter`,
  };
}

/**
 * Computes percentage of countdown window elapsed from originTimestamp to targetTimestamp.
 * Never fabricates arbitrary progress when dates are invalid.
 */
export function computeElapsedTimelinePct(params: {
  snapshot: ExamCountdownSnapshot;
  originTimestamp: number;
  nowMs: number;
}): { pct: number; windowDays: number } {
  const { snapshot, originTimestamp, nowMs } = params;
  if (!snapshot.valid || snapshot.targetTimestamp <= 0) {
    return { pct: 0, windowDays: 0 };
  }
  if (nowMs >= snapshot.targetTimestamp) {
    const days = Math.max(1, Math.round((snapshot.targetTimestamp - originTimestamp) / 86400000));
    return { pct: 100, windowDays: days };
  }

  // If the exam was logged very recently relative to target, anchor a realistic 90-day prep window only if origin >= target
  const safeOrigin =
    originTimestamp < snapshot.targetTimestamp
      ? originTimestamp
      : snapshot.targetTimestamp - 90 * 86400000;
  const totalWindow = Math.max(86400000, snapshot.targetTimestamp - safeOrigin);
  const elapsed = Math.max(0, Math.min(totalWindow, nowMs - safeOrigin));
  return {
    pct: Math.round((elapsed / totalWindow) * 100),
    windowDays: Math.max(1, Math.round(totalWindow / 86400000)),
  };
}

export interface ExamPreparationMetrics {
  scopedChapters: Chapter[];
  totalChapters: number;
  completedChapters: number;
  inProgressChapters: number;
  remainingChapters: number;
  syllabusPct: number;
  checklistAvgPct: number;
  revisedChapters: number;
  revisionPct: number;
  statusLabel: 'Completed' | 'On Track' | 'Needs Focus' | 'At Risk' | 'No Syllabus';
  statusTone: 'green' | 'blue' | 'amber' | 'rose' | 'neutral';
}

export function computeExamPreparationMetrics(params: {
  subjectId: string | null;
  syllabusChapterIds?: string[];
  chapters: Chapter[];
  revisions: RevisionItem[];
  daysRemaining: number;
  isCompletedExam: boolean;
}): ExamPreparationMetrics {
  const { subjectId, syllabusChapterIds, chapters, revisions, daysRemaining, isCompletedExam } = params;

  const scopedChapters =
    syllabusChapterIds && syllabusChapterIds.length > 0
      ? chapters.filter((c) => syllabusChapterIds.includes(c.id))
      : subjectId
        ? chapters.filter((c) => c.subjectId === subjectId)
        : chapters;

  const totalChapters = scopedChapters.length;
  if (totalChapters === 0) {
    return {
      scopedChapters: [],
      totalChapters: 0,
      completedChapters: 0,
      inProgressChapters: 0,
      remainingChapters: 0,
      syllabusPct: 0,
      checklistAvgPct: 0,
      revisedChapters: 0,
      revisionPct: 0,
      statusLabel: isCompletedExam ? 'Completed' : 'No Syllabus',
      statusTone: isCompletedExam ? 'green' : 'neutral',
    };
  }

  const completedRevChapterIds = new Set(
    revisions.filter((r) => r.status === 'completed').map((r) => r.chapterId)
  );

  const completedChapters = scopedChapters.filter((c) => c.status === 'completed').length;
  const inProgressChapters = scopedChapters.filter((c) => c.status === 'in_progress').length;
  const remainingChapters = Math.max(0, totalChapters - completedChapters);
  const syllabusPct = Math.round((completedChapters / totalChapters) * 100);
  const checklistAvgPct = Math.round(
    scopedChapters.reduce((sum, c) => sum + calculateChapterProgress(c), 0) / totalChapters
  );
  const revisedChapters = scopedChapters.filter(
    (c) => (c.revisionDates?.length ?? 0) > 0 || completedRevChapterIds.has(c.id)
  ).length;
  const revisionPct = Math.round((revisedChapters / totalChapters) * 100);

  let statusLabel: ExamPreparationMetrics['statusLabel'] = 'On Track';
  let statusTone: ExamPreparationMetrics['statusTone'] = 'blue';

  if (isCompletedExam) {
    statusLabel = 'Completed';
    statusTone = 'green';
  } else if (syllabusPct >= 85 && revisionPct >= 60) {
    statusLabel = 'On Track';
    statusTone = 'green';
  } else if (daysRemaining <= 10 && syllabusPct < 70) {
    statusLabel = 'At Risk';
    statusTone = 'rose';
  } else if (daysRemaining <= 25 && syllabusPct < 55) {
    statusLabel = 'Needs Focus';
    statusTone = 'amber';
  } else if (syllabusPct >= 50) {
    statusLabel = 'On Track';
    statusTone = 'blue';
  } else {
    statusLabel = 'Needs Focus';
    statusTone = 'amber';
  }

  return {
    scopedChapters,
    totalChapters,
    completedChapters,
    inProgressChapters,
    remainingChapters,
    syllabusPct,
    checklistAvgPct,
    revisedChapters,
    revisionPct,
    statusLabel,
    statusTone,
  };
}

export interface ProposedExamTask {
  key: string;
  date: string;
  startTime: string;
  endTime: string;
  plannedMinutes: number;
  title: string;
  subjectId: string;
  subjectShortName: string;
  subjectColor: string;
  chapterId: string | null;
  chapterName: string;
  priority: TaskPriority;
  kind: 'study' | 'revision';
  reason: string;
}

/**
 * Generates non-overlapping, confirmation-gated Study Planner tasks tailored to an exam
 * using real remaining chapters, unrevised chapters, and existing scheduled PlannerTasks.
 */
export function buildExamStudyPlan(params: {
  examTitle: string;
  examDate: string;
  subjectId: string | null;
  syllabusChapterIds?: string[];
  todayKey: string;
  subjects: Subject[];
  chapters: Chapter[];
  revisions: RevisionItem[];
  existingTasks: PlannerTask[];
  horizonDays: number;
  maxBlocksPerDay: number;
  blockMinutes: number;
  preferredStartHHMM: string;
}): ProposedExamTask[] {
  const {
    examTitle,
    examDate,
    subjectId,
    syllabusChapterIds,
    todayKey,
    subjects,
    chapters,
    revisions,
    existingTasks,
    horizonDays,
    maxBlocksPerDay,
    blockMinutes,
    preferredStartHHMM,
  } = params;

  const daysUntilExam = getCalendarDaysBetween(todayKey, examDate);
  if (daysUntilExam < 0) return [];

  const availableDays =
    daysUntilExam === 0
      ? 1
      : Math.min(Math.max(1, horizonDays), daysUntilExam);

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const scopedChapters =
    syllabusChapterIds && syllabusChapterIds.length > 0
      ? chapters.filter((c) => syllabusChapterIds.includes(c.id))
      : subjectId
        ? chapters.filter((c) => c.subjectId === subjectId)
        : chapters;

  const completedRevChapterIds = new Set(
    revisions.filter((r) => r.status === 'completed').map((r) => r.chapterId)
  );
  const pendingRevChapterIds = new Set(
    revisions.filter((r) => r.status === 'pending').map((r) => r.chapterId)
  );

  // Build prioritized candidate list strictly from real incomplete/unrevised chapters
  type Candidate = {
    chapter: Chapter;
    kind: 'study' | 'revision';
    priority: TaskPriority;
    title: string;
    reason: string;
  };

  const candidates: Candidate[] = [];

  const incomplete = scopedChapters
    .filter((c) => c.status !== 'completed')
    .sort((a, b) => {
      if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
      if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
      return calculateChapterProgress(b) - calculateChapterProgress(a) || a.order - b.order;
    });

  for (const ch of incomplete) {
    const pct = calculateChapterProgress(ch);
    candidates.push({
      chapter: ch,
      kind: 'study',
      priority: daysUntilExam <= 10 || ch.status === 'in_progress' ? 'high' : 'medium',
      title: `Complete: ${ch.name}`,
      reason:
        ch.status === 'in_progress'
          ? `In progress (${pct}% checklist done) before ${examTitle}`
          : `Not started yet · target for ${examTitle}`,
    });
  }

  // Add revision sessions for completed or partially done chapters needing revision
  const needRevision = scopedChapters
    .filter(
      (c) =>
        (c.status === 'completed' || calculateChapterProgress(c) >= 40) &&
        ((c.revisionDates?.length ?? 0) === 0 || pendingRevChapterIds.has(c.id)) &&
        !completedRevChapterIds.has(c.id)
    )
    .sort((a, b) => a.order - b.order);

  for (const ch of needRevision) {
    if (candidates.some((c) => c.chapter.id === ch.id && c.kind === 'study')) continue;
    candidates.push({
      chapter: ch,
      kind: 'revision',
      priority: daysUntilExam <= 14 ? 'high' : 'medium',
      title: `Revise: ${ch.name}`,
      reason: pendingRevChapterIds.has(ch.id)
        ? 'Pending revision milestone due before exam'
        : 'No revision cycle logged yet',
    });
  }

  if (candidates.length === 0) return [];

  // Track simulated existing tasks per date so added suggestions never overlap each other OR real saved tasks
  const dayTasksMap = new Map<string, PlannerTask[]>();
  const getTasksForDate = (dateKey: string): PlannerTask[] => {
    if (!dayTasksMap.has(dateKey)) {
      dayTasksMap.set(
        dateKey,
        existingTasks.filter((t) => t.date === dateKey)
      );
    }
    return dayTasksMap.get(dateKey)!;
  };

  const proposed: ProposedExamTask[] = [];
  const safeMaxPerDay = Math.max(1, Math.min(4, maxBlocksPerDay));
  const safeDuration = Math.max(20, Math.min(120, blockMinutes));

  let candidateIdx = 0;
  for (let d = 0; d < availableDays && candidateIdx < candidates.length; d++) {
    const dateKey = shiftDateKey(todayKey, d);
    const dayExisting = getTasksForDate(dateKey);

    let scheduledToday = 0;
    let attempts = 0;
    while (scheduledToday < safeMaxPerDay && candidateIdx < candidates.length && attempts < candidates.length * 2) {
      const cand = candidates[candidateIdx];
      candidateIdx += 1;
      attempts += 1;

      // Prevent duplicate uncompleted task for same chapter/title on the same date
      const alreadyPlanned = dayExisting.some(
        (t) =>
          !t.completed &&
          ((t.chapterId && t.chapterId === cand.chapter.id) ||
            t.title.toLowerCase() === cand.title.toLowerCase())
      );
      if (alreadyPlanned) continue;

      const startTime = shiftBlockAvoidingOverlaps(dayExisting, preferredStartHHMM, safeDuration);
      const startMin = timeToMinutes(startTime);
      const endMin = Math.min(23 * 60 + 55, startMin + safeDuration);
      if (endMin - startMin < 15) break;

      const subj = subjectMap.get(cand.chapter.subjectId);
      const syntheticTask: PlannerTask = {
        id: `preview_${dateKey}_${cand.chapter.id}`,
        date: dateKey,
        startTime,
        title: cand.title,
        subjectId: cand.chapter.subjectId,
        chapterId: cand.chapter.id,
        priority: cand.priority,
        plannedMinutes: safeDuration,
        completed: false,
        completedAt: null,
        createdAt: 0,
      };
      dayExisting.push(syntheticTask);

      proposed.push({
        key: `${dateKey}_${cand.chapter.id}_${cand.kind}`,
        date: dateKey,
        startTime,
        endTime: minutesToTime(endMin),
        plannedMinutes: safeDuration,
        title: cand.title,
        subjectId: cand.chapter.subjectId,
        subjectShortName: subj?.shortName ?? 'Subject',
        subjectColor: subj?.color ?? '#315EEA',
        chapterId: cand.chapter.id,
        chapterName: cand.chapter.name,
        priority: cand.priority,
        kind: cand.kind,
        reason: cand.reason,
      });

      scheduledToday += 1;
    }
  }

  return proposed;
}

export function formatTargetLocalDateTime(
  examDate: string,
  examTime = '10:30'
): { dateText: string; timeText: string; timezoneName: string } {
  const snap = computeExamCountdown(examDate, examTime, Date.now());
  const timezoneName = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Time';
  if (!snap.valid) {
    return { dateText: examDate || 'Not set', timeText: examTime, timezoneName };
  }
  const dt = new Date(snap.targetTimestamp);
  return {
    dateText: dt.toLocaleDateString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    timeText: dt.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
    timezoneName,
  };
}

export interface UnifiedExamRecord {
  id: string;
  source: 'profile' | 'custom';
  title: string;
  category: ExamCategory;
  subjectId: string | null;
  date: string;
  time: string;
  isPrimary: boolean;
  syllabusChapterIds?: string[];
  targetMarks?: number;
  maxMarks?: number;
  notes: string;
  createdAt: number;
  rawExam?: ExamEvent;
}
