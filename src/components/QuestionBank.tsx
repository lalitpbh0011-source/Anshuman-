import React, { useMemo, useState } from 'react';
import {
  Award,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Edit3,
  Eye,
  EyeOff,
  FileQuestion,
  FileText,
  Filter,
  FolderOpen,
  HelpCircle,
  History,
  Layers,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Shuffle,
  Star,
  Target,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db } from '../db/database';
import { createId, formatDateLabel, getLocalDateKey } from '../lib/dateUtils';
import { getSubjectColor, hexToRgba, StatusLabel, SubjectIconTile } from '../lib/subjectTheme';
import type {
  Chapter,
  QuestionDifficulty,
  QuestionItem,
  QuestionStatus,
  QuestionType,
  Subject,
} from '../types/study';

interface QuestionBankProps {
  subjects: Subject[];
  chapters: Chapter[];
  questions: QuestionItem[];
}

const QUESTION_TYPES: Array<{
  id: QuestionType;
  label: string;
  shortLabel: string;
  defaultMarks: number;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'mcq', label: 'MCQ', shortLabel: 'MCQ', defaultMarks: 1, icon: ListChecks },
  { id: 'vsa', label: 'Very Short Answer', shortLabel: 'VSA', defaultMarks: 1, icon: HelpCircle },
  { id: 'sa', label: 'Short Answer', shortLabel: 'SA', defaultMarks: 3, icon: FileText },
  { id: 'la', label: 'Long Answer', shortLabel: 'LA', defaultMarks: 5, icon: Layers },
  { id: 'case_based', label: 'Case-Based', shortLabel: 'Case', defaultMarks: 4, icon: BookOpenIcon },
  {
    id: 'assertion_reason',
    label: 'Assertion & Reason',
    shortLabel: 'A&R',
    defaultMarks: 1,
    icon: Scale,
  },
];

function BookOpenIcon(props: { className?: string; strokeWidth?: number }) {
  return <FileText {...props} />;
}

const DEFAULT_AR_OPTIONS = [
  'Both A and R are true, and R is the correct explanation of A.',
  'Both A and R are true, but R is not the correct explanation of A.',
  'A is true, but R is false.',
  'A is false, but R is true.',
];

const DIFFICULTY_TONE: Record<QuestionDifficulty, { label: string; tone: 'green' | 'amber' | 'rose' }> = {
  easy: { label: 'Easy', tone: 'green' },
  medium: { label: 'Medium', tone: 'amber' },
  hard: { label: 'Hard', tone: 'rose' },
};

const STATUS_TONE: Record<QuestionStatus, { label: string; tone: 'neutral' | 'blue' | 'green' }> = {
  unsolved: { label: 'Unsolved', tone: 'neutral' },
  practiced: { label: 'Practiced', tone: 'blue' },
  mastered: { label: 'Mastered', tone: 'green' },
};

export const QuestionBank: React.FC<QuestionBankProps> = ({
  subjects,
  chapters,
  questions,
}) => {
  const { notify } = useToast();

  // Navigation / Collection filters
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState('all');
  const [selectedChapterFilter, setSelectedChapterFilter] = useState('all');
  const [expandedSubjectIds, setExpandedSubjectIds] = useState<Record<string, boolean>>({});
  const [filterType, setFilterType] = useState<'all' | QuestionType>('all');
  const [filterDiff, setFilterDiff] = useState<'all' | QuestionDifficulty>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | QuestionStatus>('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [importantOnly, setImportantOnly] = useState(false);
  const [search, setSearch] = useState('');

  // List UI state
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [questionType, setQuestionType] = useState<QuestionType>('mcq');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('medium');
  const [marks, setMarks] = useState('1');
  const [source, setSource] = useState('');
  const [questionText, setQuestionText] = useState('');
  const [casePassage, setCasePassage] = useState('');
  const [assertionText, setAssertionText] = useState('');
  const [reasonText, setReasonText] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number | null>(0);
  const [answerText, setAnswerText] = useState('');
  const [explanationText, setExplanationText] = useState('');
  const [importantFlag, setImportantFlag] = useState(false);
  const [starredFlag, setStarredFlag] = useState(false);

  // Practice Mode state
  const [practiceActive, setPracticeActive] = useState(false);
  const [practiceIds, setPracticeIds] = useState<string[]>([]);
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [userDraftAnswer, setUserDraftAnswer] = useState('');
  const [checkedCurrent, setCheckedCurrent] = useState(false);
  const [practiceRevealed, setPracticeRevealed] = useState(false);
  const [practiceRunResults, setPracticeRunResults] = useState<
    Record<string, { isCorrect: boolean | null; outcome: QuestionStatus }>
  >({});
  const [practiceFinished, setPracticeFinished] = useState(false);

  const formChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === (subjectId || subjects[0]?.id))
        .sort((a, b) => a.order - b.order),
    [chapters, subjectId, subjects]
  );

  // Real statistics computed strictly from saved records
  const stats = useMemo(() => {
    const total = questions.length;
    const mastered = questions.filter((q) => q.status === 'mastered').length;
    const practiced = questions.filter((q) => q.status === 'practiced').length;
    const unsolved = questions.filter((q) => q.status === 'unsolved').length;
    const attempted = total - unsolved;

    let checkedTotal = 0;
    let checkedCorrect = 0;
    let totalAttempts = 0;
    for (const q of questions) {
      const hist = q.practiceHistory ?? [];
      totalAttempts += hist.length;
      for (const h of hist) {
        if (typeof h.isCorrect === 'boolean') {
          checkedTotal += 1;
          if (h.isCorrect) checkedCorrect += 1;
        }
      }
    }

    const accuracyPct =
      checkedTotal > 0 ? Math.round((checkedCorrect / checkedTotal) * 100) : null;

    return {
      total,
      mastered,
      practiced,
      unsolved,
      attempted,
      checkedTotal,
      checkedCorrect,
      totalAttempts,
      accuracyPct,
    };
  }, [questions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...questions]
      .filter((item) => {
        if (selectedSubjectFilter !== 'all' && item.subjectId !== selectedSubjectFilter) {
          return false;
        }
        if (selectedChapterFilter !== 'all' && item.chapterId !== selectedChapterFilter) {
          return false;
        }
        const itemType: QuestionType = item.questionType ?? 'sa';
        if (filterType !== 'all' && itemType !== filterType) return false;
        if (filterDiff !== 'all' && item.difficulty !== filterDiff) return false;
        if (filterStatus !== 'all' && item.status !== filterStatus) return false;
        if (starredOnly && !item.starred) return false;
        if (importantOnly && !item.important) return false;
        if (q) {
          const hay = `${item.question} ${item.answer} ${item.explanation ?? ''} ${item.casePassage ?? ''} ${item.assertionText ?? ''} ${item.reasonText ?? ''} ${item.source}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Number(Boolean(b.important)) - Number(Boolean(a.important)) ||
          Number(b.starred) - Number(a.starred) ||
          b.createdAt - a.createdAt
      );
  }, [
    questions,
    selectedSubjectFilter,
    selectedChapterFilter,
    filterType,
    filterDiff,
    filterStatus,
    starredOnly,
    importantOnly,
    search,
  ]);

  const resetForm = () => {
    setEditingId(null);
    setSubjectId(selectedSubjectFilter !== 'all' ? selectedSubjectFilter : subjects[0]?.id ?? '');
    setChapterId(selectedChapterFilter !== 'all' ? selectedChapterFilter : '');
    setQuestionType('mcq');
    setDifficulty('medium');
    setMarks('1');
    setSource('');
    setQuestionText('');
    setCasePassage('');
    setAssertionText('');
    setReasonText('');
    setOptions(['', '', '', '']);
    setCorrectOptionIndex(0);
    setAnswerText('');
    setExplanationText('');
    setImportantFlag(false);
    setStarredFlag(false);
  };

  const openCreateModal = () => {
    resetForm();
    setModalOpen(true);
  };

  const openEditModal = (item: QuestionItem) => {
    setEditingId(item.id);
    setSubjectId(item.subjectId || subjects[0]?.id || '');
    setChapterId(item.chapterId ?? '');
    const t: QuestionType = item.questionType ?? 'sa';
    setQuestionType(t);
    setDifficulty(item.difficulty);
    setMarks(String(item.marks ?? (QUESTION_TYPES.find((x) => x.id === t)?.defaultMarks ?? 2)));
    setSource(item.source);
    setQuestionText(item.question);
    setCasePassage(item.casePassage ?? '');
    setAssertionText(item.assertionText ?? '');
    setReasonText(item.reasonText ?? '');
    setOptions(
      item.options && item.options.length > 0
        ? item.options
        : t === 'assertion_reason'
          ? [...DEFAULT_AR_OPTIONS]
          : ['', '', '', '']
    );
    setCorrectOptionIndex(
      typeof item.correctOptionIndex === 'number' ? item.correctOptionIndex : null
    );
    setAnswerText(item.answer);
    setExplanationText(item.explanation ?? '');
    setImportantFlag(Boolean(item.important));
    setStarredFlag(item.starred);
    setModalOpen(true);
  };

  const handleTypeChange = (nextType: QuestionType) => {
    setQuestionType(nextType);
    const meta = QUESTION_TYPES.find((x) => x.id === nextType);
    if (meta && !editingId) setMarks(String(meta.defaultMarks));
    if (nextType === 'assertion_reason' && options.every((o) => !o.trim())) {
      setOptions([...DEFAULT_AR_OPTIONS]);
      setCorrectOptionIndex(0);
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const isAR = questionType === 'assertion_reason';
    const primaryQuestion = isAR
      ? questionText.trim() || `Assertion (A): ${assertionText.trim()}\nReason (R): ${reasonText.trim()}`
      : questionText.trim();

    if (!primaryQuestion) return;

    const nonEmptyEntries =
      questionType === 'mcq' || questionType === 'assertion_reason'
        ? options
            .map((o, idx) => ({ text: o.trim(), idx }))
            .filter((item) => item.text.length > 0)
        : [];
    const cleanOptions =
      nonEmptyEntries.length > 0 ? nonEmptyEntries.map((item) => item.text) : undefined;

    const validCorrectIdx =
      cleanOptions && correctOptionIndex !== null
        ? (() => {
            const mapped = nonEmptyEntries.findIndex((item) => item.idx === correctOptionIndex);
            return mapped >= 0 ? mapped : null;
          })()
        : null;

    const computedAnswer =
      answerText.trim() ||
      (cleanOptions && validCorrectIdx !== null ? cleanOptions[validCorrectIdx] : '');

    const now = Date.now();
    const payload: Partial<QuestionItem> = {
      subjectId: subjectId || subjects[0]?.id || '',
      chapterId: chapterId || null,
      questionType,
      question: primaryQuestion,
      options: cleanOptions,
      correctOptionIndex: validCorrectIdx,
      casePassage: questionType === 'case_based' ? casePassage.trim() : undefined,
      assertionText: isAR ? assertionText.trim() : undefined,
      reasonText: isAR ? reasonText.trim() : undefined,
      answer: computedAnswer,
      explanation: explanationText.trim() || undefined,
      difficulty,
      marks: Math.max(1, Math.round(Number(marks) || 1)),
      source: source.trim(),
      important: importantFlag,
      starred: starredFlag,
      updatedAt: now,
    };

    try {
      if (editingId) {
        await db.questions.update(editingId, payload);
        notify({ title: 'Question updated', tone: 'success' });
      } else {
        await db.questions.add({
          id: createId('q'),
          subjectId: payload.subjectId!,
          chapterId: payload.chapterId ?? null,
          questionType,
          question: payload.question!,
          options: payload.options,
          correctOptionIndex: payload.correctOptionIndex,
          casePassage: payload.casePassage,
          assertionText: payload.assertionText,
          reasonText: payload.reasonText,
          answer: payload.answer ?? '',
          explanation: payload.explanation,
          difficulty,
          marks: payload.marks,
          source: payload.source ?? '',
          status: 'unsolved',
          starred: starredFlag,
          important: importantFlag,
          practiceHistory: [],
          createdAt: now,
          updatedAt: now,
        });
        notify({ title: 'Question added to bank', tone: 'success' });
      }
      setModalOpen(false);
      resetForm();
    } catch {
      notify({
        title: 'Save failed',
        message: 'Could not store question locally.',
        tone: 'error',
      });
    }
  };

  const handleLogPractice = async (
    q: QuestionItem,
    outcome: QuestionStatus,
    extra?: { isCorrect?: boolean | null; selectedOptionIndex?: number; userResponse?: string }
  ) => {
    const nextHistory = [
      ...(q.practiceHistory ?? []),
      {
        practicedAt: Date.now(),
        outcome,
        ...(extra?.isCorrect !== undefined ? { isCorrect: extra.isCorrect } : {}),
        ...(extra?.selectedOptionIndex !== undefined
          ? { selectedOptionIndex: extra.selectedOptionIndex }
          : {}),
        ...(extra?.userResponse ? { userResponse: extra.userResponse } : {}),
      },
    ];
    await db.questions.update(q.id, {
      status: outcome,
      practiceHistory: nextHistory,
      updatedAt: Date.now(),
    });
  };

  // Practice Mode Controls
  const startPracticeSession = (shuffle = false) => {
    if (filtered.length === 0) return;
    const ids = filtered.map((q) => q.id);
    if (shuffle) {
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
    }
    setPracticeIds(ids);
    setPracticeIndex(0);
    setSelectedOption(null);
    setUserDraftAnswer('');
    setCheckedCurrent(false);
    setPracticeRevealed(false);
    setPracticeRunResults({});
    setPracticeFinished(false);
    setPracticeActive(true);
  };

  const currentPracticeQuestion = useMemo(() => {
    if (!practiceActive || practiceIds.length === 0) return null;
    const id = practiceIds[practiceIndex];
    return questions.find((q) => q.id === id) ?? null;
  }, [practiceActive, practiceIds, practiceIndex, questions]);

  const movePractice = (delta: number) => {
    const next = practiceIndex + delta;
    if (next >= practiceIds.length) {
      setPracticeFinished(true);
      return;
    }
    if (next < 0) return;
    setPracticeIndex(next);
    setSelectedOption(null);
    setUserDraftAnswer('');
    setCheckedCurrent(false);
    setPracticeRevealed(false);
  };

  const handleCheckObjectiveAnswer = async () => {
    if (!currentPracticeQuestion || selectedOption === null) return;
    const hasKey = typeof currentPracticeQuestion.correctOptionIndex === 'number';
    const isCorrect = hasKey
      ? selectedOption === currentPracticeQuestion.correctOptionIndex
      : null;
    const outcome: QuestionStatus =
      isCorrect === true
        ? currentPracticeQuestion.status === 'practiced'
          ? 'mastered'
          : 'practiced'
        : isCorrect === false
          ? 'practiced'
          : 'practiced';

    setCheckedCurrent(true);
    setPracticeRevealed(true);
    setPracticeRunResults((prev) => ({
      ...prev,
      [currentPracticeQuestion.id]: { isCorrect, outcome },
    }));
    await handleLogPractice(currentPracticeQuestion, outcome, {
      isCorrect,
      selectedOptionIndex: selectedOption,
    });
  };

  const handleSelfEvaluateSubjective = async (
    outcome: QuestionStatus,
    isCorrect: boolean | null
  ) => {
    if (!currentPracticeQuestion) return;
    setCheckedCurrent(true);
    setPracticeRunResults((prev) => ({
      ...prev,
      [currentPracticeQuestion.id]: { isCorrect, outcome },
    }));
    await handleLogPractice(currentPracticeQuestion, outcome, {
      isCorrect,
      userResponse: userDraftAnswer.trim() || undefined,
    });
    notify({
      title:
        outcome === 'mastered'
          ? 'Marked Mastered'
          : outcome === 'practiced'
            ? 'Practice Recorded'
            : 'Flagged to Revisit',
      tone: outcome === 'mastered' ? 'success' : 'info',
      durationMs: 2200,
    });
  };

  const clearFilters = () => {
    setSelectedSubjectFilter('all');
    setSelectedChapterFilter('all');
    setFilterType('all');
    setFilterDiff('all');
    setFilterStatus('all');
    setStarredOnly(false);
    setImportantOnly(false);
    setSearch('');
  };

  const hasActiveFilters =
    selectedSubjectFilter !== 'all' ||
    selectedChapterFilter !== 'all' ||
    filterType !== 'all' ||
    filterDiff !== 'all' ||
    filterStatus !== 'all' ||
    starredOnly ||
    importantOnly ||
    search.trim().length > 0;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="surface-card overflow-hidden">
        <div
          className="h-1 w-full"
          style={{
            background: 'linear-gradient(90deg, #315EEA 0%, #8051C9 50%, #078C99 100%)',
          }}
        />
        <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: 'rgba(49, 94, 234, 0.12)',
                borderColor: 'rgba(49, 94, 234, 0.28)',
                color: '#315EEA',
              }}
            >
              <FileQuestion className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
                Question Bank
              </h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                Organize MCQs, VSA, SA, LA, Case-Based, and Assertion-Reason problems by chapter and run active-recall practice sessions.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!practiceActive && filtered.length > 0 && (
              <button
                type="button"
                onClick={() => startPracticeSession(false)}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-[#315EEA]/35 bg-[#315EEA]/12 px-4 py-2 text-xs font-semibold text-[#315EEA] hover:bg-[#315EEA]/20 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" strokeWidth={2} />
                Practice Set ({filtered.length})
              </button>
            )}
            {!practiceActive && filtered.length > 1 && (
              <button
                type="button"
                onClick={() => startPracticeSession(true)}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06] whitespace-nowrap"
                title="Shuffle and practice filtered questions"
              >
                <Shuffle className="h-3.5 w-3.5" strokeWidth={1.75} />
                Shuffle
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Add Question
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 divide-y divide-zinc-200/60 border-t border-zinc-200/70 sm:grid-cols-5 sm:divide-x sm:divide-y-0 dark:divide-white/[0.06] dark:border-white/[0.07]">
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Saved Questions</p>
            <p className="mt-1 font-mono text-xl font-bold text-zinc-900 tabular-nums dark:text-zinc-50">
              {stats.total}
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Attempted</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#315EEA] tabular-nums">
              {stats.attempted}
              <span className="ml-1.5 text-xs font-normal text-zinc-400">
                ({stats.totalAttempts} runs)
              </span>
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Remaining</p>
            <p className="mt-1 font-mono text-xl font-bold text-amber-500 tabular-nums">
              {stats.unsolved}
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Mastered</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#159653] tabular-nums">
              {stats.mastered}
            </p>
          </div>
          <div className="col-span-2 px-5 py-3.5 sm:col-span-1">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Checked Accuracy
            </p>
            <p className="mt-1 font-mono text-xl font-bold text-[#8051C9] tabular-nums">
              {stats.accuracyPct !== null ? `${stats.accuracyPct}%` : '—'}
              {stats.checkedTotal > 0 && (
                <span className="ml-1.5 text-[11px] font-normal text-zinc-400">
                  ({stats.checkedCorrect}/{stats.checkedTotal})
                </span>
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Interactive Practice Mode Workspace */}
      {practiceActive && (
        <section className="surface-card overflow-hidden p-6">
          {practiceFinished || !currentPracticeQuestion ? (
            <div className="py-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#159653]/15 text-[#159653]">
                <Award className="h-7 w-7" strokeWidth={1.75} />
              </div>
              <h2 className="mt-4 font-display text-xl font-bold text-zinc-900 dark:text-zinc-50">
                Practice Session Complete
              </h2>
              {(() => {
                const entries = Object.values(practiceRunResults);
                const evaluated = entries.filter((e) => typeof e.isCorrect === 'boolean');
                const right = evaluated.filter((e) => e.isCorrect === true).length;
                const runAccuracy =
                  evaluated.length > 0 ? Math.round((right / evaluated.length) * 100) : null;
                return (
                  <div className="mx-auto mt-5 grid max-w-lg grid-cols-3 gap-3">
                    <div className="surface-subtle p-3">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Reviewed</p>
                      <p className="mt-1 font-mono text-lg font-bold text-zinc-900 tabular-nums dark:text-zinc-50">
                        {entries.length}/{practiceIds.length}
                      </p>
                    </div>
                    <div className="surface-subtle p-3">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Checked Right</p>
                      <p className="mt-1 font-mono text-lg font-bold text-[#159653] tabular-nums">
                        {evaluated.length > 0 ? `${right}/${evaluated.length}` : '—'}
                      </p>
                    </div>
                    <div className="surface-subtle p-3">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Run Accuracy</p>
                      <p className="mt-1 font-mono text-lg font-bold text-[#315EEA] tabular-nums">
                        {runAccuracy !== null ? `${runAccuracy}%` : '—'}
                      </p>
                    </div>
                  </div>
                );
              })()}
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => startPracticeSession(false)}
                  className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200"
                >
                  Practice Again
                </button>
                <button
                  type="button"
                  onClick={() => setPracticeActive(false)}
                  className="btn-press accent-bg rounded-xl px-5 py-2 text-xs font-semibold text-white"
                >
                  Return to Question Bank
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const q = currentPracticeQuestion;
              const subj = subjects.find((s) => s.id === q.subjectId);
              const ch = q.chapterId ? chapters.find((c) => c.id === q.chapterId) : null;
              const qType: QuestionType = q.questionType ?? 'sa';
              const typeMeta = QUESTION_TYPES.find((t) => t.id === qType) ?? QUESTION_TYPES[2];
              const isObjective =
                (qType === 'mcq' || qType === 'assertion_reason') &&
                Array.isArray(q.options) &&
                q.options.length > 0;
              const hasAnswerData =
                Boolean(q.answer?.trim()) ||
                Boolean(q.explanation?.trim()) ||
                typeof q.correctOptionIndex === 'number';
              const progressPct = Math.round(((practiceIndex + 1) / practiceIds.length) * 100);

              return (
                <div className="space-y-5">
                  {/* Top Practice Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/70 pb-4 dark:border-white/[0.07]">
                    <div className="flex items-center gap-3">
                      <SubjectIconTile subject={subj} size="sm" />
                      <div>
                        <p className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                          Practice Mode · Question {practiceIndex + 1} of {practiceIds.length}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {subj?.shortName ?? 'Subject'}
                          {ch ? ` · ${ch.name}` : ''} · {typeMeta.label}
                          {q.marks ? ` · ${q.marks} mark${q.marks > 1 ? 's' : ''}` : ''}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPracticeActive(false)}
                      className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Exit Practice
                    </button>
                  </div>

                  {/* Progress bar */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                    <div
                      className="accent-bg h-full rounded-full transition-[width] duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>

                  {/* Case Passage or Assertion-Reason */}
                  {q.casePassage && (
                    <div className="surface-subtle space-y-1 p-4 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">Case Study Extract</p>
                      <p className="whitespace-pre-wrap">{q.casePassage}</p>
                    </div>
                  )}

                  {qType === 'assertion_reason' && (q.assertionText || q.reasonText) ? (
                    <div className="space-y-2.5">
                      {q.assertionText && (
                        <div className="surface-subtle p-3.5 text-sm text-zinc-900 dark:text-zinc-100">
                          <span className="font-semibold text-[#315EEA]">Assertion (A): </span>
                          {q.assertionText}
                        </div>
                      )}
                      {q.reasonText && (
                        <div className="surface-subtle p-3.5 text-sm text-zinc-900 dark:text-zinc-100">
                          <span className="font-semibold text-[#8051C9]">Reason (R): </span>
                          {q.reasonText}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap font-display text-base font-semibold leading-relaxed text-zinc-900 dark:text-zinc-50">
                      {q.question}
                    </p>
                  )}

                  {/* Objective Options or Subjective Scratchpad */}
                  {isObjective ? (
                    <div className="space-y-2">
                      {(q.options ?? []).map((opt, idx) => {
                        const isSelected = selectedOption === idx;
                        const isCorrectOpt =
                          checkedCurrent &&
                          typeof q.correctOptionIndex === 'number' &&
                          q.correctOptionIndex === idx;
                        const isWrongSelected =
                          checkedCurrent &&
                          isSelected &&
                          typeof q.correctOptionIndex === 'number' &&
                          q.correctOptionIndex !== idx;

                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={checkedCurrent}
                            onClick={() => setSelectedOption(idx)}
                            className={`btn-press flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
                              isCorrectOpt
                                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                                : isWrongSelected
                                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                                  : isSelected
                                    ? 'accent-border accent-soft-bg text-zinc-900 dark:text-zinc-50'
                                    : 'border-zinc-200/80 text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.04]'
                            }`}
                          >
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-current/25 font-mono text-xs font-semibold">
                              {String.fromCharCode(65 + idx)}
                            </span>
                            <span className="flex-1">{opt}</span>
                            {isCorrectOpt && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#159653]" />}
                            {isWrongSelected && <XCircle className="h-4 w-4 shrink-0 text-rose-500" />}
                          </button>
                        );
                      })}

                      {!checkedCurrent && (
                        <div className="pt-2">
                          <button
                            type="button"
                            disabled={selectedOption === null}
                            onClick={() => void handleCheckObjectiveAnswer()}
                            className="btn-press accent-bg rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                          >
                            Check Answer
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <textarea
                        rows={4}
                        value={userDraftAnswer}
                        onChange={(e) => setUserDraftAnswer(e.target.value)}
                        placeholder="Draft your key points, formula steps, or final answer here before checking..."
                        className="input-control w-full px-4 py-3 text-sm"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {hasAnswerData && (
                          <button
                            type="button"
                            onClick={() => setPracticeRevealed((v) => !v)}
                            className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                          >
                            {practiceRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            {practiceRevealed ? 'Hide Solution' : 'Reveal Solution'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSelfEvaluateSubjective('mastered', true)}
                          className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#159653] px-3.5 py-2 text-xs font-semibold text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Got It Right (Mastered)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSelfEvaluateSubjective('practiced', null)}
                          className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-[#315EEA]/40 bg-[#315EEA]/12 px-3.5 py-2 text-xs font-semibold text-[#315EEA]"
                        >
                          Practiced
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSelfEvaluateSubjective('unsolved', false)}
                          className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-500"
                        >
                          Needs Review
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Revealed Real Answer & Explanation */}
                  {(practiceRevealed || checkedCurrent) && hasAnswerData && (
                    <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4 text-xs">
                      {q.answer && (
                        <div>
                          <p className="font-semibold text-[#159653]">Saved Answer</p>
                          <p className="mt-1 whitespace-pre-wrap leading-relaxed text-zinc-800 dark:text-zinc-200">
                            {q.answer}
                          </p>
                        </div>
                      )}
                      {q.explanation && (
                        <div className={q.answer ? 'border-t border-emerald-500/20 pt-2' : ''}>
                          <p className="font-semibold text-[#315EEA]">Explanation</p>
                          <p className="mt-1 whitespace-pre-wrap leading-relaxed text-zinc-700 dark:text-zinc-300">
                            {q.explanation}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer Next/Prev */}
                  <div className="flex items-center justify-between border-t border-zinc-200/70 pt-4 dark:border-white/[0.07]">
                    <button
                      type="button"
                      disabled={practiceIndex === 0}
                      onClick={() => movePractice(-1)}
                      className="btn-press inline-flex items-center gap-1 rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-700 disabled:opacity-40 dark:border-white/10 dark:text-zinc-200"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => movePractice(1)}
                      className="btn-press accent-bg inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                    >
                      {practiceIndex === practiceIds.length - 1 ? 'Finish Session' : 'Next Question'}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })()
          )}
        </section>
      )}

      {/* Main Split Workspace: Subject/Chapter Collections + Questions */}
      {!practiceActive && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Collection Browser */}
          <aside className="surface-card space-y-3 p-4 lg:col-span-4 xl:col-span-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                Collections
              </h2>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {questions.length} total
              </span>
            </div>

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedSubjectFilter('all');
                  setSelectedChapterFilter('all');
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  selectedSubjectFilter === 'all'
                    ? 'accent-soft-bg accent-text'
                    : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.05]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                  All Subjects
                </span>
                <span className="font-mono text-[11px] tabular-nums">{questions.length}</span>
              </button>

              {subjects.map((subj) => {
                const color = getSubjectColor(subj);
                const subjQuestions = questions.filter((q) => q.subjectId === subj.id);
                const subjChapters = chapters
                  .filter((c) => c.subjectId === subj.id)
                  .sort((a, b) => a.order - b.order);
                const isSelected = selectedSubjectFilter === subj.id;
                const isExpanded = Boolean(expandedSubjectIds[subj.id] || isSelected);

                return (
                  <div key={subj.id} className="space-y-0.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSubjectFilter(subj.id);
                          setSelectedChapterFilter('all');
                          setExpandedSubjectIds((p) => ({ ...p, [subj.id]: true }));
                        }}
                        className={`flex min-w-0 flex-1 items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
                          isSelected && selectedChapterFilter === 'all'
                            ? 'text-zinc-900 font-semibold dark:text-white'
                            : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.05]'
                        }`}
                        style={
                          isSelected && selectedChapterFilter === 'all'
                            ? { backgroundColor: hexToRgba(color, 0.14) }
                            : undefined
                        }
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <span className="truncate">{subj.shortName}</span>
                        </span>
                        <span className="ml-2 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {subjQuestions.length}
                        </span>
                      </button>
                      {subjChapters.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSubjectIds((p) => ({ ...p, [subj.id]: !isExpanded }))
                          }
                          className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                          aria-label={`Toggle ${subj.shortName} chapters`}
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {isExpanded && subjChapters.length > 0 && (
                      <div className="ml-3 space-y-0.5 border-l border-zinc-200/70 pl-2.5 dark:border-white/[0.08]">
                        {subjChapters.map((ch) => {
                          const chCount = subjQuestions.filter((q) => q.chapterId === ch.id).length;
                          const chActive = isSelected && selectedChapterFilter === ch.id;
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => {
                                setSelectedSubjectFilter(subj.id);
                                setSelectedChapterFilter(ch.id);
                              }}
                              className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                                chActive
                                  ? 'accent-soft-bg accent-text font-semibold'
                                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.04]'
                              }`}
                            >
                              <span className="truncate">{ch.name}</span>
                              {chCount > 0 && (
                                <span className="ml-1.5 shrink-0 font-mono text-[10px] tabular-nums opacity-75">
                                  {chCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Right Question Workspace */}
          <div className="space-y-4 lg:col-span-8 xl:col-span-9">
            {/* Filters */}
            <section className="surface-card space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterType('all')}
                  className={`btn-press rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    filterType === 'all'
                      ? 'accent-bg text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-300'
                  }`}
                >
                  All Formats
                </button>
                {QUESTION_TYPES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilterType(t.id)}
                    className={`btn-press rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      filterType === t.id
                        ? 'accent-bg text-white'
                        : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Filter className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
                <select
                  value={filterDiff}
                  onChange={(e) => setFilterDiff(e.target.value as 'all' | QuestionDifficulty)}
                  className="input-control px-2.5 py-1.5 text-xs"
                >
                  <option value="all">Any Difficulty</option>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value as 'all' | QuestionStatus)}
                  className="input-control px-2.5 py-1.5 text-xs"
                >
                  <option value="all">Any Status</option>
                  <option value="unsolved">Unsolved</option>
                  <option value="practiced">Practiced</option>
                  <option value="mastered">Mastered</option>
                </select>
                <button
                  type="button"
                  onClick={() => setImportantOnly((v) => !v)}
                  className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    importantOnly
                      ? 'border-rose-400/50 bg-rose-500/15 text-rose-500'
                      : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400'
                  }`}
                >
                  <Bookmark className="h-3 w-3" strokeWidth={1.75} />
                  Important
                </button>
                <button
                  type="button"
                  onClick={() => setStarredOnly((v) => !v)}
                  className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    starredOnly
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-500'
                      : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400'
                  }`}
                >
                  <Star className="h-3 w-3" strokeWidth={1.75} />
                  Favourites
                </button>

                <div className="relative min-w-[180px] flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search questions, answers, or sources..."
                    className="input-control w-full py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="btn-press inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    Reset
                  </button>
                )}
              </div>
            </section>

            {/* Questions Cards List */}
            {filtered.length === 0 ? (
              <section className="surface-card flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-zinc-200/80 bg-zinc-100/80 text-zinc-400 dark:border-white/10 dark:bg-white/[0.04]">
                  <Target className="h-6 w-6" strokeWidth={1.75} />
                </div>
                <h3 className="mt-4 font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                  {questions.length === 0
                    ? 'Build Your Custom Question Bank'
                    : 'No questions match this selection'}
                </h3>
                <p className="mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
                  {questions.length === 0
                    ? 'Save PYQs, NCERT exemplar problems, MCQs, and case-based questions organized by chapter for active recall.'
                    : 'Switch chapters or clear active filters to view your saved questions.'}
                </p>
                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    Add Question
                  </button>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-200"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <div className="space-y-3.5">
                {filtered.map((q) => {
                  const subj = subjects.find((s) => s.id === q.subjectId);
                  const ch = q.chapterId ? chapters.find((c) => c.id === q.chapterId) : null;
                  const subjColor = getSubjectColor(subj, q.subjectId);
                  const qType: QuestionType = q.questionType ?? 'sa';
                  const typeMeta = QUESTION_TYPES.find((t) => t.id === qType) ?? QUESTION_TYPES[2];
                  const diffMeta = DIFFICULTY_TONE[q.difficulty];
                  const statusMeta = STATUS_TONE[q.status];
                  const revealed = Boolean(revealedIds[q.id]);
                  const history = q.practiceHistory ?? [];
                  const lastAttempt = history.length > 0 ? history[history.length - 1] : null;
                  const hasAnswerData =
                    Boolean(q.answer?.trim()) ||
                    Boolean(q.explanation?.trim()) ||
                    typeof q.correctOptionIndex === 'number';
                  const showHistory = expandedHistoryId === q.id;

                  return (
                    <article key={q.id} className="surface-card overflow-hidden p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                            <span className="font-semibold" style={{ color: subjColor }}>
                              {subj?.shortName ?? 'Subject'}
                            </span>
                            {ch && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{ch.name}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-zinc-700 dark:text-zinc-200">
                              {typeMeta.label}
                            </span>
                            {q.marks && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {q.marks}m
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <StatusLabel label={diffMeta.label} tone={diffMeta.tone} />
                            <StatusLabel label={statusMeta.label} tone={statusMeta.tone} />
                            {q.important && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500">
                                <Bookmark className="h-3 w-3" fill="currentColor" />
                                Important
                              </span>
                            )}
                            {q.source && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{q.source}</span>
                              </>
                            )}
                          </div>

                          {q.casePassage && (
                            <div className="surface-subtle px-3.5 py-2.5 text-xs text-zinc-600 dark:text-zinc-300">
                              <span className="font-semibold text-zinc-800 dark:text-zinc-100">Passage: </span>
                              <span className="whitespace-pre-wrap">{q.casePassage}</span>
                            </div>
                          )}

                          {qType === 'assertion_reason' && (q.assertionText || q.reasonText) ? (
                            <div className="space-y-1.5 text-sm text-zinc-900 dark:text-zinc-100">
                              {q.assertionText && (
                                <p>
                                  <strong className="text-[#315EEA]">Assertion (A):</strong> {q.assertionText}
                                </p>
                              )}
                              {q.reasonText && (
                                <p>
                                  <strong className="text-[#8051C9]">Reason (R):</strong> {q.reasonText}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-zinc-900 dark:text-zinc-100">
                              {q.question}
                            </p>
                          )}

                          {Array.isArray(q.options) && q.options.length > 0 && (
                            <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
                              {q.options.map((opt, idx) => {
                                const highlightCorrect =
                                  revealed &&
                                  typeof q.correctOptionIndex === 'number' &&
                                  q.correctOptionIndex === idx;
                                return (
                                  <div
                                    key={idx}
                                    className={`rounded-lg border px-3 py-1.5 text-xs ${
                                      highlightCorrect
                                        ? 'border-emerald-500/50 bg-emerald-500/12 font-semibold text-emerald-700 dark:text-emerald-200'
                                        : 'border-zinc-200/70 text-zinc-600 dark:border-white/[0.08] dark:text-zinc-300'
                                    }`}
                                  >
                                    <span className="mr-1.5 font-mono font-semibold">
                                      {String.fromCharCode(65 + idx)}.
                                    </span>
                                    {opt}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void handleLogPractice(
                                q,
                                q.status === 'unsolved' ? 'practiced' : q.status
                              )
                            }
                            className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                            title="Record practice attempt"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#159653]" strokeWidth={1.75} />
                            Log Practice
                          </button>

                          <button
                            type="button"
                            onClick={() => void db.questions.update(q.id, { important: !q.important })}
                            className={`btn-press rounded-lg p-1.5 ${
                              q.important
                                ? 'text-rose-500'
                                : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                            }`}
                            aria-label="Mark important question"
                            title="Important question"
                          >
                            <Bookmark
                              className="h-4 w-4"
                              strokeWidth={1.75}
                              fill={q.important ? 'currentColor' : 'none'}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => void db.questions.update(q.id, { starred: !q.starred })}
                            className={`btn-press rounded-lg p-1.5 ${
                              q.starred
                                ? 'text-amber-400'
                                : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                            }`}
                            aria-label="Favourite question"
                            title="Favourite question"
                          >
                            <Star
                              className="h-4 w-4"
                              strokeWidth={1.75}
                              fill={q.starred ? 'currentColor' : 'none'}
                            />
                          </button>

                          <select
                            value={q.status}
                            onChange={(e) => {
                              const next = e.target.value as QuestionStatus;
                              if (next === 'unsolved') {
                                void db.questions.update(q.id, { status: next, updatedAt: Date.now() });
                              } else {
                                void handleLogPractice(q, next);
                              }
                            }}
                            className="input-control rounded-lg px-2 py-1 text-xs"
                          >
                            <option value="unsolved">Unsolved</option>
                            <option value="practiced">Practiced</option>
                            <option value="mastered">Mastered</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => openEditModal(q)}
                            className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                            aria-label="Edit question"
                          >
                            <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>

                          {confirmDeleteId === q.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  void db.questions.delete(q.id);
                                  setConfirmDeleteId(null);
                                  notify({ title: 'Question deleted', tone: 'info' });
                                }}
                                className="btn-press rounded-lg bg-red-600 px-2 py-1 text-xs font-semibold text-white"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="btn-press px-2 py-1 text-xs text-zinc-500"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(q.id)}
                              className="btn-press rounded-lg p-1.5 text-zinc-400 hover:text-red-500"
                              aria-label="Delete question"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Reveal Answer & Practice History Footer */}
                      {(hasAnswerData || history.length > 0) && (
                        <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-zinc-200/60 pt-3 dark:border-white/[0.06]">
                          {hasAnswerData && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedIds((p) => ({ ...p, [q.id]: !p[q.id] }))
                              }
                              className="btn-press accent-text inline-flex items-center gap-1.5 text-xs font-semibold"
                            >
                              {revealed ? (
                                <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                              ) : (
                                <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                              )}
                              {revealed ? 'Hide Answer & Explanation' : 'Check Answer & Explanation'}
                            </button>
                          )}

                          {history.length > 0 && lastAttempt && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedHistoryId(showHistory ? null : q.id)
                              }
                              className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 hover:text-zinc-900 tabular-nums dark:text-zinc-400 dark:hover:text-zinc-200"
                            >
                              <History className="h-3.5 w-3.5" strokeWidth={1.75} />
                              Practiced {history.length}× · Last{' '}
                              {formatDateLabel(getLocalDateKey(lastAttempt.practicedAt))}
                            </button>
                          )}
                        </div>
                      )}

                      {revealed && hasAnswerData && (
                        <div className="surface-subtle mt-3 space-y-2 px-4 py-3 text-xs text-zinc-800 dark:text-zinc-200">
                          {q.answer && (
                            <div>
                              <span className="font-semibold text-[#159653]">Answer: </span>
                              <span className="whitespace-pre-wrap">{q.answer}</span>
                            </div>
                          )}
                          {q.explanation && (
                            <div>
                              <span className="font-semibold text-[#315EEA]">Explanation: </span>
                              <span className="whitespace-pre-wrap">{q.explanation}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {showHistory && history.length > 0 && (
                        <div className="mt-2.5 space-y-1 border-t border-zinc-200/50 pt-2.5 text-[11px] text-zinc-500 dark:border-white/[0.05] dark:text-zinc-400">
                          {[...history]
                            .reverse()
                            .slice(0, 6)
                            .map((h, i) => (
                              <div key={i} className="flex flex-wrap items-center gap-2 tabular-nums">
                                <span className="font-mono">
                                  {new Date(h.practicedAt).toLocaleString([], {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="capitalize font-medium">{h.outcome}</span>
                                {typeof h.isCorrect === 'boolean' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className={h.isCorrect ? 'text-[#159653]' : 'text-rose-500'}>
                                      {h.isCorrect ? 'Correct' : 'Incorrect'}
                                    </span>
                                  </>
                                )}
                              </div>
                            ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Question Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit question' : 'Add question'}
        >
          <form
            onSubmit={handleSaveQuestion}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card max-h-[92vh] w-full max-w-2xl overflow-y-auto p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                {editingId ? 'Edit Question' : 'Add Question to Bank'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.08]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              {/* Type Selector */}
              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Question Type
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {QUESTION_TYPES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleTypeChange(t.id)}
                      className={`btn-press rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                        questionType === t.id
                          ? 'accent-border accent-soft-bg accent-text font-semibold'
                          : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-300'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Chapter</label>
                  <select
                    value={chapterId}
                    onChange={(e) => setChapterId(e.target.value)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="">Any chapter</option>
                    {formChapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Difficulty</label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Marks</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={marks}
                    onChange={(e) => setMarks(e.target.value)}
                    className="input-control mt-1 w-full px-3 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Source / PYQ</label>
                  <input
                    type="text"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    placeholder="e.g. CBSE 2025 Set 2"
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {questionType === 'case_based' && (
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Case Study Passage / Data
                  </label>
                  <textarea
                    rows={3}
                    value={casePassage}
                    onChange={(e) => setCasePassage(e.target.value)}
                    placeholder="Paste case paragraph, experiment setup, or data table..."
                    className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                  />
                </div>
              )}

              {questionType === 'assertion_reason' ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Assertion (A) *
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={assertionText}
                      onChange={(e) => setAssertionText(e.target.value)}
                      placeholder="Write the assertion statement..."
                      className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Reason (R) *
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={reasonText}
                      onChange={(e) => setReasonText(e.target.value)}
                      placeholder="Write the reason statement..."
                      className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Question Prompt *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    placeholder="Write the full question..."
                    className="input-control mt-1 w-full px-3.5 py-2 text-sm"
                  />
                </div>
              )}

              {(questionType === 'mcq' || questionType === 'assertion_reason') && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Options (click radio to mark correct option)
                    </label>
                    <button
                      type="button"
                      onClick={() => setCorrectOptionIndex(null)}
                      className="text-[11px] text-zinc-400 hover:text-zinc-600"
                    >
                      No answer key yet
                    </button>
                  </div>
                  <div className="space-y-2">
                    {options.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="correct_option_idx"
                          checked={correctOptionIndex === idx}
                          onChange={() => setCorrectOptionIndex(idx)}
                          aria-label={`Mark option ${String.fromCharCode(65 + idx)} correct`}
                        />
                        <span className="w-5 font-mono text-xs font-semibold text-zinc-500">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) => {
                            const next = [...options];
                            next[idx] = e.target.value;
                            setOptions(next);
                          }}
                          placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                          className="input-control flex-1 px-3 py-1.5 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Answer / Marking Scheme
                </label>
                <textarea
                  rows={2}
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  placeholder="Optional exact answer or key marking points"
                  className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Detailed Explanation / Step-by-Step Working
                </label>
                <textarea
                  rows={2}
                  value={explanationText}
                  onChange={(e) => setExplanationText(e.target.value)}
                  placeholder="Optional step-by-step explanation shown when checking answer"
                  className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={importantFlag}
                    onChange={(e) => setImportantFlag(e.target.checked)}
                  />
                  Mark as Important Question
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={starredFlag}
                    onChange={(e) => setStarredFlag(e.target.checked)}
                  />
                  Add to Favourites
                </label>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press accent-bg rounded-xl px-5 py-2 text-xs font-semibold text-white"
              >
                {editingId ? 'Update Question' : 'Save Question'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
