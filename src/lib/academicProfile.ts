import { calculateChapterProgress } from './dateUtils';
import type { Chapter, RevisionItem, StudentProfile, Subject } from '../types/study';

export const PRIMARY_PROFILE_ID = 'primary_student' as const;

export function createDefaultStudentProfile(
  overrides?: Partial<StudentProfile>
): StudentProfile {
  const now = Date.now();
  return {
    id: PRIMARY_PROFILE_ID,
    studentName: '',
    academicSession: '2026–27',
    className: 'Class 10',
    board: 'CBSE',
    schoolName: '',
    sectionOrRoll: '',
    enrolledSubjectIds: [
      'subj_math_041',
      'subj_science_086',
      'subj_sst_087',
      'subj_english_184',
      'subj_hindi_002',
      'subj_it_402',
    ],
    examName: 'CBSE Class 10 Board Examinations 2027',
    examDate: '2027-02-15',
    examTime: '10:30',
    targetPercentage: 95,
    dailyGoalMinutes: 240,
    preferredStudyTime: 'evening',
    studyPreferences: '',
    studyGoals: '',
    setupCompleted: false,
    privacyLockEnabled: false,
    privacyPinHash: null,
    privacyPinSalt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export interface ExamCountdownSnapshot {
  valid: boolean;
  isPast: boolean;
  isToday: boolean;
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  targetTimestamp: number;
}

export function computeExamCountdown(
  examDate: string,
  examTime = '10:30',
  nowMs = Date.now()
): ExamCountdownSnapshot {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    return {
      valid: false,
      isPast: false,
      isToday: false,
      totalMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      targetTimestamp: 0,
    };
  }

  const [y, m, d] = examDate.split('-').map(Number);
  const [hh, mm] = (examTime && /^\d{2}:\d{2}$/.test(examTime) ? examTime : '10:30')
    .split(':')
    .map(Number);

  const target = new Date(y, m - 1, d, hh, mm, 0, 0);
  const targetTimestamp = target.getTime();
  if (!Number.isFinite(targetTimestamp)) {
    return {
      valid: false,
      isPast: false,
      isToday: false,
      totalMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      targetTimestamp: 0,
    };
  }

  const nowDate = new Date(nowMs);
  const isToday =
    nowDate.getFullYear() === y &&
    nowDate.getMonth() === m - 1 &&
    nowDate.getDate() === d;

  const diffMs = targetTimestamp - nowMs;
  if (diffMs <= 0) {
    return {
      valid: true,
      isPast: !isToday,
      isToday,
      totalMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      targetTimestamp,
    };
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    valid: true,
    isPast: false,
    isToday,
    totalMs: diffMs,
    days,
    hours,
    minutes,
    seconds,
    targetTimestamp,
  };
}

export interface SubjectSyllabusMemory {
  subject: Subject;
  totalChapters: number;
  completedChapters: number;
  inProgressChapters: number;
  remainingChapters: number;
  /** Distinct chapters with at least one completed revision date or completed revision record */
  revisionCompleted: number;
  /** Pending scheduled revision reminders for this subject (or remaining chapters awaiting revision) */
  revisionPending: number;
  /** Percentage of chapters explicitly marked completed (0–100) */
  completionPct: number;
  /** Percentage of chapters revised at least once (0–100), kept separate from chapter completion */
  revisionCompletionPct: number;
  /** Average checklist progress across chapters (0–100) */
  checklistAvgPct: number;
}

export interface ChapterMemoryEntry {
  chapter: Chapter;
  subject: Subject | undefined;
  checklistPct: number;
  updatedAt: number;
}

export interface OverallSyllabusMemory {
  totalChapters: number;
  completedChapters: number;
  inProgressChapters: number;
  remainingChapters: number;
  revisionCompleted: number;
  revisionPending: number;
  completionPct: number;
  /** Separate percentage tracking chapters revised at least once */
  revisionCompletionPct: number;
  checklistAvgPct: number;
  duplicateChapterIdsRemoved: number;
  subjects: SubjectSyllabusMemory[];
  /** Subjects ranked best-to-lowest by chapter completion %, then checklist %, then revision % */
  subjectRanking: Array<SubjectSyllabusMemory & { rank: number }>;
  recentlyCompletedChapters: ChapterMemoryEntry[];
  upcomingChapters: ChapterMemoryEntry[];
  lastProgressUpdatedAt: number | null;
}

export function dedupeChaptersById(chapters: Chapter[]): {
  unique: Chapter[];
  duplicatesRemoved: number;
} {
  const seen = new Map<string, Chapter>();
  let duplicatesRemoved = 0;
  for (const ch of chapters) {
    const prev = seen.get(ch.id);
    if (!prev) {
      seen.set(ch.id, ch);
    } else {
      duplicatesRemoved += 1;
      if ((ch.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
        seen.set(ch.id, ch);
      }
    }
  }
  return { unique: Array.from(seen.values()), duplicatesRemoved };
}

/**
 * Computes exact permanent syllabus memory from saved IndexedDB records.
 * Chapters are ONLY counted completed when ch.status === 'completed'.
 * Never mutates or auto-completes chapters.
 */
export function computeSyllabusMemory(
  subjects: Subject[],
  rawChapters: Chapter[],
  revisions: RevisionItem[]
): OverallSyllabusMemory {
  const { unique: chapters, duplicatesRemoved } = dedupeChaptersById(rawChapters);

  const completedRevChapterIds = new Set<string>();
  const pendingRevBySubject = new Map<string, number>();

  for (const rev of revisions) {
    if (rev.status === 'completed') {
      completedRevChapterIds.add(rev.chapterId);
    } else {
      pendingRevBySubject.set(rev.subjectId, (pendingRevBySubject.get(rev.subjectId) ?? 0) + 1);
    }
  }

  let totalChapters = 0;
  let completedChapters = 0;
  let inProgressChapters = 0;
  let revisionCompleted = 0;
  let revisionPending = 0;
  let checklistSum = 0;

  const subjectRows: SubjectSyllabusMemory[] = subjects.map((subject) => {
    const chs = chapters.filter((c) => c.subjectId === subject.id);
    const total = chs.length;
    const completed = chs.filter((c) => c.status === 'completed').length;
    const inProgress = chs.filter((c) => c.status === 'in_progress').length;
    const remaining = Math.max(0, total - completed);

    const revDone = chs.filter(
      (c) => (c.revisionDates?.length ?? 0) > 0 || completedRevChapterIds.has(c.id)
    ).length;

    const scheduledPending = pendingRevBySubject.get(subject.id) ?? 0;
    const unrevisedChapters = Math.max(0, total - revDone);
    const revPending = Math.max(scheduledPending, unrevisedChapters);

    const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;
    const revisionCompletionPct = total > 0 ? Math.round((revDone / total) * 100) : 0;
    const checklistAvgPct =
      total > 0
        ? Math.round(chs.reduce((acc, c) => acc + calculateChapterProgress(c), 0) / total)
        : 0;

    totalChapters += total;
    completedChapters += completed;
    inProgressChapters += inProgress;
    revisionCompleted += revDone;
    revisionPending += revPending;
    checklistSum += chs.reduce((acc, c) => acc + calculateChapterProgress(c), 0);

    return {
      subject,
      totalChapters: total,
      completedChapters: completed,
      inProgressChapters: inProgress,
      remainingChapters: remaining,
      revisionCompleted: revDone,
      revisionPending: revPending,
      completionPct,
      revisionCompletionPct,
      checklistAvgPct,
    };
  });

  const remainingChapters = Math.max(0, totalChapters - completedChapters);
  const completionPct =
    totalChapters > 0 ? Math.round((completedChapters / totalChapters) * 100) : 0;
  const revisionCompletionPct =
    totalChapters > 0 ? Math.round((revisionCompleted / totalChapters) * 100) : 0;
  const checklistAvgPct = totalChapters > 0 ? Math.round(checklistSum / totalChapters) : 0;

  const subjectRanking = [...subjectRows]
    .sort((a, b) => {
      if (b.completionPct !== a.completionPct) return b.completionPct - a.completionPct;
      if (b.checklistAvgPct !== a.checklistAvgPct) return b.checklistAvgPct - a.checklistAvgPct;
      if (b.revisionCompletionPct !== a.revisionCompletionPct) {
        return b.revisionCompletionPct - a.revisionCompletionPct;
      }
      return a.subject.order - b.subject.order;
    })
    .map((row, idx) => ({ ...row, rank: idx + 1 }));

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const recentlyCompletedChapters: ChapterMemoryEntry[] = chapters
    .filter((c) => c.status === 'completed')
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))
    .slice(0, 6)
    .map((chapter) => ({
      chapter,
      subject: subjectMap.get(chapter.subjectId),
      checklistPct: calculateChapterProgress(chapter),
      updatedAt: chapter.updatedAt ?? chapter.createdAt ?? 0,
    }));

  const upcomingChapters: ChapterMemoryEntry[] = chapters
    .filter((c) => c.status !== 'completed')
    .sort((a, b) => {
      if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
      if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
      const pctDiff = calculateChapterProgress(b) - calculateChapterProgress(a);
      if (pctDiff !== 0) return pctDiff;
      const subjOrderA = subjectMap.get(a.subjectId)?.order ?? 99;
      const subjOrderB = subjectMap.get(b.subjectId)?.order ?? 99;
      if (subjOrderA !== subjOrderB) return subjOrderA - subjOrderB;
      return a.order - b.order;
    })
    .slice(0, 6)
    .map((chapter) => ({
      chapter,
      subject: subjectMap.get(chapter.subjectId),
      checklistPct: calculateChapterProgress(chapter),
      updatedAt: chapter.updatedAt ?? chapter.createdAt ?? 0,
    }));

  let lastProgressUpdatedAt: number | null = null;
  for (const ch of chapters) {
    // Consider a chapter as a progress update if it was modified after creation or has progress/status
    const hasProgress =
      ch.status !== 'not_started' ||
      calculateChapterProgress(ch) > 0 ||
      (ch.revisionDates?.length ?? 0) > 0 ||
      (ch.updatedAt ?? 0) > (ch.createdAt ?? 0);
    if (hasProgress && (ch.updatedAt ?? 0) > (lastProgressUpdatedAt ?? 0)) {
      lastProgressUpdatedAt = ch.updatedAt ?? 0;
    }
  }
  for (const rev of revisions) {
    if (rev.status === 'completed' && rev.completedAt && rev.completedAt > (lastProgressUpdatedAt ?? 0)) {
      lastProgressUpdatedAt = rev.completedAt;
    }
  }

  return {
    totalChapters,
    completedChapters,
    inProgressChapters,
    remainingChapters,
    revisionCompleted,
    revisionPending,
    completionPct,
    revisionCompletionPct,
    checklistAvgPct,
    duplicateChapterIdsRemoved: duplicatesRemoved,
    subjects: subjectRows,
    subjectRanking,
    recentlyCompletedChapters,
    upcomingChapters,
    lastProgressUpdatedAt,
  };
}

export function generateSaltHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPrivacyPin(pin: string, saltHex: string): Promise<string> {
  const data = new TextEncoder().encode(`${saltHex}:${pin}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyPrivacyPin(
  pin: string,
  expectedHash: string | null,
  saltHex: string | null
): Promise<boolean> {
  if (!expectedHash || !saltHex) return false;
  const actual = await hashPrivacyPin(pin, saltHex);
  return actual === expectedHash;
}
