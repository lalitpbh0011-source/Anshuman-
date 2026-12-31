import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Maximize2,
  Minimize2,
  NotebookPen,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { resolveVerificationStatus, VERIFICATION_BADGE_META } from '../data/cbsePaperRepository';
import { addQuestionToDigitalNotes, db, recordArenaAttempt, upsertArenaBookmark } from '../db/database';
import { createId, formatClockSeconds, getLocalDateKey } from '../lib/dateUtils';
import type {
  ArenaBookmarkCategory,
  ArenaQuestion,
  PracticeSetAnswer,
  Subject,
  SubjectiveEvalStatus,
} from '../types/study';
import { ArenaDiagram } from './ArenaDiagram';
import { SolutionCentrePanel } from './SolutionCentrePanel';

const MATH_SYMBOLS = [
  '√', 'π', 'θ', '°', '²', '³', '≤', '≥', '≠', '±',
  '×', '÷', '→', '⇌', 'Δ', 'Σ', '∞', '∠', '⊥', '∥',
  '∴', '∵', 'Ω', 'µ',
];

export interface QuestionRunnerProps {
  title: string;
  mode: 'practice' | 'pyq' | 'generator' | 'mock_test' | 'revision';
  sessionId: string;
  questions: ArenaQuestion[];
  subjects: Subject[];
  currentIndex: number;
  answers: Record<string, PracticeSetAnswer>;
  timerEnabled: boolean;
  durationSeconds: number;
  elapsedSeconds: number;
  isCompleted: boolean;
  bookmarkedIds: Set<string>;
  revisionIntervals?: number[];
  /** When true (mock exam mode), hide solutions & instant feedback until final submission */
  examMode?: boolean;
  onChangeState: (patch: {
    currentIndex?: number;
    answers?: Record<string, PracticeSetAnswer>;
    elapsedSeconds?: number;
  }) => void;
  onFinish: (
    finalAnswers: Record<string, PracticeSetAnswer>,
    elapsedSeconds: number,
    autoSubmitted?: boolean
  ) => Promise<void>;
  onExit: () => void;
}

export const QuestionRunner: React.FC<QuestionRunnerProps> = ({
  title,
  mode,
  sessionId,
  questions,
  subjects,
  currentIndex,
  answers,
  timerEnabled,
  durationSeconds,
  elapsedSeconds,
  isCompleted,
  bookmarkedIds,
  revisionIntervals,
  examMode = false,
  onChangeState,
  onFinish,
  onExit,
}) => {
  const { notify } = useToast();
  const [distractionFree, setDistractionFree] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [bookmarkMenuOpen, setBookmarkMenuOpen] = useState(false);
  const [localElapsed, setLocalElapsed] = useState(elapsedSeconds);
  const autoSubmittedRef = useRef(false);
  const answersRef = useRef(answers);
  const questionEnterRef = useRef<number>(Date.now());
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const safeIndex = Math.max(0, Math.min(questions.length - 1, currentIndex));
  const current = questions[safeIndex];
  const subject = useMemo(
    () => subjects.find((s) => s.id === current?.subjectId),
    [subjects, current?.subjectId]
  );
  const ans = current ? answers[current.id] ?? {} : {};
  const isObjective =
    current?.questionType === 'mcq' || current?.questionType === 'assertion_reason';

  const sectionTabs = useMemo(() => {
    const out: Array<{ label: string; firstIndex: number; count: number }> = [];
    const seen = new Map<string, number>();
    questions.forEach((q, idx) => {
      if (!q.sectionLabel) return;
      const existingIdx = seen.get(q.sectionLabel);
      if (existingIdx === undefined) {
        seen.set(q.sectionLabel, out.length);
        out.push({ label: q.sectionLabel, firstIndex: idx, count: 1 });
      } else {
        out[existingIdx].count += 1;
      }
    });
    return out;
  }, [questions]);

  // Sync timer every second only while active
  useEffect(() => {
    setLocalElapsed(elapsedSeconds);
    autoSubmittedRef.current = false;
  }, [sessionId]);

  useEffect(() => {
    if (isCompleted) return;
    const id = window.setInterval(() => {
      setLocalElapsed((prev) => {
        const next = prev + 1;
        if (next % 5 === 0) {
          onChangeState({ elapsedSeconds: next });
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isCompleted, onChangeState]);

  // Safe auto-submit on timer expiration without losing saved answers
  useEffect(() => {
    if (
      !timerEnabled ||
      isCompleted ||
      durationSeconds <= 0 ||
      localElapsed < durationSeconds ||
      autoSubmittedRef.current
    ) {
      return;
    }
    autoSubmittedRef.current = true;
    notify({
      title: 'Time expired — Examination submitted',
      message: 'All saved answers have been preserved safely.',
      tone: 'warning',
    });
    void onFinish(answersRef.current, durationSeconds, true);
  }, [timerEnabled, isCompleted, durationSeconds, localElapsed, onFinish, notify]);

  useEffect(() => {
    questionEnterRef.current = Date.now();
  }, [safeIndex]);

  // Keyboard navigation (disabled when typing in inputs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isTyping) return;
      if (e.key === 'ArrowRight' && safeIndex < questions.length - 1) {
        onChangeState({ currentIndex: safeIndex + 1, elapsedSeconds: localElapsed });
      } else if (e.key === 'ArrowLeft' && safeIndex > 0) {
        onChangeState({ currentIndex: safeIndex - 1, elapsedSeconds: localElapsed });
      } else if (e.key === 'Escape' && distractionFree) {
        setDistractionFree(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [safeIndex, questions.length, onChangeState, localElapsed, distractionFree]);

  if (!current) {
    return (
      <div className="surface-card p-8 text-center text-sm text-zinc-500">
        No questions loaded in this session.
      </div>
    );
  }

  const updateCurrentAnswer = (patch: Partial<PracticeSetAnswer>) => {
    const next = {
      ...answers,
      [current.id]: {
        ...ans,
        ...patch,
      },
    };
    onChangeState({ answers: next, elapsedSeconds: localElapsed });
    return next;
  };

  const handleSelectOption = (idx: number) => {
    if (isCompleted) return;
    if (!examMode && ans.submitted) return;
    updateCurrentAnswer({ selectedOptionIndex: idx });
  };

  const handleSubmitSingle = async () => {
    if (!current || isCompleted) return;
    const spentSec = Math.max(1, Math.round((Date.now() - questionEnterRef.current) / 1000));
    const totalSpent = (ans.timeSpentSeconds ?? 0) + spentSec;

    if (isObjective) {
      if (ans.selectedOptionIndex === undefined || ans.selectedOptionIndex === null) {
        notify({ title: 'Choose an option first', message: 'Select an answer before submitting.', tone: 'warning' });
        return;
      }
      const isCorrect =
        typeof current.correctOptionIndex === 'number'
          ? ans.selectedOptionIndex === current.correctOptionIndex
          : null;
      const marksAwarded = isCorrect === true ? current.marks : isCorrect === false ? 0 : null;
      updateCurrentAnswer({
        submitted: true,
        isCorrect,
        marksAwarded,
        timeSpentSeconds: totalSpent,
      });
      await recordArenaAttempt({
        question: current,
        mode,
        sessionId,
        selectedOptionIndex: ans.selectedOptionIndex,
        isCorrect,
        marksAwarded,
        timeSpentSeconds: spentSec,
        revisionIntervals,
      });
    } else {
      // Subjective answers are NEVER auto-marked correct!
      updateCurrentAnswer({
        submitted: true,
        isCorrect: null,
        subjectiveEval: ans.subjectiveEval ?? 'pending_review',
        timeSpentSeconds: totalSpent,
      });
    }
  };

  const handleSelfEvaluate = async (status: SubjectiveEvalStatus) => {
    const isCorrect =
      status === 'self_correct' ? true : status === 'self_incorrect' ? false : null;
    const marksAwarded =
      status === 'self_correct'
        ? current.marks
        : status === 'self_partial'
          ? Math.round(current.marks * 5) / 10
          : status === 'self_incorrect'
            ? 0
            : null;
    updateCurrentAnswer({
      submitted: true,
      subjectiveEval: status,
      isCorrect,
      marksAwarded,
    });
    await recordArenaAttempt({
      question: current,
      mode,
      sessionId,
      writtenResponse: ans.writtenResponse ?? '',
      isCorrect,
      subjectiveEval: status,
      marksAwarded,
      timeSpentSeconds: ans.timeSpentSeconds ?? 0,
      revisionIntervals,
    });
    notify({
      title: 'Evaluation saved',
      message:
        status === 'self_correct'
          ? 'Scheduled for spaced revision.'
          : 'Queued for smart revision review.',
      tone: status === 'self_incorrect' ? 'warning' : 'success',
      durationMs: 2200,
    });
  };

  const handleBookmark = async (category: ArenaBookmarkCategory) => {
    await upsertArenaBookmark({ question: current, category });
    setBookmarkMenuOpen(false);
    notify({
      title: 'Saved to Personal Question Bank',
      message: `Category: ${category.replace('_', ' ')}`,
      tone: 'success',
      durationMs: 2200,
    });
  };

  const handleAddToNotes = async () => {
    const res = await addQuestionToDigitalNotes(current, current.formula ? 'formula' : 'solution');
    notify({
      title: res.created ? 'Added to Digital Notes' : 'Already linked in Digital Notes',
      message: `Notebook: ${res.notebookTitle}`,
      tone: res.created ? 'success' : 'info',
      durationMs: 2600,
    });
  };

  const handleToggleFullscreen = () => {
    const next = !distractionFree;
    setDistractionFree(next);
    if (next && document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen().catch(() => {
        // Ignore fullscreen rejection in restricted iframes
      });
    } else if (!next && document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {});
    }
  };

  const handleAddToMistakes = async () => {
    await db.mistakes.add({
      id: createId('mst'),
      subjectId: current.subjectId,
      chapterId: current.chapterId,
      topic: current.topic || current.chapterName,
      category: 'concept',
      severity: current.marks >= 4 ? 'high' : 'medium',
      priority: 'medium',
      questionPrompt: current.question,
      whatWentWrong: ans.writtenResponse
        ? `My attempt: ${ans.writtenResponse.slice(0, 220)}`
        : isObjective && ans.selectedOptionIndex !== undefined && ans.selectedOptionIndex !== null
          ? `Selected option ${String.fromCharCode(65 + ans.selectedOptionIndex)} instead of verified key.`
          : 'Flagged during Study Arena practice.',
      correctApproach: current.answer,
      correctionNotes: current.steps?.join(' ') || '',
      status: 'open',
      reviewCount: 0,
      nextReviewDate: getLocalDateKey(),
      lastReviewedAt: null,
      createdAt: Date.now(),
    });
    notify({
      title: 'Added to Mistake Tracker',
      message: 'Review it anytime in Practice & Notes → Mistake Tracker.',
      tone: 'info',
    });
  };

  const insertSymbol = (sym: string) => {
    const el = textareaRef.current;
    const prev = ans.writtenResponse ?? '';
    if (!el) {
      updateCurrentAnswer({ writtenResponse: prev + sym });
      return;
    }
    const start = el.selectionStart ?? prev.length;
    const end = el.selectionEnd ?? prev.length;
    const nextVal = prev.slice(0, start) + sym + prev.slice(end);
    updateCurrentAnswer({ writtenResponse: nextVal });
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + sym.length, start + sym.length);
    }, 0);
  };

  const remainingSec = Math.max(0, durationSeconds - localElapsed);
  const answeredCount = questions.filter((q) => {
    const a = answers[q.id];
    return (
      (a?.selectedOptionIndex !== undefined && a?.selectedOptionIndex !== null) ||
      Boolean(a?.writtenResponse?.trim()) ||
      Boolean(a?.submitted)
    );
  }).length;
  const markedCount = questions.filter((q) => answers[q.id]?.markedForReview).length;

  const showSolution = isCompleted || (!examMode && Boolean(ans.submitted));
  const isBookmarked = bookmarkedIds.has(current.id);

  const vStatus = resolveVerificationStatus(current);
  const vMeta = VERIFICATION_BADGE_META[vStatus];
  const originBadge = current.examYear
    ? `${vMeta.shortLabel} · ${current.examYear}`
    : vMeta.label;

  return (
    <div
      className={
        distractionFree
          ? 'fixed inset-0 z-50 overflow-y-auto bg-[#0B0E14] p-4 sm:p-6'
          : 'space-y-4'
      }
    >
      {/* Top Exam Toolbar */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="font-semibold text-[#315EEA]">{originBadge}</span>
            <span aria-hidden="true">·</span>
            <span>{answeredCount}/{questions.length} attempted</span>
            {markedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#D97716]">{markedCount} marked for review</span>
              </>
            )}
          </div>
          <h2 className="mt-0.5 truncate font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
            {title}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {timerEnabled && (
            <div
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs font-bold tabular-nums ${
                remainingSec <= 300 && !isCompleted
                  ? 'border-rose-500/40 bg-rose-500/12 text-rose-500'
                  : 'border-zinc-200 bg-white/70 text-zinc-800 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-100'
              }`}
            >
              <Clock className="h-3.5 w-3.5" strokeWidth={1.85} />
              {isCompleted ? formatClockSeconds(localElapsed) : formatClockSeconds(remainingSec)}
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="btn-press inline-flex items-center gap-1 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
            title={distractionFree ? 'Exit Full-Screen Focus' : 'Full-Screen Exam Mode'}
          >
            {distractionFree ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span className="hidden sm:inline">{distractionFree ? 'Exit Focus' : 'Full Screen'}</span>
          </button>

          {!isCompleted && (
            <button
              type="button"
              onClick={() => setShowSubmitConfirm(true)}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.85} />
              Finish &amp; Review
            </button>
          )}

          <button
            type="button"
            onClick={onExit}
            className="btn-press rounded-xl p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
            aria-label="Exit session"
          >
            <X className="h-4 w-4" strokeWidth={1.85} />
          </button>
        </div>
      </div>

      {/* Section Navigation Bar (when paper defines sections A–E) */}
      {sectionTabs.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {sectionTabs.map((sec) => {
            const active = current.sectionLabel === sec.label;
            return (
              <button
                key={sec.label}
                type="button"
                onClick={() =>
                  onChangeState({ currentIndex: sec.firstIndex, elapsedSeconds: localElapsed })
                }
                className={`btn-press rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#315EEA]/50 bg-[#315EEA]/15 text-[#315EEA]'
                    : 'border-zinc-200/80 text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.05]'
                }`}
              >
                {sec.label} <span className="font-mono text-[10px] opacity-75">({sec.count})</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Split Stage: Question Card + Palette */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="surface-card space-y-5 p-6 lg:col-span-9">
          {/* Question Header Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/70 pb-3.5 dark:border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                Q{safeIndex + 1} / {questions.length}
              </span>
              <span aria-hidden="true">·</span>
              <span style={{ color: subject?.color ?? '#315EEA' }} className="font-semibold">
                {subject?.shortName ?? 'CBSE'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[200px]">{current.chapterName}</span>
              <span aria-hidden="true">·</span>
              <span className="uppercase">{current.questionType.replace('_', ' ')}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                {current.marks} {current.marks === 1 ? 'mark' : 'marks'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleAddToNotes()}
                className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
                title="Add question & solution to Digital Notes (deduplicated)"
              >
                <NotebookPen className="h-3 w-3" strokeWidth={1.85} />
                <span className="hidden sm:inline">Add to Notes</span>
              </button>

              <button
                type="button"
                onClick={() => updateCurrentAnswer({ markedForReview: !ans.markedForReview })}
                className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  ans.markedForReview
                    ? 'border-[#D97716]/50 bg-[#D97716]/14 text-[#D97716]'
                    : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-300'
                }`}
              >
                <Flag className="h-3 w-3" strokeWidth={1.85} />
                {ans.markedForReview ? 'Marked' : 'Review'}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setBookmarkMenuOpen((v) => !v)}
                  className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    isBookmarked
                      ? 'border-[#315EEA]/50 bg-[#315EEA]/14 text-[#315EEA]'
                      : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-300'
                  }`}
                >
                  <Bookmark className="h-3 w-3" fill={isBookmarked ? 'currentColor' : 'none'} strokeWidth={1.85} />
                  {isBookmarked ? 'Saved' : 'Save'}
                </button>
                {bookmarkMenuOpen && (
                  <div className="absolute right-0 z-20 mt-1.5 w-48 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-white/12 dark:bg-[#131722]">
                    {(
                      [
                        ['difficult', 'Difficult Questions'],
                        ['revise', 'Questions to Revise'],
                        ['incorrect', 'Incorrectly Answered'],
                        ['important_board', 'Important Board Q'],
                        ['teacher_assigned', 'Teacher Assigned'],
                        ['favourite', 'Favourite'],
                      ] as Array<[ArenaBookmarkCategory, string]>
                    ).map(([cat, label]) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => void handleBookmark(cat)}
                        className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Case Passage */}
          {current.passage && (
            <div className="surface-subtle p-4 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
              <p className="mb-1 text-[11px] font-semibold text-[#078C99]">Case Study / Passage</p>
              {current.passage}
            </div>
          )}

          {/* Question Stem */}
          <div className="space-y-2.5">
            <p className="text-base font-medium leading-relaxed text-zinc-900 dark:text-zinc-50 sm:text-lg">
              {current.question}
            </p>
            {current.assertion && (
              <div className="surface-subtle space-y-1.5 p-3.5 text-sm text-zinc-800 dark:text-zinc-200">
                <p>
                  <strong className="text-[#315EEA]">Assertion (A):</strong> {current.assertion}
                </p>
                <p>
                  <strong className="text-[#8051C9]">Reason (R):</strong> {current.reason}
                </p>
              </div>
            )}
          </div>

          {/* Optional SVG Diagram */}
          {current.diagram && <ArenaDiagram spec={current.diagram} />}

          {/* Objective Choices */}
          {isObjective && current.options && (
            <div className="space-y-2.5">
              {current.options.map((opt, idx) => {
                const selected = ans.selectedOptionIndex === idx;
                const isCorrectOpt = current.correctOptionIndex === idx;
                let borderCls = 'border-zinc-200/90 hover:border-[#315EEA]/50 dark:border-white/10';
                let bgCls = 'bg-white/60 dark:bg-white/[0.03]';
                if (showSolution) {
                  if (isCorrectOpt) {
                    borderCls = 'border-[#159653]/60';
                    bgCls = 'bg-emerald-500/[0.11]';
                  } else if (selected && !isCorrectOpt) {
                    borderCls = 'border-rose-500/60';
                    bgCls = 'bg-rose-500/[0.1]';
                  }
                } else if (selected) {
                  borderCls = 'border-[#315EEA]';
                  bgCls = 'bg-[#315EEA]/[0.1]';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectOption(idx)}
                    className={`btn-press flex w-full items-center gap-3 rounded-xl border p-3.5 text-left text-sm transition-colors ${borderCls} ${bgCls}`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${
                        selected ? 'bg-[#315EEA] text-white' : 'bg-zinc-200/80 text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-200'
                      }`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="flex-1 text-zinc-900 dark:text-zinc-100">{opt}</span>
                    {showSolution && isCorrectOpt && (
                      <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[#159653]" strokeWidth={2} />
                    )}
                    {showSolution && selected && !isCorrectOpt && (
                      <XCircle className="h-4.5 w-4.5 shrink-0 text-rose-500" strokeWidth={2} />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Subjective Answer Editor + Math Symbol Bar */}
          {!isObjective && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Your Written Answer (autosaved automatically)
                </label>
                <span className="text-[11px] text-zinc-400">
                  Compare against model answer after submitting
                </span>
              </div>
              <div className="flex flex-wrap gap-1 rounded-xl border border-zinc-200/75 bg-zinc-50/90 p-1.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
                {MATH_SYMBOLS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    disabled={isCompleted}
                    onClick={() => insertSymbol(sym)}
                    className="btn-press rounded-md px-2 py-1 font-mono text-xs text-zinc-700 hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-white/[0.1]"
                  >
                    {sym}
                  </button>
                ))}
              </div>
              <textarea
                ref={textareaRef}
                rows={5}
                disabled={isCompleted}
                value={ans.writtenResponse ?? ''}
                onChange={(e) => updateCurrentAnswer({ writtenResponse: e.target.value })}
                placeholder="Write your step-by-step derivation, chemical equation, points, or answer here..."
                className="input-control w-full px-4 py-3 text-sm leading-relaxed"
              />
            </div>
          )}

          {/* Action Bar: Submit / Self-Eval / Mistake Tracker */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {!examMode && !ans.submitted && !isCompleted && (
                <button
                  type="button"
                  onClick={() => void handleSubmitSingle()}
                  className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  {isObjective ? 'Check Answer' : 'Submit & View Model Solution'}
                </button>
              )}

              {showSolution && (
                <button
                  type="button"
                  onClick={() => void handleAddToMistakes()}
                  className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/[0.08] px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/15"
                >
                  <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.85} />
                  Log to Mistake Tracker
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() =>
                  onChangeState({ currentIndex: safeIndex - 1, elapsedSeconds: localElapsed })
                }
                className="btn-press inline-flex items-center gap-1 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 disabled:opacity-40 dark:border-white/10 dark:text-zinc-200"
              >
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.85} />
                Prev
              </button>
              <button
                type="button"
                disabled={safeIndex === questions.length - 1}
                onClick={() =>
                  onChangeState({ currentIndex: safeIndex + 1, elapsedSeconds: localElapsed })
                }
                className="btn-press inline-flex items-center gap-1 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 disabled:opacity-40 dark:border-white/10 dark:text-zinc-200"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.85} />
              </button>
            </div>
          </div>

          {/* Honest Subjective Self-Evaluation Rubric (never auto-marks subjective answers!) */}
          {showSolution && !isObjective && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] p-4">
              <p className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                Self-Evaluation (Subjective answers require manual comparison with model answer)
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {(
                  [
                    ['self_correct', `Fully Correct (${current.marks}m)`, 'bg-[#159653] text-white'],
                    ['self_partial', `Partially Correct (${Math.round(current.marks * 5) / 10}m)`, 'bg-[#D97716] text-white'],
                    ['self_incorrect', 'Needs Rework (0m)', 'bg-rose-600 text-white'],
                  ] as Array<[SubjectiveEvalStatus, string, string]>
                ).map(([st, label, cls]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => void handleSelfEvaluate(st)}
                    className={`btn-press rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      ans.subjectiveEval === st ? `${cls} ring-2 ring-white/60` : 'border border-zinc-300 bg-white/80 text-zinc-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Complete Solution Centre */}
          {showSolution && <SolutionCentrePanel question={current} />}
        </div>

        {/* Right: Question Palette */}
        <aside className="surface-card h-fit space-y-4 p-5 lg:col-span-3">
          <div>
            <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
              Question Palette
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Jump directly to any question (← / → keys supported)
            </p>
          </div>

          <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 lg:grid-cols-4">
            {questions.map((q, idx) => {
              const qa = answers[q.id];
              const isCurr = idx === safeIndex;
              const hasResp =
                (qa?.selectedOptionIndex !== undefined && qa?.selectedOptionIndex !== null) ||
                Boolean(qa?.writtenResponse?.trim());
              let colorCls =
                'border-zinc-200/80 bg-zinc-100/70 text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300';
              if (qa?.markedForReview) {
                colorCls = 'border-[#D97716]/60 bg-[#D97716]/18 text-[#D97716]';
              } else if ((isCompleted || (!examMode && qa?.submitted)) && qa?.isCorrect === true) {
                colorCls = 'border-[#159653]/60 bg-emerald-500/18 text-[#159653]';
              } else if ((isCompleted || (!examMode && qa?.submitted)) && qa?.isCorrect === false) {
                colorCls = 'border-rose-500/60 bg-rose-500/18 text-rose-500';
              } else if (hasResp || qa?.submitted) {
                colorCls = 'border-[#315EEA]/50 bg-[#315EEA]/16 text-[#315EEA]';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() =>
                    onChangeState({ currentIndex: idx, elapsedSeconds: localElapsed })
                  }
                  className={`btn-press flex h-10 items-center justify-center rounded-xl border font-mono text-xs font-bold tabular-nums ${colorCls} ${
                    isCurr ? 'ring-2 ring-[#315EEA]' : ''
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 border-t border-zinc-200/70 pt-3 text-[11px] text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
            <p className="flex items-center justify-between">
              <span>Attempted</span>
              <span className="font-mono font-semibold text-[#315EEA] tabular-nums">{answeredCount}</span>
            </p>
            <p className="flex items-center justify-between">
              <span>Remaining</span>
              <span className="font-mono font-semibold tabular-nums">{questions.length - answeredCount}</span>
            </p>
            <p className="flex items-center justify-between">
              <span>Marked for Review</span>
              <span className="font-mono font-semibold text-[#D97716] tabular-nums">{markedCount}</span>
            </p>
          </div>
        </aside>
      </div>

      {/* Confirmation Modal */}
      {showSubmitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setShowSubmitConfirm(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="modal-enter surface-card w-full max-w-md space-y-4 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              Submit &amp; Complete Session?
            </h3>
            <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              You have attempted <strong>{answeredCount}</strong> of <strong>{questions.length}</strong>{' '}
              questions. Objective answers will be evaluated automatically; subjective answers remain open for self-evaluation against the model answer key.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                Continue Solving
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSubmitConfirm(false);
                  void onFinish(answers, localElapsed);
                }}
                className="btn-press rounded-xl bg-[#159653] px-4 py-2 text-xs font-semibold text-white"
              >
                Confirm Submit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
