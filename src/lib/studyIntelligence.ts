import { db } from '../db/database';
import type {
  ArenaAttemptRecord,
  ArenaQuestion,
  Chapter,
  DailyGoal,
  ExamEvent,
  MistakeEntry,
  MockTestAttemptRecord,
  PlannerTask,
  RevisionItem,
  StudySession,
  Subject,
  TaskPriority,
  TestResult,
  WeeklyIntelligenceReport,
} from '../types/study';
import {
  calculateChapterProgress,
  createId,
  getLocalDateKey,
  shiftDateKey,
} from './dateUtils';
import { getCalendarDaysBetween } from './examIntelligence';
import { minutesToTime, shiftBlockAvoidingOverlaps, timeToMinutes } from './planningEngine';

export interface WeakTopicFinding {
  id: string;
  subjectId: string;
  subjectName: string;
  chapterId?: string;
  chapterName?: string;
  topic: string;
  severityScore: number; // higher = needs priority attention
  reason: string;
  source: 'test' | 'practice' | 'mistake' | 'chapter_gap' | 'neglected';
}

export interface MistakeHotspot {
  id: string;
  subjectId: string;
  subjectName: string;
  topic: string;
  count: number;
  unresolvedCount: number;
  topCategory: string;
  latestNote: string;
}

export interface DueRevisionInsight {
  revision: RevisionItem;
  subjectName: string;
  chapterName: string;
  isOverdue: boolean;
  daysOverdue: number;
  recallPrompt: string;
}

export interface StudyAnalysisReport {
  generatedAt: number;
  todayKey: string;
  todayMinutes: number;
  dailyTargetMinutes: number;
  weeklyMinutes: number;
  prevWeekMinutes: number;
  weeklyDeltaPct: number | null; // null if previous week had 0 minutes (never fabricate % growth)
  activeDaysThisWeek: number;
  chaptersCompletedTotal: number;
  chaptersTotal: number;
  pendingTasksCount: number;
  overdueTasksCount: number;
  dueRevisionsCount: number;
  overdueRevisionsCount: number;
  unresolvedMistakesCount: number;
  practiceAccuracyPct: number | null;
  subjectMinutes7d: Array<{ subjectId: string; subjectName: string; minutes: number }>;
  weakTopics: WeakTopicFinding[];
  repeatedMistakes: MistakeHotspot[];
  dueRevisions: DueRevisionInsight[];
  unfinishedTasks: PlannerTask[];
  neglectedSubjects: Array<{ subjectId: string; subjectName: string; daysSinceStudy: number | null }>;
  improvingAreas: string[];
  upcomingExams: Array<{ exam: ExamEvent; subjectName: string; daysRemaining: number }>;
  lastMockSummary: string | null;
  hasAnyStudyData: boolean;
}

export interface StudyDatasetInput {
  todayKey?: string;
  dailyTargetMinutes?: number;
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  tasks: PlannerTask[];
  revisions: RevisionItem[];
  testResults: TestResult[];
  mistakes: MistakeEntry[];
  arenaAttempts: ArenaAttemptRecord[];
  arenaQuestions?: ArenaQuestion[];
  mockAttempts: MockTestAttemptRecord[];
  exams: ExamEvent[];
  dailyGoal?: DailyGoal | null;
}

/**
 * Pure deterministic study intelligence analyzer grounded strictly in real saved records.
 * Never fabricates marks, study hours, or historical progress.
 */
export function analyzeStudyIntelligence(input: StudyDatasetInput): StudyAnalysisReport {
  const todayKey = input.todayKey ?? getLocalDateKey();
  const weekStartKey = shiftDateKey(todayKey, -6);
  const prevWeekStartKey = shiftDateKey(todayKey, -13);
  const prevWeekEndKey = shiftDateKey(todayKey, -7);

  const subjectMap = new Map(input.subjects.map((s) => [s.id, s]));
  const chapterMap = new Map(input.chapters.map((c) => [c.id, c]));

  let todaySeconds = 0;
  let weeklySeconds = 0;
  let prevWeekSeconds = 0;
  const activeWeekDates = new Set<string>();
  const subjectSecs7d = new Map<string, number>();
  const subjectLastDate = new Map<string, string>();

  for (const sess of input.sessions) {
    const secs = Number.isFinite(sess.durationSeconds) ? Math.max(0, sess.durationSeconds) : 0;
    if (secs <= 0 || !sess.date) continue;

    if (sess.date === todayKey) {
      todaySeconds += secs;
    }
    if (sess.date >= weekStartKey && sess.date <= todayKey) {
      weeklySeconds += secs;
      activeWeekDates.add(sess.date);
      subjectSecs7d.set(sess.subjectId, (subjectSecs7d.get(sess.subjectId) ?? 0) + secs);
    } else if (sess.date >= prevWeekStartKey && sess.date <= prevWeekEndKey) {
      prevWeekSeconds += secs;
    }

    const prevLatest = subjectLastDate.get(sess.subjectId);
    if (!prevLatest || sess.date > prevLatest) {
      subjectLastDate.set(sess.subjectId, sess.date);
    }
  }

  const todayMinutes = Math.round(todaySeconds / 60);
  const weeklyMinutes = Math.round(weeklySeconds / 60);
  const prevWeekMinutes = Math.round(prevWeekSeconds / 60);
  const dailyTargetMinutes =
    input.dailyGoal?.targetMinutes ?? input.dailyTargetMinutes ?? 240;

  const weeklyDeltaPct =
    prevWeekMinutes > 0
      ? Math.round(((weeklyMinutes - prevWeekMinutes) / prevWeekMinutes) * 100)
      : null;

  const subjectMinutes7d = input.subjects
    .map((s) => ({
      subjectId: s.id,
      subjectName: s.shortName || s.name,
      minutes: Math.round((subjectSecs7d.get(s.id) ?? 0) / 60),
    }))
    .sort((a, b) => b.minutes - a.minutes);

  // Neglected subjects (only report real idle gaps or explicit zero-study subjects)
  const neglectedSubjects = input.subjects
    .map((s) => {
      const lastDate = subjectLastDate.get(s.id) ?? null;
      const daysSince = lastDate ? getCalendarDaysBetween(lastDate, todayKey) : null;
      return {
        subjectId: s.id,
        subjectName: s.shortName || s.name,
        daysSinceStudy: daysSince,
      };
    })
    .filter((entry) => entry.daysSinceStudy === null || entry.daysSinceStudy >= 5)
    .sort((a, b) => (b.daysSinceStudy ?? 999) - (a.daysSinceStudy ?? 999));

  // Unfinished tasks sorted by urgency
  const priorityOrder: Record<TaskPriority, number> = { high: 3, medium: 2, low: 1 };
  const unfinishedTasks = input.tasks
    .filter((t) => !t.completed)
    .sort((a, b) => {
      const aOverdue = a.date < todayKey ? 1 : 0;
      const bOverdue = b.date < todayKey ? 1 : 0;
      if (aOverdue !== bOverdue) return bOverdue - aOverdue;
      if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
        return priorityOrder[b.priority] - priorityOrder[a.priority];
      }
      return a.date.localeCompare(b.date);
    });
  const overdueTasksCount = unfinishedTasks.filter((t) => t.date < todayKey).length;

  // Due & overdue revisions
  const dueRevisions: DueRevisionInsight[] = input.revisions
    .filter((r) => r.status === 'pending' && r.scheduledDate <= todayKey)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    .map((rev) => {
      const subj = subjectMap.get(rev.subjectId);
      const ch = chapterMap.get(rev.chapterId);
      const daysOverdue = Math.max(0, getCalendarDaysBetween(rev.scheduledDate, todayKey));
      const chName = ch?.name ?? 'Selected Chapter';
      const sName = subj?.shortName ?? 'Subject';
      return {
        revision: rev,
        subjectName: sName,
        chapterName: chName,
        isOverdue: rev.scheduledDate < todayKey,
        daysOverdue,
        recallPrompt: `Recall 3 key formulas/definitions from ${chName} (${sName}) without looking at notes.`,
      };
    });
  const overdueRevisionsCount = dueRevisions.filter((r) => r.isOverdue).length;

  // Repeated mistakes grouped by subject + topic
  const mistakeBuckets = new Map<
    string,
    {
      subjectId: string;
      subjectName: string;
      topic: string;
      count: number;
      unresolvedCount: number;
      categories: Map<string, number>;
      latestNote: string;
      latestTs: number;
    }
  >();
  for (const m of input.mistakes) {
    if (m.status === 'resolved') continue;
    const subj = subjectMap.get(m.subjectId);
    const topicLabel = (m.topic || m.questionPrompt || 'Core Concept').trim();
    const key = `${m.subjectId}::${topicLabel.toLowerCase()}`;
    const existing = mistakeBuckets.get(key) ?? {
      subjectId: m.subjectId,
      subjectName: subj?.shortName ?? 'Subject',
      topic: topicLabel,
      count: 0,
      unresolvedCount: 0,
      categories: new Map<string, number>(),
      latestNote: m.correctionNotes || m.whatWentWrong || m.questionPrompt,
      latestTs: 0,
    };
    existing.count += 1;
    existing.unresolvedCount += 1;
    existing.categories.set(m.category, (existing.categories.get(m.category) ?? 0) + 1);
    if (m.createdAt >= existing.latestTs) {
      existing.latestTs = m.createdAt;
      existing.latestNote = m.correctionNotes || m.whatWentWrong || m.questionPrompt;
    }
    mistakeBuckets.set(key, existing);
  }

  const repeatedMistakes: MistakeHotspot[] = Array.from(mistakeBuckets.entries())
    .map(([key, b]) => {
      let topCategory = 'conceptual';
      let topCount = 0;
      for (const [cat, c] of b.categories.entries()) {
        if (c > topCount) {
          topCategory = cat;
          topCount = c;
        }
      }
      return {
        id: key,
        subjectId: b.subjectId,
        subjectName: b.subjectName,
        topic: b.topic,
        count: b.count,
        unresolvedCount: b.unresolvedCount,
        topCategory,
        latestNote: b.latestNote,
      };
    })
    .sort((a, b) => b.count - a.count);

  // Arena accuracy & weak chapters
  const totalArenaAttempts = input.arenaAttempts.length;
  const correctArenaAttempts = input.arenaAttempts.filter((a) => a.isCorrect).length;
  const practiceAccuracyPct =
    totalArenaAttempts > 0 ? Math.round((correctArenaAttempts / totalArenaAttempts) * 100) : null;

  const weakTopics: WeakTopicFinding[] = [];
  const seenWeakKey = new Set<string>();
  const addWeak = (finding: WeakTopicFinding) => {
    const k = `${finding.subjectId}::${(finding.chapterId ?? finding.topic).toLowerCase()}`;
    if (seenWeakKey.has(k)) return;
    seenWeakKey.add(k);
    weakTopics.push(finding);
  };

  // 1) Low recent test marks (< 65%)
  const sortedTests = [...input.testResults].sort((a, b) => b.date.localeCompare(a.date));
  for (const t of sortedTests.slice(0, 12)) {
    if (!t.maxMarks || t.maxMarks <= 0) continue;
    const pct = Math.round((t.marksObtained / t.maxMarks) * 100);
    if (pct < 65) {
      const subj = subjectMap.get(t.subjectId);
      const ch = t.chapterId ? chapterMap.get(t.chapterId) : undefined;
      addWeak({
        id: `test_${t.id}`,
        subjectId: t.subjectId,
        subjectName: subj?.shortName ?? 'Subject',
        chapterId: ch?.id,
        chapterName: ch?.name,
        topic: ch?.name ?? t.title,
        severityScore: 95 - pct,
        reason: `Test score ${t.marksObtained}/${t.maxMarks} (${pct}%) on ${t.date}`,
        source: 'test',
      });
    }
  }

  // 2) Repeated unresolved mistakes
  for (const mh of repeatedMistakes.slice(0, 6)) {
    addWeak({
      id: `mistake_${mh.id}`,
      subjectId: mh.subjectId,
      subjectName: mh.subjectName,
      topic: mh.topic,
      severityScore: 55 + mh.count * 12,
      reason: `${mh.unresolvedCount} unresolved ${mh.topCategory} mistake(s) logged`,
      source: 'mistake',
    });
  }

  // 3) Arena chapter accuracy < 65% with >= 2 attempts
  const chapterAttemptStats = new Map<string, { subjectId: string; total: number; correct: number }>();
  for (const a of input.arenaAttempts) {
    if (!a.chapterId) continue;
    const st = chapterAttemptStats.get(a.chapterId) ?? {
      subjectId: a.subjectId,
      total: 0,
      correct: 0,
    };
    st.total += 1;
    if (a.isCorrect) st.correct += 1;
    chapterAttemptStats.set(a.chapterId, st);
  }
  for (const [chapterId, st] of chapterAttemptStats.entries()) {
    if (st.total < 2) continue;
    const acc = Math.round((st.correct / st.total) * 100);
    if (acc < 65) {
      const ch = chapterMap.get(chapterId);
      const subj = subjectMap.get(st.subjectId);
      addWeak({
        id: `practice_${chapterId}`,
        subjectId: st.subjectId,
        subjectName: subj?.shortName ?? 'Subject',
        chapterId,
        chapterName: ch?.name,
        topic: ch?.name ?? 'Chapter Practice',
        severityScore: 80 - acc,
        reason: `Practice accuracy ${acc}% across ${st.total} attempted question(s)`,
        source: 'practice',
      });
    }
  }

  // 4) Incomplete in-progress chapters missing PYQ/Practice/Test
  for (const ch of input.chapters) {
    if (ch.status === 'in_progress' && (!ch.practiceDone || !ch.pyqDone)) {
      const subj = subjectMap.get(ch.subjectId);
      const pct = calculateChapterProgress(ch);
      addWeak({
        id: `gap_${ch.id}`,
        subjectId: ch.subjectId,
        subjectName: subj?.shortName ?? 'Subject',
        chapterId: ch.id,
        chapterName: ch.name,
        topic: ch.name,
        severityScore: Math.max(25, 65 - pct),
        reason: `In progress (${pct}%): missing ${!ch.pyqDone ? 'PYQ' : 'practice'} completion`,
        source: 'chapter_gap',
      });
    }
  }

  weakTopics.sort((a, b) => b.severityScore - a.severityScore);

  // Improving areas strictly from real comparison data
  const improvingAreas: string[] = [];
  if (weeklyDeltaPct !== null && weeklyDeltaPct >= 10 && weeklyMinutes >= 30) {
    improvingAreas.push(
      `Weekly study time rose +${weeklyDeltaPct}% (${weeklyMinutes}m vs ${prevWeekMinutes}m last week)`
    );
  }
  const testsBySubj = new Map<string, TestResult[]>();
  for (const t of input.testResults) {
    if (!t.maxMarks) continue;
    const arr = testsBySubj.get(t.subjectId) ?? [];
    arr.push(t);
    testsBySubj.set(t.subjectId, arr);
  }
  for (const [subjId, list] of testsBySubj.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const prev = sorted[sorted.length - 2];
    const curr = sorted[sorted.length - 1];
    const prevPct = Math.round((prev.marksObtained / prev.maxMarks) * 100);
    const currPct = Math.round((curr.marksObtained / curr.maxMarks) * 100);
    if (currPct - prevPct >= 5) {
      const sName = subjectMap.get(subjId)?.shortName ?? 'Subject';
      improvingAreas.push(`${sName} test score improved from ${prevPct}% to ${currPct}%`);
    }
  }
  if (practiceAccuracyPct !== null && practiceAccuracyPct >= 75 && totalArenaAttempts >= 5) {
    improvingAreas.push(
      `Strong practice accuracy at ${practiceAccuracyPct}% across ${totalArenaAttempts} PYQ/Arena questions`
    );
  }

  const upcomingExams = input.exams
    .filter((e) => e.date >= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5)
    .map((exam) => ({
      exam,
      subjectName: exam.subjectId ? subjectMap.get(exam.subjectId)?.shortName ?? 'General' : 'All Subjects',
      daysRemaining: getCalendarDaysBetween(todayKey, exam.date),
    }));

  const completedMocks = [...input.mockAttempts]
    .filter((m) => m.status === 'completed')
    .sort((a, b) => (b.completedAt ?? b.startedAt) - (a.completedAt ?? a.startedAt));
  const lastMock = completedMocks[0];
  const lastMockSummary = lastMock
    ? `${lastMock.title}: ${lastMock.objectiveMarksObtained + lastMock.subjectiveSelfMarks}/${lastMock.totalMarks}`
    : null;

  const chaptersCompletedTotal = input.chapters.filter((c) => c.status === 'completed').length;
  const hasAnyStudyData =
    input.sessions.length > 0 ||
    input.testResults.length > 0 ||
    input.mistakes.length > 0 ||
    input.arenaAttempts.length > 0 ||
    input.tasks.length > 0 ||
    chaptersCompletedTotal > 0;

  return {
    generatedAt: Date.now(),
    todayKey,
    todayMinutes,
    dailyTargetMinutes,
    weeklyMinutes,
    prevWeekMinutes,
    weeklyDeltaPct,
    activeDaysThisWeek: activeWeekDates.size,
    chaptersCompletedTotal,
    chaptersTotal: input.chapters.length,
    pendingTasksCount: unfinishedTasks.length,
    overdueTasksCount,
    dueRevisionsCount: dueRevisions.length,
    overdueRevisionsCount,
    unresolvedMistakesCount: input.mistakes.filter((m) => m.status !== 'resolved').length,
    practiceAccuracyPct,
    subjectMinutes7d,
    weakTopics: weakTopics.slice(0, 8),
    repeatedMistakes: repeatedMistakes.slice(0, 6),
    dueRevisions,
    unfinishedTasks,
    neglectedSubjects,
    improvingAreas,
    upcomingExams,
    lastMockSummary,
    hasAnyStudyData,
  };
}

export interface AutonomousPlanBlock {
  id: string;
  kind: 'learning' | 'practice' | 'revision' | 'break';
  title: string;
  subjectId: string;
  subjectName: string;
  chapterId: string | null;
  priority: TaskPriority;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  reason: string;
  sourceTaskId?: string;
}

/**
 * Generates an autonomous, balanced daily study plan combining learning, practice,
 * spaced revision, and breaks—explicitly non-overlapping with existing incomplete tasks.
 */
export function buildAutonomousDailyPlan(params: {
  analysis: StudyAnalysisReport;
  subjects: Subject[];
  chapters: Chapter[];
  existingDayTasks: PlannerTask[];
  availableMinutes: number;
  startTimeHHMM?: string;
  breakMinutes?: number;
}): AutonomousPlanBlock[] {
  const {
    analysis,
    subjects,
    chapters,
    existingDayTasks,
    availableMinutes,
    startTimeHHMM = '16:00',
    breakMinutes = 10,
  } = params;

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const totalBudget = Math.max(45, Math.min(600, availableMinutes));

  interface Candidate {
    id: string;
    kind: 'learning' | 'practice' | 'revision';
    title: string;
    subjectId: string;
    chapterId: string | null;
    priority: TaskPriority;
    durationMinutes: number;
    reason: string;
    sourceTaskId?: string;
  }

  const candidates: Candidate[] = [];
  const usedTopics = new Set<string>();

  // 1. Due revisions (balanced spaced retrieval)
  for (const rev of analysis.dueRevisions.slice(0, 2)) {
    candidates.push({
      id: `plan_rev_${rev.revision.id}`,
      kind: 'revision',
      title: `Revise: ${rev.chapterName}`,
      subjectId: rev.revision.subjectId,
      chapterId: rev.revision.chapterId,
      priority: rev.isOverdue ? 'high' : 'medium',
      durationMinutes: 30,
      reason: rev.isOverdue
        ? `Overdue revision (${rev.daysOverdue}d overdue)`
        : 'Spaced revision due today',
    });
    usedTopics.add(rev.chapterName.toLowerCase());
  }

  // 2. Weak topic or mistake-hotspot practice block
  for (const weak of analysis.weakTopics.slice(0, 2)) {
    if (usedTopics.has(weak.topic.toLowerCase())) continue;
    candidates.push({
      id: `plan_prac_${weak.id}`,
      kind: 'practice',
      title: `Practice: ${weak.topic}`,
      subjectId: weak.subjectId,
      chapterId: weak.chapterId ?? null,
      priority: 'high',
      durationMinutes: 40,
      reason: weak.reason,
    });
    usedTopics.add(weak.topic.toLowerCase());
  }

  // 3. Unfinished high-priority tasks that don't already have a fixed slot today
  for (const t of analysis.unfinishedTasks.slice(0, 4)) {
    if (t.date === analysis.todayKey && t.startTime) continue;
    candidates.push({
      id: `plan_task_${t.id}`,
      kind: 'learning',
      title: t.title,
      subjectId: t.subjectId,
      chapterId: t.chapterId,
      priority: t.priority,
      durationMinutes: Math.min(60, Math.max(20, t.plannedMinutes)),
      reason: t.date < analysis.todayKey ? `Overdue task from ${t.date}` : 'Pending planner task',
      sourceTaskId: t.id,
    });
  }

  // 4. Urgent exam subject / in-progress chapter learning block
  const examSubjectId = analysis.upcomingExams.find((e) => e.exam.subjectId)?.exam.subjectId;
  const prioritizedChapters = [...chapters]
    .filter((c) => c.status !== 'completed')
    .sort((a, b) => {
      const aExam = a.subjectId === examSubjectId ? 1 : 0;
      const bExam = b.subjectId === examSubjectId ? 1 : 0;
      if (aExam !== bExam) return bExam - aExam;
      if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
      if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
      return calculateChapterProgress(b) - calculateChapterProgress(a);
    });

  for (const ch of prioritizedChapters.slice(0, 4)) {
    if (usedTopics.has(ch.name.toLowerCase())) continue;
    if (candidates.some((c) => c.chapterId === ch.id)) continue;
    const examMatch = analysis.upcomingExams.find((e) => e.exam.subjectId === ch.subjectId);
    candidates.push({
      id: `plan_ch_${ch.id}`,
      kind: 'learning',
      title: `Study: ${ch.name}`,
      subjectId: ch.subjectId,
      chapterId: ch.id,
      priority: examMatch && examMatch.daysRemaining <= 14 ? 'high' : 'medium',
      durationMinutes: 45,
      reason: examMatch
        ? `${examMatch.exam.title} in ${examMatch.daysRemaining}d (${calculateChapterProgress(ch)}% done)`
        : `Chapter at ${calculateChapterProgress(ch)}% progress`,
    });
    usedTopics.add(ch.name.toLowerCase());
  }

  const blocks: AutonomousPlanBlock[] = [];
  const syntheticTasks: PlannerTask[] = [...existingDayTasks];
  let cursorTime = startTimeHHMM;
  let studyMinutesAllocated = 0;

  for (const cand of candidates) {
    if (studyMinutesAllocated + 20 > totalBudget) break;
    const remainingBudget = totalBudget - studyMinutesAllocated;
    const duration = Math.min(cand.durationMinutes, remainingBudget);
    const slotStart = shiftBlockAvoidingOverlaps(syntheticTasks, cursorTime, duration);
    const startMins = timeToMinutes(slotStart);
    const endTime = minutesToTime(startMins + duration);
    const subj = subjectMap.get(cand.subjectId);

    blocks.push({
      id: cand.id,
      kind: cand.kind,
      title: cand.title,
      subjectId: cand.subjectId,
      subjectName: subj?.shortName ?? 'Study',
      chapterId: cand.chapterId,
      priority: cand.priority,
      startTime: slotStart,
      endTime,
      durationMinutes: duration,
      reason: cand.reason,
      sourceTaskId: cand.sourceTaskId,
    });

    syntheticTasks.push({
      id: cand.id,
      title: cand.title,
      subjectId: cand.subjectId,
      chapterId: cand.chapterId,
      date: analysis.todayKey,
      plannedMinutes: duration,
      startTime: slotStart,
      priority: cand.priority,
      completed: false,
      completedAt: null,
      createdAt: Date.now(),
    });

    studyMinutesAllocated += duration;
    cursorTime = endTime;

    // Insert restorative break if budget remains
    if (breakMinutes > 0 && studyMinutesAllocated + 25 <= totalBudget && blocks.length < 7) {
      const breakStart = minutesToTime(startMins + duration);
      const breakEnd = minutesToTime(startMins + duration + breakMinutes);
      blocks.push({
        id: `break_${cand.id}`,
        kind: 'break',
        title: 'Short Rest & Water Break',
        subjectId: cand.subjectId,
        subjectName: 'Break',
        chapterId: null,
        priority: 'low',
        startTime: breakStart,
        endTime: breakEnd,
        durationMinutes: breakMinutes,
        reason: 'Recovery pause to keep retention sharp',
      });
      cursorTime = breakEnd;
    }
  }

  return blocks;
}

export interface SmartPracticeRecommendation {
  subjectId: string;
  subjectName: string;
  chapterId?: string;
  topic: string;
  suggestedDifficulty: 'easy' | 'medium' | 'hard';
  questionCount: number;
  reason: string;
  actionRoute: 'arena' | 'mock_tests' | 'mistakes';
}

export function buildSmartPracticeRecommendation(
  analysis: StudyAnalysisReport
): SmartPracticeRecommendation | null {
  if (analysis.weakTopics.length > 0) {
    const top = analysis.weakTopics[0];
    const suggestedDifficulty: SmartPracticeRecommendation['suggestedDifficulty'] =
      top.source === 'mistake' || top.source === 'test'
        ? 'easy'
        : analysis.practiceAccuracyPct !== null && analysis.practiceAccuracyPct >= 75
          ? 'hard'
          : 'medium';
    return {
      subjectId: top.subjectId,
      subjectName: top.subjectName,
      chapterId: top.chapterId,
      topic: top.topic,
      suggestedDifficulty,
      questionCount: 5,
      reason: top.reason,
      actionRoute: top.source === 'mistake' ? 'mistakes' : 'arena',
    };
  }

  if (analysis.dueRevisions.length > 0) {
    const rev = analysis.dueRevisions[0];
    return {
      subjectId: rev.revision.subjectId,
      subjectName: rev.subjectName,
      chapterId: rev.revision.chapterId,
      topic: rev.chapterName,
      suggestedDifficulty: 'medium',
      questionCount: 5,
      reason: rev.isOverdue
        ? `Overdue revision (${rev.daysOverdue}d) — reinforce with quick recall`
        : 'Revision due today — verify with 5 targeted questions',
      actionRoute: 'arena',
    };
  }

  if (analysis.upcomingExams.length > 0 && analysis.upcomingExams[0].exam.subjectId) {
    const ex = analysis.upcomingExams[0];
    return {
      subjectId: ex.exam.subjectId!,
      subjectName: ex.subjectName,
      topic: ex.exam.title,
      suggestedDifficulty: 'medium',
      questionCount: 8,
      reason: `${ex.exam.title} is in ${ex.daysRemaining}d`,
      actionRoute: 'mock_tests',
    };
  }

  return null;
}

export function generateWeeklyIntelligenceReport(
  input: StudyDatasetInput
): WeeklyIntelligenceReport {
  const analysis = analyzeStudyIntelligence(input);
  const weekEndKey = analysis.todayKey;
  const weekStartKey = shiftDateKey(weekEndKey, -6);

  const chaptersCompletedCount = input.chapters.filter((c) => {
    if (c.status !== 'completed') return false;
    const completedDay = getLocalDateKey(new Date(c.updatedAt));
    return completedDay >= weekStartKey && completedDay <= weekEndKey;
  }).length;

  const tasksCompletedCount = input.tasks.filter(
    (t) => t.completed && t.date >= weekStartKey && t.date <= weekEndKey
  ).length;

  const revisionsCompletedCount = input.revisions.filter((r) => {
    if (r.status !== 'completed' || !r.completedAt) return false;
    const doneDay = getLocalDateKey(new Date(r.completedAt));
    return doneDay >= weekStartKey && doneDay <= weekEndKey;
  }).length;

  const recommendedFocus: string[] = [];
  if (analysis.dueRevisionsCount > 0) {
    const firstRev = analysis.dueRevisions[0];
    recommendedFocus.push(
      `Clear ${analysis.dueRevisionsCount} due revision(s), starting with ${firstRev.subjectName}: ${firstRev.chapterName}`
    );
  }
  if (analysis.weakTopics.length > 0) {
    const w = analysis.weakTopics[0];
    recommendedFocus.push(`Target priority topic: ${w.subjectName} — ${w.topic} (${w.reason})`);
  }
  if (analysis.neglectedSubjects.length > 0) {
    const n = analysis.neglectedSubjects[0];
    recommendedFocus.push(
      n.daysSinceStudy === null
        ? `Start logging short focus blocks in ${n.subjectName}`
        : `Reconnect with ${n.subjectName} (${n.daysSinceStudy}d since last logged session)`
    );
  }

  const hasSufficientData =
    analysis.weeklyMinutes > 0 ||
    tasksCompletedCount > 0 ||
    revisionsCompletedCount > 0 ||
    input.testResults.length > 0 ||
    input.arenaAttempts.length > 0;

  return {
    id: `report_${weekStartKey}_${weekEndKey}`,
    weekStartKey,
    weekEndKey,
    totalMinutes: analysis.weeklyMinutes,
    prevWeekMinutes: analysis.prevWeekMinutes,
    deltaPct: analysis.weeklyDeltaPct,
    activeDays: analysis.activeDaysThisWeek,
    chaptersCompletedCount,
    tasksCompletedCount,
    revisionsCompletedCount,
    practiceAccuracyPct: analysis.practiceAccuracyPct,
    topSubjects: analysis.subjectMinutes7d.filter((s) => s.minutes > 0).slice(0, 4),
    weakAreas: analysis.weakTopics.slice(0, 4).map((w) => `${w.subjectName}: ${w.topic} — ${w.reason}`),
    repeatedMistakeTopics: analysis.repeatedMistakes
      .slice(0, 4)
      .map((m) => `${m.subjectName} (${m.topic}) · ${m.count}x ${m.topCategory}`),
    improvingAreas: analysis.improvingAreas,
    recommendedFocus: recommendedFocus.slice(0, 3),
    hasSufficientData,
    createdAt: Date.now(),
  };
}

export async function saveWeeklyIntelligenceReport(
  report: WeeklyIntelligenceReport
): Promise<void> {
  await db.intelligenceReports.put(report);
}

export async function listWeeklyIntelligenceReports(): Promise<WeeklyIntelligenceReport[]> {
  const rows = await db.intelligenceReports.orderBy('createdAt').reverse().toArray();
  return rows.slice(0, 12);
}

export async function loadFullStudyDataset(): Promise<StudyDatasetInput> {
  const todayKey = getLocalDateKey();
  try {
    if (typeof indexedDB === 'undefined' && typeof window === 'undefined') {
      return {
        todayKey,
        subjects: [],
        chapters: [],
        sessions: [],
        tasks: [],
        revisions: [],
        testResults: [],
        mistakes: [],
        arenaAttempts: [],
        mockAttempts: [],
        exams: [],
        dailyGoal: null,
      };
    }
    const [
      subjects,
      chapters,
      sessions,
      tasks,
      revisions,
      testResults,
      mistakes,
      arenaAttempts,
      mockAttempts,
      exams,
      dailyGoal,
    ] = await Promise.all([
      db.subjects.orderBy('order').toArray(),
      db.chapters.toArray(),
      db.sessions.toArray(),
      db.tasks.toArray(),
      db.revisions.toArray(),
      db.testResults.toArray(),
      db.mistakes.toArray(),
      db.arenaAttempts.toArray(),
      db.mockAttempts.toArray(),
      db.exams.toArray(),
      db.dailyGoals.get(todayKey),
    ]);

    return {
      todayKey,
      subjects,
      chapters,
      sessions,
      tasks,
      revisions,
      testResults,
      mistakes,
      arenaAttempts,
      mockAttempts,
      exams,
      dailyGoal,
    };
  } catch {
    return {
      todayKey,
      subjects: [],
      chapters: [],
      sessions: [],
      tasks: [],
      revisions: [],
      testResults: [],
      mistakes: [],
      arenaAttempts: [],
      mockAttempts: [],
      exams: [],
      dailyGoal: null,
    };
  }
}

