import { db, getAppSettings } from '../../db/database';
import { getLocalDateKey } from '../../lib/dateUtils';
import {
  isPodMemoryEnabled,
  listPodMemories,
  retrieveRelevantMemories,
} from '../../lib/podMemory';
import { getPodActiveItem } from '../../lib/podWorkspaceBridge';
import { analyzeStudyIntelligence } from '../../lib/studyIntelligence';
import type { NavRoute } from '../../types/study';
import type { PodFocusBridge } from './PodAnimation';
import type { PodStudyContext } from './podAiClient';

const ROUTE_LABELS: Record<NavRoute, string> = {
  dashboard: 'Dashboard',
  profile: 'Student Profile',
  focus: 'Concentration Studio',
  planner: 'Study Planner',
  subjects: 'Subjects & Chapters',
  history: 'Study History',
  analytics: 'Analytics',
  revisions: 'Revisions Centre',
  exams: 'Exams & Countdown',
  arena: 'Study Arena',
  mock_tests: 'Mock Tests',
  notebooks: 'Digital Notes',
  mistakes: 'Mistake Notebook',
  questions: 'Question Bank & PYQs',
  knowledge: 'Knowledge Centre',
  journal: 'Study Journal',
  resources: 'Resources',
  goals: 'Goals',
  settings: 'Settings',
  assistant: 'AI Study Assistant',
};

const CONTEXT_CACHE_TTL_MS = 15_000;
const CONTEXT_SOFT_STALE_MS = 7_500;
const CONTEXT_HARD_STALE_MS = 30_000;

type StaticStudySnapshot = Omit<PodStudyContext, 'currentRoute' | 'focus' | 'activeItem' | 'memories'>;

let cachedStaticSnapshot: StaticStudySnapshot | null = null;
let cachedAt = 0;
let inflightSnapshotPromise: Promise<StaticStudySnapshot> | null = null;

async function fetchStaticStudySnapshot(): Promise<StaticStudySnapshot> {
  if (inflightSnapshotPromise) {
    return inflightSnapshotPromise;
  }

  inflightSnapshotPromise = (async () => {
    const snap: StaticStudySnapshot = {};
    try {
      const todayKey = getLocalDateKey();
      const [
        settings,
        subjects,
        chapters,
        sessions,
        dailyGoal,
        tasks,
        revisions,
        exams,
        testResults,
        mistakes,
        arenaAttempts,
        mockAttempts,
      ] = await Promise.all([
        getAppSettings(),
        db.subjects.orderBy('order').toArray(),
        db.chapters.toArray(),
        db.sessions.toArray(),
        db.dailyGoals.get(todayKey),
        db.tasks.toArray(),
        db.revisions.toArray(),
        db.exams.toArray(),
        db.testResults.toArray(),
        db.mistakes.toArray(),
        db.arenaAttempts.toArray(),
        db.mockAttempts.toArray(),
      ]);

      if (settings.academicYearLabel) {
        snap.academicSession = settings.academicYearLabel;
      }

      const analysis = analyzeStudyIntelligence({
        todayKey,
        dailyTargetMinutes: settings.defaultDailyTargetMinutes,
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
      });

      snap.todayStudyMinutes = analysis.todayMinutes;
      snap.dailyTargetMinutes = analysis.dailyTargetMinutes;
      snap.pendingTasksCount = analysis.pendingTasksCount;
      snap.dueRevisionsCount = analysis.dueRevisionsCount;

      const subjectNameMap = new Map<string, string>();
      for (const s of subjects) {
        subjectNameMap.set(s.id, s.shortName || s.name);
      }

      if (subjects.length > 0) {
        snap.subjects = subjects.slice(0, 10).map((subj) => {
          const subjChapters = chapters.filter((c) => c.subjectId === subj.id);
          const total = subjChapters.length;
          const done = subjChapters.filter((c) => c.status === 'completed').length;
          const progressPct = total > 0 ? Math.round((done / total) * 100) : 0;
          return {
            name: subj.shortName || subj.name,
            code: subj.code,
            progressPct,
            chaptersDone: done,
            chaptersTotal: total,
          };
        });
      }

      if (analysis.upcomingExams.length > 0) {
        snap.upcomingExams = analysis.upcomingExams.map((e) => ({
          title: e.exam.title,
          date: e.exam.date,
          subjectName: e.subjectName,
        }));
      }

      const recentTests = [...testResults]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 4);
      if (recentTests.length > 0) {
        snap.recentTestSummary = recentTests
          .map((t) => {
            const sName = t.subjectId ? subjectNameMap.get(t.subjectId) ?? '' : '';
            return `${sName ? `${sName} ` : ''}${t.title}: ${t.marksObtained}/${t.maxMarks} (${t.date})`;
          })
          .join('; ');
      }

      snap.intelligenceSummary = {
        weakTopics: analysis.weakTopics
          .slice(0, 5)
          .map((w) => `${w.subjectName} · ${w.topic} (${w.reason})`),
        repeatedMistakes: analysis.repeatedMistakes
          .slice(0, 4)
          .map((m) => `${m.subjectName} · ${m.topic} (${m.count}x ${m.topCategory})`),
        dueRevisions: analysis.dueRevisions
          .slice(0, 5)
          .map((r) => `${r.subjectName} · ${r.chapterName}${r.isOverdue ? ` (${r.daysOverdue}d overdue)` : ' (due today)'}`),
        improvingAreas: analysis.improvingAreas.slice(0, 3),
        weeklyMinutes: analysis.weeklyMinutes,
        weeklyDeltaPct: analysis.weeklyDeltaPct,
        lastMockSummary: analysis.lastMockSummary ?? undefined,
      };
    } catch {
      // Graceful offline/storage fallback
    }

    cachedStaticSnapshot = snap;
    cachedAt = Date.now();
    return snap;
  })().finally(() => {
    inflightSnapshotPromise = null;
  });

  return inflightSnapshotPromise;
}

export function prewarmStudyContext(): void {
  const age = Date.now() - cachedAt;
  if (!cachedStaticSnapshot || age >= CONTEXT_CACHE_TTL_MS) {
    void fetchStaticStudySnapshot().catch(() => {});
  }
}

export function invalidateStudyContextCache(): void {
  cachedAt = 0;
}

async function attachDynamicContext(
  staticSnap: StaticStudySnapshot,
  params: {
    currentRoute: NavRoute;
    focusBridge: PodFocusBridge | null;
    queryText?: string;
  }
): Promise<PodStudyContext> {
  const ctx: PodStudyContext = {
    ...staticSnap,
    currentRoute: ROUTE_LABELS[params.currentRoute] ?? params.currentRoute,
  };

  if (params.focusBridge && params.focusBridge.status !== 'idle') {
    ctx.focus = {
      status: params.focusBridge.status,
      isStudyPhase: params.focusBridge.isStudyPhase,
      subjectName: params.focusBridge.subjectName || undefined,
      chapterName: params.focusBridge.chapterName || undefined,
      remainingLabel: params.focusBridge.remainingLabel || undefined,
      activeMinutesElapsed: Math.floor((params.focusBridge.activeSecondsElapsed ?? 0) / 60),
    };
  }

  const active = getPodActiveItem();
  if (active) {
    ctx.activeItem = {
      kind: active.kind,
      subjectName: active.subjectName,
      chapterName: active.chapterName,
      title: active.title,
      topic: active.topic,
      snippet: active.snippet,
      statusLabel: active.statusLabel,
      revealAnswerRequested: active.revealAnswerRequested,
    };
  }

  if (isPodMemoryEnabled()) {
    try {
      const allMemories = await listPodMemories();
      const relevant = retrieveRelevantMemories({
        memories: allMemories,
        queryText: params.queryText,
        activeSubjectName: active?.subjectName ?? params.focusBridge?.subjectName,
        limit: 6,
      });
      if (relevant.length > 0) {
        ctx.memories = relevant.map((m) => ({
          category: m.category,
          content: m.content,
          subjectName: m.subjectName,
        }));
      }
    } catch {
      // Safe fallback when storage unavailable
    }
  }

  return ctx;
}

/**
 * Builds a strictly read-only, bounded snapshot of real STUDY OS 2027 records
 * including active workspace item, real study intelligence, and approved student memories.
 */
export async function buildReadOnlyStudyContext(params: {
  currentRoute: NavRoute;
  focusBridge: PodFocusBridge | null;
  queryText?: string;
}): Promise<PodStudyContext> {
  const age = Date.now() - cachedAt;
  if (cachedStaticSnapshot && age < CONTEXT_HARD_STALE_MS) {
    if (age >= CONTEXT_SOFT_STALE_MS) {
      void fetchStaticStudySnapshot().catch(() => {});
    }
    return attachDynamicContext(cachedStaticSnapshot, params);
  }

  const snap = await fetchStaticStudySnapshot();
  return attachDynamicContext(snap, params);
}
