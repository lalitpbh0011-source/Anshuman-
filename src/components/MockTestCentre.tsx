import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Award,
  CheckCircle2,
  Clock,
  ClipboardEdit,
  Copy,
  FileText,
  GraduationCap,
  Play,
  Save,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db, recordArenaAttempt } from '../db/database';
import { createId, formatClockSeconds, formatDateLabel, getLocalDateKey } from '../lib/dateUtils';
import { generateOfflinePracticeSet } from '../lib/practiceGenerator';
import type {
  AppSettings,
  ArenaQuestion,
  Chapter,
  CustomMockPaper,
  MockTestAttemptRecord,
  PracticeSetAnswer,
  Subject,
} from '../types/study';
import { MockTestMaker } from './MockTestMaker';
import { QuestionRunner } from './QuestionRunner';

interface MockTestCentreProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  arenaQuestions: ArenaQuestion[];
  mockAttempts: MockTestAttemptRecord[];
  mockPapers?: CustomMockPaper[];
  bookmarkedIds: Set<string>;
}

export const MockTestCentre: React.FC<MockTestCentreProps> = ({
  settings,
  subjects,
  chapters,
  arenaQuestions,
  mockAttempts,
  mockPapers = [],
  bookmarkedIds,
}) => {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<'hub' | 'maker' | 'history'>('hub');
  const [editingPaper, setEditingPaper] = useState<CustomMockPaper | null>(null);
  const [activeMockId, setActiveMockId] = useState<string | null>(null);
  const [reviewMockId, setReviewMockId] = useState<string | null>(null);

  // Builder configuration
  const [scope, setScope] = useState<'subject' | 'chapter' | 'full' | 'custom'>('subject');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? 'subj_math_041');
  const [chapterId, setChapterId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [questionCount, setQuestionCount] = useState(10);

  const activeMock = useMemo(
    () => mockAttempts.find((m) => m.id === activeMockId) ?? null,
    [mockAttempts, activeMockId]
  );

  const reviewMock = useMemo(
    () => mockAttempts.find((m) => m.id === reviewMockId) ?? null,
    [mockAttempts, reviewMockId]
  );

  const inProgressMocks = useMemo(
    () => mockAttempts.filter((m) => m.status === 'in_progress').sort((a, b) => b.updatedAt - a.updatedAt),
    [mockAttempts]
  );

  const completedMocks = useMemo(
    () => mockAttempts.filter((m) => m.status === 'completed').sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
    [mockAttempts]
  );

  const handleStartMock = async () => {
    let questions: ArenaQuestion[] = [];
    if (scope === 'full') {
      // Sample balanced mix across all subjects
      const perSubj = Math.max(2, Math.floor(questionCount / Math.max(1, subjects.length)));
      for (const s of subjects) {
        questions.push(
          ...generateOfflinePracticeSet(
            { subjectId: s.id, chapterId: null, difficulty: 'mixed', questionFormat: 'mixed', count: perSubj },
            subjects,
            chapters,
            arenaQuestions
          )
        );
      }
      questions = questions.slice(0, questionCount);
    } else {
      questions = generateOfflinePracticeSet(
        {
          subjectId,
          chapterId: scope === 'chapter' && chapterId ? chapterId : null,
          difficulty: 'mixed',
          questionFormat: 'mixed',
          count: questionCount,
        },
        subjects,
        chapters,
        arenaQuestions
      );
    }

    if (questions.length === 0) {
      notify({ title: 'No questions found', message: 'Adjust test scope and try again.', tone: 'warning' });
      return;
    }

    const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0);
    const subjName = subjects.find((s) => s.id === subjectId)?.shortName ?? 'Mixed';
    const chName = chapters.find((c) => c.id === chapterId)?.name;
    const title =
      scope === 'full'
        ? 'CBSE Full-Syllabus Mock Simulation'
        : scope === 'chapter' && chName
          ? `${subjName} Chapter Test — ${chName}`
          : `${subjName} Subject Mock Test`;

    const now = Date.now();
    const record: MockTestAttemptRecord = {
      id: createId('mock'),
      title,
      scope,
      subjectId: scope === 'full' ? null : subjectId,
      chapterId: scope === 'chapter' && chapterId ? chapterId : null,
      totalMarks,
      durationMinutes,
      questions,
      currentIndex: 0,
      answers: {},
      elapsedSeconds: 0,
      status: 'in_progress',
      objectiveMarksObtained: 0,
      objectiveMarksTotal: 0,
      subjectiveSelfMarks: 0,
      subjectiveMarksTotal: 0,
      objectiveCorrect: 0,
      objectiveAttempted: 0,
      objectiveTotal: 0,
      startedAt: now,
      updatedAt: now,
      completedAt: null,
    };

    await db.mockAttempts.add(record);
    setActiveMockId(record.id);
  };

  const handleStartSavedPaper = async (paper: CustomMockPaper) => {
    const now = Date.now();
    const record: MockTestAttemptRecord = {
      id: createId('mock'),
      title: paper.title,
      scope: paper.subjectId === 'mixed' ? 'full' : paper.chapterIds.length > 0 ? 'chapter' : 'subject',
      subjectId: paper.subjectId === 'mixed' ? null : paper.subjectId,
      chapterId: paper.chapterIds[0] ?? null,
      totalMarks: paper.computedMarks,
      durationMinutes: paper.durationMinutes,
      questions: paper.questions,
      currentIndex: 0,
      answers: {},
      elapsedSeconds: 0,
      status: 'in_progress',
      objectiveMarksObtained: 0,
      objectiveMarksTotal: 0,
      subjectiveSelfMarks: 0,
      subjectiveMarksTotal: 0,
      objectiveCorrect: 0,
      objectiveAttempted: 0,
      objectiveTotal: 0,
      paperId: paper.id,
      sections: paper.sections,
      language: paper.language,
      startedAt: now,
      updatedAt: now,
      completedAt: null,
    };
    await db.mockAttempts.add(record);
    setActiveMockId(record.id);
    setActiveTab('hub');
  };

  const handleDuplicateSavedPaper = async (paper: CustomMockPaper) => {
    const now = Date.now();
    await db.mockPapers.add({
      ...paper,
      id: createId('mpaper'),
      title: `${paper.title} (Copy)`,
      createdAt: now,
      updatedAt: now,
    });
    notify({ title: 'Paper duplicated', message: 'Saved copy ready in Saved Papers.', tone: 'success' });
  };

  const handleUpdateMock = async (patch: {
    currentIndex?: number;
    answers?: Record<string, PracticeSetAnswer>;
    elapsedSeconds?: number;
  }) => {
    if (!activeMock) return;
    await db.mockAttempts.update(activeMock.id, {
      ...patch,
      updatedAt: Date.now(),
    });
  };

  const handleFinishMock = async (
    finalAnswers: Record<string, PracticeSetAnswer>,
    elapsedSeconds: number,
    autoSubmitted = false
  ) => {
    if (!activeMock) return;

    let objObt = 0;
    let objTotal = 0;
    let objCorrect = 0;
    let objAttempted = 0;
    let objCount = 0;
    let subjTotal = 0;
    let subjSelf = 0;
    const evaluatedAnswers: Record<string, PracticeSetAnswer> = { ...finalAnswers };

    for (const q of activeMock.questions) {
      const isObj = q.questionType === 'mcq' || q.questionType === 'assertion_reason';
      const ans = evaluatedAnswers[q.id] ?? {};
      if (isObj) {
        objCount += 1;
        objTotal += q.marks;
        if (ans.selectedOptionIndex !== undefined && ans.selectedOptionIndex !== null) {
          objAttempted += 1;
          const ok =
            typeof q.correctOptionIndex === 'number'
              ? ans.selectedOptionIndex === q.correctOptionIndex
              : null;
          if (ok === true) {
            objCorrect += 1;
            objObt += q.marks;
          }
          evaluatedAnswers[q.id] = {
            ...ans,
            submitted: true,
            isCorrect: ok,
            marksAwarded: ok === true ? q.marks : 0,
          };
          await recordArenaAttempt({
            question: q,
            mode: 'mock_test',
            sessionId: activeMock.id,
            selectedOptionIndex: ans.selectedOptionIndex,
            isCorrect: ok,
            marksAwarded: ok === true ? q.marks : 0,
            timeSpentSeconds: ans.timeSpentSeconds ?? 0,
            revisionIntervals: settings.revisionIntervals,
          });
        }
      } else {
        subjTotal += q.marks;
        if (typeof ans.marksAwarded === 'number') subjSelf += ans.marksAwarded;
        evaluatedAnswers[q.id] = {
          ...ans,
          submitted: true,
          isCorrect: ans.isCorrect ?? null,
          subjectiveEval: ans.subjectiveEval ?? 'pending_review',
        };
      }
    }

    await db.mockAttempts.update(activeMock.id, {
      answers: evaluatedAnswers,
      elapsedSeconds,
      status: 'completed',
      objectiveMarksObtained: objObt,
      objectiveMarksTotal: objTotal,
      subjectiveSelfMarks: subjSelf,
      subjectiveMarksTotal: subjTotal,
      objectiveCorrect: objCorrect,
      objectiveAttempted: objAttempted,
      objectiveTotal: objCount,
      autoSubmittedOnTimeout: autoSubmitted,
      completedAt: Date.now(),
      updatedAt: Date.now(),
    });

    setReviewMockId(activeMock.id);
    setActiveMockId(null);
    notify({
      title: autoSubmitted ? 'Time expired — Exam auto-submitted' : 'Mock test submitted',
      message: `Objective score: ${objObt}/${objTotal}. Review report below.`,
      tone: autoSubmitted ? 'warning' : 'success',
    });
  };

  const handleSaveToTestResults = async (mock: MockTestAttemptRecord) => {
    const scoredObt = mock.objectiveMarksObtained + mock.subjectiveSelfMarks;
    await db.testResults.add({
      id: createId('test'),
      date: getLocalDateKey(mock.completedAt ?? Date.now()),
      subjectId: mock.subjectId ?? subjects[0]?.id ?? 'subj_math_041',
      chapterId: mock.chapterId,
      title: `${mock.title} (Mock)`,
      marksObtained: scoredObt,
      maxMarks: mock.totalMarks,
      notes: `Objective ${mock.objectiveMarksObtained}/${mock.objectiveMarksTotal} (${mock.objectiveCorrect}/${mock.objectiveAttempted} correct) · Subjective self-eval ${mock.subjectiveSelfMarks}/${mock.subjectiveMarksTotal}`,
      createdAt: Date.now(),
    });
    await db.mockAttempts.update(mock.id, { savedToTestResults: true });
    notify({
      title: 'Recorded in Test Analytics',
      message: 'Synced cleanly to Analytics & Goals.',
      tone: 'success',
    });
  };

  if (activeMock) {
    return (
      <QuestionRunner
        title={activeMock.title}
        mode="mock_test"
        sessionId={activeMock.id}
        questions={activeMock.questions}
        subjects={subjects}
        currentIndex={activeMock.currentIndex}
        answers={activeMock.answers}
        timerEnabled
        durationSeconds={activeMock.durationMinutes * 60}
        elapsedSeconds={activeMock.elapsedSeconds}
        isCompleted={activeMock.status === 'completed'}
        bookmarkedIds={bookmarkedIds}
        revisionIntervals={settings.revisionIntervals}
        examMode
        onChangeState={(patch) => void handleUpdateMock(patch)}
        onFinish={handleFinishMock}
        onExit={() => setActiveMockId(null)}
      />
    );
  }

  if (reviewMock) {
    const objAcc =
      reviewMock.objectiveAttempted > 0
        ? Math.round((reviewMock.objectiveCorrect / reviewMock.objectiveAttempted) * 100)
        : null;
    const totalObtained = reviewMock.objectiveMarksObtained + reviewMock.subjectiveSelfMarks;
    const totalPct =
      reviewMock.totalMarks > 0 ? Math.round((totalObtained / reviewMock.totalMarks) * 100) : 0;
    const unattemptedCount = reviewMock.questions.filter((q) => {
      const a = reviewMock.answers[q.id];
      return (
        (a?.selectedOptionIndex === undefined || a?.selectedOptionIndex === null) &&
        !a?.writtenResponse?.trim()
      );
    }).length;
    const objIncorrect = Math.max(0, reviewMock.objectiveAttempted - reviewMock.objectiveCorrect);

    const chapterStats = new Map<string, { name: string; total: number; wrong: number }>();
    const subjectStats = new Map<string, { name: string; total: number; correct: number; wrong: number }>();
    const typeStats = new Map<string, { type: string; total: number; attempted: number; wrong: number }>();

    for (const q of reviewMock.questions) {
      const a = reviewMock.answers[q.id];
      const cur = chapterStats.get(q.chapterName) ?? { name: q.chapterName, total: 0, wrong: 0 };
      cur.total += 1;
      if (a?.isCorrect === false) cur.wrong += 1;
      chapterStats.set(q.chapterName, cur);

      const subjName = subjects.find((s) => s.id === q.subjectId)?.shortName ?? 'Subject';
      const sCur = subjectStats.get(subjName) ?? { name: subjName, total: 0, correct: 0, wrong: 0 };
      sCur.total += 1;
      if (a?.isCorrect === true) sCur.correct += 1;
      if (a?.isCorrect === false) sCur.wrong += 1;
      subjectStats.set(subjName, sCur);

      const tLabel = q.questionType.replace('_', ' ').toUpperCase();
      const tCur = typeStats.get(tLabel) ?? { type: tLabel, total: 0, attempted: 0, wrong: 0 };
      tCur.total += 1;
      if (
        (a?.selectedOptionIndex !== undefined && a?.selectedOptionIndex !== null) ||
        Boolean(a?.writtenResponse?.trim())
      ) {
        tCur.attempted += 1;
      }
      if (a?.isCorrect === false) tCur.wrong += 1;
      typeStats.set(tLabel, tCur);
    }

    const subjChartData = Array.from(subjectStats.values());
    const weakTopics = Array.from(chapterStats.values()).filter((c) => c.wrong > 0);

    return (
      <div className="space-y-5">
        <div className="surface-card flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <p className="text-xs font-semibold text-[#159653]">
              Complete Result Analysis {reviewMock.autoSubmittedOnTimeout ? '· Auto-submitted on Timeout' : ''}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold text-zinc-900 dark:text-zinc-50">
              {reviewMock.title}
            </h1>
            <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
              Time spent: {formatClockSeconds(reviewMock.elapsedSeconds)} · {reviewMock.questions.length} questions · {reviewMock.totalMarks} total marks · {totalPct}% combined (incl. self-eval)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!reviewMock.savedToTestResults && (
              <button
                type="button"
                onClick={() => void handleSaveToTestResults(reviewMock)}
                className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
              >
                <Save className="h-3.5 w-3.5" /> Save to Test Analytics
              </button>
            )}
            <button
              type="button"
              onClick={() => setReviewMockId(null)}
              className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium dark:border-white/10"
            >
              Back to Mock Tests
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="surface-card p-4">
            <p className="text-[11px] text-zinc-500">Objective Marks</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#315EEA] tabular-nums">
              {reviewMock.objectiveMarksObtained}/{reviewMock.objectiveMarksTotal}
            </p>
          </div>
          <div className="surface-card p-4">
            <p className="text-[11px] text-zinc-500">Objective Accuracy</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#159653] tabular-nums">
              {objAcc === null ? '—' : `${objAcc}%`}
            </p>
          </div>
          <div className="surface-card p-4">
            <p className="text-[11px] text-zinc-500">Subjective Pool</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#8051C9] tabular-nums">
              {reviewMock.subjectiveSelfMarks}/{reviewMock.subjectiveMarksTotal}
            </p>
            <p className="text-[10px] text-zinc-400">Self-eval only</p>
          </div>
          <div className="surface-card p-4">
            <p className="text-[11px] text-zinc-500">Correct</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#159653] tabular-nums">
              {reviewMock.objectiveCorrect}
            </p>
          </div>
          <div className="surface-card p-4">
            <p className="text-[11px] text-zinc-500">Incorrect</p>
            <p className="mt-1 font-mono text-xl font-bold text-rose-500 tabular-nums">
              {objIncorrect}
            </p>
          </div>
          <div className="surface-card p-4">
            <p className="text-[11px] text-zinc-500">Unattempted</p>
            <p className="mt-1 font-mono text-xl font-bold text-amber-500 tabular-nums">
              {unattemptedCount}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="surface-card p-5 lg:col-span-7">
            <h2 className="mb-3 font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
              Subject-wise Performance
            </h2>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjChartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(13,16,23,0.96)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="correct" name="Correct" fill="#159653" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="wrong" name="Incorrect" fill="#DC2626" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="surface-card space-y-3 p-5 lg:col-span-5">
            <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
              Question-Type Breakdown
            </h2>
            <div className="space-y-2">
              {Array.from(typeStats.values()).map((t) => (
                <div key={t.type} className="surface-subtle flex items-center justify-between px-3 py-2 text-xs">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">{t.type}</span>
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    {t.attempted}/{t.total} attempted {t.wrong > 0 ? `· ${t.wrong} wrong` : ''}
                  </span>
                </div>
              ))}
            </div>
            {weakTopics.length > 0 && (
              <div className="border-t border-zinc-200/70 pt-3 dark:border-white/[0.07]">
                <p className="text-[11px] font-semibold text-amber-500">Suggested Revision Topics</p>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
                  {weakTopics.map((w) => w.name).join(' · ')}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="surface-card space-y-3 p-6">
          <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
            Chapter-wise Performance &amp; Revision Recommendations
          </h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from(chapterStats.values()).map((st) => (
              <div key={st.name} className="surface-subtle p-3.5 text-xs">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">{st.name}</p>
                <p className={`mt-1 ${st.wrong > 0 ? 'text-rose-500' : 'text-[#159653]'}`}>
                  {st.wrong > 0 ? `${st.wrong} mistake${st.wrong === 1 ? '' : 's'} — revise this chapter` : `Clean (${st.total} question${st.total === 1 ? '' : 's'})`}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="surface-card space-y-3 p-6">
          <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
            Question-by-Question Review
          </h2>
          <div className="space-y-3">
            {reviewMock.questions.map((q, idx) => {
              const a = reviewMock.answers[q.id];
              return (
                <div key={q.id} className="surface-subtle space-y-1.5 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
                      Q{idx + 1} · {q.chapterName} ({q.marks}m)
                    </span>
                    {a?.isCorrect === true ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#159653]">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Correct
                      </span>
                    ) : a?.isCorrect === false ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-rose-500">
                        <XCircle className="h-3.5 w-3.5" /> Incorrect
                      </span>
                    ) : (
                      <span className="text-amber-500 font-semibold">Subjective / Self-Review</span>
                    )}
                  </div>
                  <p className="font-medium text-zinc-800 dark:text-zinc-200">{q.question}</p>
                  <p className="text-emerald-600 dark:text-emerald-400">
                    <strong>Verified Answer:</strong> {q.answer}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="surface-card flex flex-wrap items-end justify-between gap-4 p-6">
        <div>
          <p className="text-xs font-semibold text-[#078C99]">CBSE Examination Ecosystem</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Mock Tests &amp; Paper Maker
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
            Launch quick timed drills, design custom CBSE-pattern examination papers (Sections A–E), and review complete result analytics.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-xl border border-zinc-200/80 bg-zinc-100/70 p-1 dark:border-white/[0.08] dark:bg-white/[0.04]">
          {(
            [
              { id: 'hub', label: 'Quick Start & Saved', icon: Play },
              { id: 'maker', label: 'Mock Test Maker', icon: ClipboardEdit },
              { id: 'history', label: `Results (${completedMocks.length})`, icon: Award },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'maker' && activeTab !== 'maker') setEditingPaper(null);
                  setActiveTab(tab.id);
                }}
                className={`btn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white text-zinc-900 shadow-sm dark:bg-[#171c26] dark:text-zinc-50'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {activeTab === 'maker' ? (
        <MockTestMaker
          key={editingPaper?.id ?? 'new'}
          subjects={subjects}
          chapters={chapters}
          arenaQuestions={arenaQuestions}
          initialPaper={editingPaper}
          onStartPaper={handleStartSavedPaper}
        />
      ) : activeTab === 'history' ? (
        <section className="surface-card space-y-3 p-6">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#8051C9]" strokeWidth={1.85} />
            <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
              Completed Examination History ({completedMocks.length})
            </h2>
          </div>

          {completedMocks.length === 0 ? (
            <div className="surface-subtle py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No completed mock examinations yet. Start a quick simulation or build a paper in Mock Test Maker.
            </div>
          ) : (
            <div className="space-y-2.5">
              {completedMocks.map((m) => (
                <div key={m.id} className="surface-subtle flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                  <div>
                    <p className="font-semibold text-zinc-900 dark:text-zinc-50">{m.title}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <GraduationCap className="h-3 w-3" />{' '}
                        {formatDateLabel(new Date(m.completedAt ?? m.startedAt).toISOString().slice(0, 10))}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {formatClockSeconds(m.elapsedSeconds)}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#315EEA]">
                        <Target className="h-3 w-3" /> Obj {m.objectiveMarksObtained}/{m.objectiveMarksTotal}
                      </span>
                      <span>·</span>
                      <span>Subj {m.subjectiveSelfMarks}/{m.subjectiveMarksTotal}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReviewMockId(m.id)}
                      className="btn-press rounded-lg border border-zinc-200 px-3 py-1.5 font-semibold text-zinc-700 hover:bg-white dark:border-white/10 dark:text-zinc-200"
                    >
                      View Report
                    </button>
                    <button
                      type="button"
                      onClick={() => void db.mockAttempts.delete(m.id)}
                      className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                      title="Delete attempt"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Quick Builder Card */}
          <section className="surface-card space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Quick Mock Simulation
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEditingPaper(null);
                  setActiveTab('maker');
                }}
                className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-[#315EEA]/40 bg-[#315EEA]/10 px-3 py-1.5 text-xs font-semibold text-[#315EEA] hover:bg-[#315EEA]/20"
              >
                <ClipboardEdit className="h-3.5 w-3.5" />
                Open Advanced Paper Maker
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Test Scope</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as 'subject' | 'chapter' | 'full' | 'custom')}
                  className="input-control mt-1 w-full px-3 py-2 text-xs"
                >
                  <option value="subject">Subject-wise Test</option>
                  <option value="chapter">Chapter-wise Test</option>
                  <option value="full">Full-Syllabus Mix</option>
                  <option value="custom">Custom Practice Test</option>
                </select>
              </div>

              {scope !== 'full' && (
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Subject</label>
                  <select
                    value={subjectId}
                    onChange={(e) => {
                      setSubjectId(e.target.value);
                      setChapterId('');
                    }}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {scope === 'chapter' && (
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Chapter</label>
                  <select
                    value={chapterId}
                    onChange={(e) => setChapterId(e.target.value)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="">All chapters</option>
                    {chapters.filter((c) => c.subjectId === subjectId).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Questions</label>
                <select
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  className="input-control mt-1 w-full px-3 py-2 font-mono text-xs tabular-nums"
                >
                  {[6, 10, 15, 20, 30].map((n) => (
                    <option key={n} value={n}>{n} questions</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Time Limit</label>
                <select
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="input-control mt-1 w-full px-3 py-2 font-mono text-xs tabular-nums"
                >
                  {[15, 30, 45, 60, 90, 180].map((m) => (
                    <option key={m} value={m}>{m} minutes</option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleStartMock()}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold text-white"
            >
              <Play className="h-4 w-4" strokeWidth={2} />
              Start Timed Mock Test
            </button>
          </section>

          {/* Saved Custom Papers */}
          {mockPapers.length > 0 && (
            <section className="surface-card space-y-3 p-6">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#315EEA]" strokeWidth={1.85} />
                <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  Saved Examination Papers ({mockPapers.length})
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {mockPapers.map((p) => (
                  <div key={p.id} className="surface-subtle flex flex-col justify-between gap-3 p-4 text-xs">
                    <div>
                      <p className="font-semibold text-zinc-900 dark:text-zinc-50">{p.title}</p>
                      <p className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                        {p.sections.length} sections · {p.questions.length} Qs · {p.computedMarks} Marks · {p.durationMinutes} min
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartSavedPaper(p)}
                        className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#159653] px-3 py-1.5 font-semibold text-white"
                      >
                        <Play className="h-3 w-3" /> Start Exam
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPaper(p);
                          setActiveTab('maker');
                        }}
                        className="rounded-lg border border-zinc-200 px-2.5 py-1.5 font-medium text-zinc-700 hover:bg-white dark:border-white/10 dark:text-zinc-200"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicateSavedPaper(p)}
                        className="rounded-lg p-1.5 text-zinc-400 hover:text-[#315EEA]"
                        title="Duplicate paper"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void db.mockPapers.delete(p.id)}
                        className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                        title="Delete paper"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Unfinished Tests */}
          {inProgressMocks.length > 0 && (
            <section className="surface-card space-y-3 p-6">
              <h2 className="font-display text-sm font-bold text-[#D97716]">In-Progress Simulations (Autosaved)</h2>
              <div className="space-y-2">
                {inProgressMocks.map((m) => (
                  <div key={m.id} className="surface-subtle flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                    <div>
                      <p className="font-semibold text-zinc-900 dark:text-zinc-50">{m.title}</p>
                      <p className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                        {Object.keys(m.answers).length}/{m.questions.length} attempted · Elapsed {formatClockSeconds(m.elapsedSeconds)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveMockId(m.id)}
                        className="btn-press accent-bg rounded-lg px-3 py-1.5 font-semibold text-white"
                      >
                        Resume Test
                      </button>
                      <button
                        type="button"
                        onClick={() => void db.mockAttempts.delete(m.id)}
                        className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
