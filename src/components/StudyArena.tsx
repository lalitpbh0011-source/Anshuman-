import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileUp,
  Filter,
  GraduationCap,
  Layers,
  Play,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { PYQ_OFFICIAL_REFERENCES, VERIFIED_PRACTICE_BANK } from '../data/cbsePracticeBank';
import { db, upsertArenaBookmark } from '../db/database';
import { createId, formatDateLabel, getLocalDateKey } from '../lib/dateUtils';
import {
  generateOfflinePracticeSet,
  parseImportedPyqText,
} from '../lib/practiceGenerator';
import { SubjectIconTile } from '../lib/subjectTheme';
import type {
  AppSettings,
  ArenaAttemptRecord,
  ArenaBookmark,
  ArenaBookmarkCategory,
  ArenaQuestion,
  ArenaQuestionType,
  Chapter,
  MockTestAttemptRecord,
  NotebookNoteRecord,
  PaperRepositoryEntry,
  PracticeSetAnswer,
  PracticeSetRecord,
  PyqCollection,
  QuestionDifficulty,
  Subject,
} from '../types/study';
import { PyqRepositoryPanel } from './PyqRepositoryPanel';
import { QuestionRunner } from './QuestionRunner';
import { StudyArenaAnalytics } from './StudyArenaAnalytics';

type ArenaTab = 'practice' | 'pyq' | 'generator' | 'bank' | 'revision' | 'analytics';

const QUESTION_TYPE_LABELS: Record<ArenaQuestionType, string> = {
  mcq: 'MCQ',
  assertion_reason: 'Assertion & Reason',
  vsa: 'Very Short Answer',
  sa: 'Short Answer',
  la: 'Long Answer',
  case_based: 'Case-Based',
  competency: 'Competency-Based',
  numerical: 'Numerical',
  diagram_based: 'Diagram-Based',
  map_based: 'Map-Based',
  source_based: 'Source-Based',
};

const BOOKMARK_CATEGORIES: Array<{ id: ArenaBookmarkCategory; label: string; color: string }> = [
  { id: 'difficult', label: 'Difficult Questions', color: '#DC2626' },
  { id: 'revise', label: 'Questions to Revise', color: '#D97716' },
  { id: 'incorrect', label: 'Incorrectly Answered', color: '#C13D7C' },
  { id: 'important_board', label: 'Important Board Qs', color: '#315EEA' },
  { id: 'teacher_assigned', label: 'Teacher Assigned', color: '#078C99' },
  { id: 'favourite', label: 'Favourites', color: '#8051C9' },
];

interface StudyArenaProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  arenaQuestions: ArenaQuestion[];
  arenaAttempts: ArenaAttemptRecord[];
  arenaBookmarks: ArenaBookmark[];
  practiceSets: PracticeSetRecord[];
  mockAttempts: MockTestAttemptRecord[];
  notebookNotes: NotebookNoteRecord[];
  paperRepo?: PaperRepositoryEntry[];
  pyqCollections?: PyqCollection[];
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onNavigateMockTests: () => void;
}

export const StudyArena: React.FC<StudyArenaProps> = ({
  settings,
  subjects,
  chapters,
  arenaQuestions,
  arenaAttempts,
  arenaBookmarks,
  practiceSets,
  mockAttempts,
  notebookNotes,
  paperRepo = [],
  pyqCollections = [],
  onUpdateSettings,
  onNavigateMockTests,
}) => {
  const { notify } = useToast();
  const todayKey = getLocalDateKey();

  const [tab, setTab] = useState<ArenaTab>('practice');
  const [activeSetId, setActiveSetId] = useState<string | null>(null);

  // Practice Library Filters (with pagination so rendering stays lightweight)
  const [pSubject, setPSubject] = useState('all');
  const [pChapter, setPChapter] = useState('all');
  const [pType, setPType] = useState<'all' | ArenaQuestionType>('all');
  const [pDiff, setPDiff] = useState<'all' | QuestionDifficulty>('all');
  const [pSearch, setPSearch] = useState('');
  const [pDebouncedSearch, setPDebouncedSearch] = useState('');
  const [pPage, setPPage] = useState(1);
  const PAGE_SIZE = 12;

  // PYQ Filters + Import modal
  const [pyqSubject, setPyqSubject] = useState('all');
  const [pyqYear, setPyqYear] = useState<string>('all');
  const [pyqMarks, setPyqMarks] = useState<string>('all');
  const [pyqSearch, setPyqSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [impSubject, setImpSubject] = useState(subjects[0]?.id ?? 'subj_math_041');
  const [impChapter, setImpChapter] = useState('');
  const [impYear, setImpYear] = useState('2025');
  const [impPaperRef, setImpPaperRef] = useState('');
  const [impSourceLabel, setImpSourceLabel] = useState('CBSE Official Paper (Student Imported)');
  const [impRawText, setImpRawText] = useState('');
  const [impError, setImpError] = useState<string | null>(null);

  // Generator state
  const [genSubject, setGenSubject] = useState(subjects[0]?.id ?? 'subj_math_041');
  const [genChapter, setGenChapter] = useState('');
  const [genTopic, setGenTopic] = useState('');
  const [genDifficulty, setGenDifficulty] = useState<'mixed' | QuestionDifficulty>('mixed');
  const [genFormat, setGenFormat] = useState<'mixed' | ArenaQuestionType>('mixed');
  const [genCount, setGenCount] = useState(6);
  const [genMarks, setGenMarks] = useState(3);
  const [genTimer, setGenTimer] = useState(true);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);

  // Personal Question Bank state
  const [bankCat, setBankCat] = useState<'all' | ArenaBookmarkCategory>('all');
  const [editingBmId, setEditingBmId] = useState<string | null>(null);
  const [bmNoteDraft, setBmNoteDraft] = useState('');
  const [bmTagsDraft, setBmTagsDraft] = useState('');
  const [bmReminderDraft, setBmReminderDraft] = useState('');
  const [bmLinkedNoteId, setBmLinkedNoteId] = useState('');

  // Revision interval config
  const [intervalDraft, setIntervalDraft] = useState((settings.revisionIntervals ?? [1, 3, 7, 14, 30]).join(', '));

  // Debounce search
  useEffect(() => {
    const t = window.setTimeout(() => setPDebouncedSearch(pSearch.trim().toLowerCase()), 180);
    return () => window.clearTimeout(t);
  }, [pSearch]);

  // Check if optional server AI endpoint is configured (non-blocking)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.aiConfigured) setAiAvailable(true);
      })
      .catch(() => {
        // Offline / unavailable — offline verified generator stays ready
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Combined question pool: verified original bank + student-imported/custom items
  const allBankQuestions = useMemo(
    () => [...VERIFIED_PRACTICE_BANK, ...arenaQuestions],
    [arenaQuestions]
  );

  const importedPyqs = useMemo(
    () => allBankQuestions.filter((q) => q.origin === 'user_imported_pyq'),
    [allBankQuestions]
  );

  const bookmarkedIds = useMemo(
    () => new Set(arenaBookmarks.map((b) => b.questionId)),
    [arenaBookmarks]
  );

  const attemptedIds = useMemo(
    () => new Set(arenaAttempts.map((a) => a.questionId)),
    [arenaAttempts]
  );

  // Filtered practice bank
  const filteredPractice = useMemo(() => {
    return allBankQuestions.filter((q) => {
      if (pSubject !== 'all' && q.subjectId !== pSubject) return false;
      if (pChapter !== 'all' && q.chapterId !== pChapter) return false;
      if (pType !== 'all' && q.questionType !== pType) return false;
      if (pDiff !== 'all' && q.difficulty !== pDiff) return false;
      if (pDebouncedSearch) {
        const hay = `${q.question} ${q.chapterName} ${q.topic} ${q.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(pDebouncedSearch)) return false;
      }
      return true;
    });
  }, [allBankQuestions, pSubject, pChapter, pType, pDiff, pDebouncedSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredPractice.length / PAGE_SIZE));
  const pagedPractice = useMemo(
    () => filteredPractice.slice((pPage - 1) * PAGE_SIZE, pPage * PAGE_SIZE),
    [filteredPractice, pPage]
  );

  // Latest attempt per question for Smart Revision Engine
  const latestAttemptByQ = useMemo(() => {
    const map = new Map<string, ArenaAttemptRecord>();
    for (const a of [...arenaAttempts].sort((x, y) => x.attemptedAt - y.attemptedAt)) {
      map.set(a.questionId, a);
    }
    return map;
  }, [arenaAttempts]);

  const dueRevisionAttempts = useMemo(
    () =>
      Array.from(latestAttemptByQ.values()).filter(
        (a) => !a.mastered && a.nextReviewDate && a.nextReviewDate <= todayKey
      ),
    [latestAttemptByQ, todayKey]
  );

  const incorrectAttempts = useMemo(
    () => Array.from(latestAttemptByQ.values()).filter((a) => a.isCorrect === false),
    [latestAttemptByQ]
  );

  const masteredAttempts = useMemo(
    () => Array.from(latestAttemptByQ.values()).filter((a) => a.mastered),
    [latestAttemptByQ]
  );

  // Active Practice Session (restorable after refresh!)
  const activeSet = useMemo(
    () => practiceSets.find((s) => s.id === activeSetId) ?? null,
    [practiceSets, activeSetId]
  );

  const inProgressSets = useMemo(
    () => practiceSets.filter((s) => s.status === 'in_progress').sort((a, b) => b.updatedAt - a.updatedAt),
    [practiceSets]
  );

  const launchPracticeSession = async (params: {
    title: string;
    mode: PracticeSetRecord['mode'];
    subjectId: string | null;
    chapterId: string | null;
    questions: ArenaQuestion[];
    timerEnabled: boolean;
    minutes?: number;
  }) => {
    if (params.questions.length === 0) {
      notify({ title: 'No questions available', message: 'Adjust filters or generate a practice set.', tone: 'warning' });
      return;
    }
    const now = Date.now();
    const record: PracticeSetRecord = {
      id: createId('pset'),
      title: params.title,
      mode: params.mode,
      subjectId: params.subjectId,
      chapterId: params.chapterId,
      questions: params.questions,
      currentIndex: 0,
      answers: {},
      timerEnabled: params.timerEnabled,
      durationSeconds: (params.minutes ?? Math.max(10, params.questions.length * 3)) * 60,
      elapsedSeconds: 0,
      status: 'in_progress',
      startedAt: now,
      updatedAt: now,
      completedAt: null,
    };
    await db.practiceSets.add(record);
    setActiveSetId(record.id);
  };

  const handleUpdateActiveSet = async (patch: {
    currentIndex?: number;
    answers?: Record<string, PracticeSetAnswer>;
    elapsedSeconds?: number;
  }) => {
    if (!activeSet) return;
    await db.practiceSets.update(activeSet.id, {
      ...patch,
      updatedAt: Date.now(),
    });
  };

  const handleFinishActiveSet = async () => {
    if (!activeSet) return;
    await db.practiceSets.update(activeSet.id, {
      status: 'completed',
      completedAt: Date.now(),
      updatedAt: Date.now(),
    });
    notify({
      title: 'Session completed',
      message: 'All answers saved. Review explanations below anytime.',
      tone: 'success',
    });
  };

  const handleGenerateOffline = async () => {
    const qs = generateOfflinePracticeSet(
      {
        subjectId: genSubject,
        chapterId: genChapter || null,
        topicFilter: genTopic.trim() || undefined,
        difficulty: genDifficulty,
        questionFormat: genFormat,
        count: genCount,
        marksPerQuestion: genMarks,
      },
      subjects,
      chapters,
      arenaQuestions
    );
    const subjName = subjects.find((s) => s.id === genSubject)?.shortName ?? 'Practice';
    const chName = genChapter ? chapters.find((c) => c.id === genChapter)?.name : 'All Chapters';
    await launchPracticeSession({
      title: `${subjName} Practice Set — ${chName}`,
      mode: 'generator',
      subjectId: genSubject,
      chapterId: genChapter || null,
      questions: qs,
      timerEnabled: genTimer,
    });
  };

  const handleOptionalAiGenerate = async () => {
    setAiGenerating(true);
    try {
      const subjName = subjects.find((s) => s.id === genSubject)?.name ?? 'Subject';
      const chName = genChapter ? chapters.find((c) => c.id === genChapter)?.name : 'Full syllabus';
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'practice_questions',
          prompt: `Generate ${Math.min(5, genCount)} original CBSE Class 10 ${genDifficulty} ${genFormat === 'mixed' ? 'mixed format' : genFormat} practice questions strictly from ${subjName} — ${chName}${genTopic ? ` (topic: ${genTopic})` : ''}. Return concise JSON array with keys: question, questionType, answer, marks, steps.`,
        }),
      });
      if (!res.ok) throw new Error('AI unavailable');
      const data = (await res.json()) as { reply?: string };
      const raw = data.reply || '';
      const jsonMatch = raw.match(/\[[\s\S]*\]/);
      if (!jsonMatch) {
        notify({
          title: 'Using verified offline generator instead',
          message: 'AI response could not be structured safely. Launched offline set.',
          tone: 'info',
        });
        await handleGenerateOffline();
        return;
      }
      const parsed = JSON.parse(jsonMatch[0]) as Array<Record<string, unknown>>;
      const built: ArenaQuestion[] = parsed
        .filter((it) => typeof it?.question === 'string' && it.question.trim())
        .map((it, idx) => ({
          id: createId('gen_ai'),
          className: 'Class 10',
          subjectId: genSubject,
          chapterId: genChapter || null,
          chapterName: chName || subjName,
          topic: genTopic || chName || subjName,
          questionType: 'sa',
          difficulty: genDifficulty === 'mixed' ? 'medium' : genDifficulty,
          marks: Number(it.marks) > 0 ? Number(it.marks) : genMarks,
          examYear: null,
          origin: 'generated_ai',
          sourceLabel: 'AI-Generated Practice Question (Verify Answer Key)',
          question: String(it.question),
          answer: String(it.answer || 'Cross-check with NCERT textbook.'),
          steps: Array.isArray(it.steps) ? it.steps.map(String) : undefined,
          tags: ['ai-generated', 'practice'],
          verifiedKey: false,
          createdAt: Date.now() + idx,
        }));
      if (built.length === 0) throw new Error('Empty AI set');
      await launchPracticeSession({
        title: `${subjName} AI Practice Set — ${chName}`,
        mode: 'generator',
        subjectId: genSubject,
        chapterId: genChapter || null,
        questions: built,
        timerEnabled: genTimer,
      });
    } catch {
      notify({
        title: 'AI service unavailable',
        message: 'Falling back to verified offline practice generator.',
        tone: 'info',
      });
      await handleGenerateOffline();
    } finally {
      setAiGenerating(false);
    }
  };

  const handleImportPyqs = async (e: React.FormEvent) => {
    e.preventDefault();
    setImpError(null);
    const chObj = chapters.find((c) => c.id === impChapter);
    const res = parseImportedPyqText(impRawText, {
      subjectId: impSubject,
      chapterId: impChapter || null,
      chapterName: chObj?.name ?? (subjects.find((s) => s.id === impSubject)?.shortName ?? 'General'),
      examYear: Number(impYear) >= 2000 ? Number(impYear) : null,
      sourceLabel: impSourceLabel.trim() || 'Student-Imported PYQ',
      paperRef: impPaperRef.trim() || undefined,
    });
    if (res.error) {
      setImpError(res.error);
      return;
    }
    await db.arenaQuestions.bulkAdd(res.questions);
    setImpRawText('');
    setImportOpen(false);
    notify({
      title: `Imported ${res.questions.length} PYQ${res.questions.length === 1 ? '' : 's'}`,
      message: 'Saved offline in your local CBSE PYQ Library.',
      tone: 'success',
    });
  };

  const handleSaveIntervals = async () => {
    const parsed = intervalDraft
      .split(',')
      .map((s) => Math.round(Number(s.trim())))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 180);
    if (parsed.length === 0) return;
    await onUpdateSettings({ revisionIntervals: parsed });
    notify({
      title: 'Spaced repetition updated',
      message: `Intervals: ${parsed.join(', ')} days`,
      tone: 'success',
    });
  };

  const filteredBookmarks = useMemo(
    () => arenaBookmarks.filter((b) => bankCat === 'all' || b.category === bankCat),
    [arenaBookmarks, bankCat]
  );

  // If user is actively solving a session, show distraction-free QuestionRunner
  if (activeSet) {
    return (
      <QuestionRunner
        title={activeSet.title}
        mode={activeSet.mode}
        sessionId={activeSet.id}
        questions={activeSet.questions}
        subjects={subjects}
        currentIndex={activeSet.currentIndex}
        answers={activeSet.answers}
        timerEnabled={activeSet.timerEnabled}
        durationSeconds={activeSet.durationSeconds}
        elapsedSeconds={activeSet.elapsedSeconds}
        isCompleted={activeSet.status === 'completed'}
        bookmarkedIds={bookmarkedIds}
        revisionIntervals={settings.revisionIntervals}
        onChangeState={(patch) => void handleUpdateActiveSet(patch)}
        onFinish={handleFinishActiveSet}
        onExit={() => setActiveSetId(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Arena Header */}
      <header className="surface-card flex flex-col gap-4 p-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold text-[#315EEA]">CBSE Class 10 Practice Ecosystem</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
            Study Arena
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
            Verified practice questions, official PYQ links &amp; imports, offline generator, spaced revision, and analytics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('generator')}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white/80 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-white dark:border-white/12 dark:bg-white/[0.06] dark:text-zinc-200"
          >
            <Wand2 className="h-3.5 w-3.5 text-[#8051C9]" strokeWidth={1.85} />
            Generate Set
          </button>
          <button
            type="button"
            onClick={onNavigateMockTests}
            className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
          >
            <GraduationCap className="h-3.5 w-3.5" strokeWidth={1.85} />
            Open Mock Tests
          </button>
        </div>
      </header>

      {/* Active Resumable Practice Sessions */}
      {inProgressSets.length > 0 && (
        <section className="surface-card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="text-xs text-zinc-700 dark:text-zinc-200">
            <strong>{inProgressSets.length} unfinished practice session{inProgressSets.length === 1 ? '' : 's'}</strong>{' '}
            autosaved locally — resume right where you left off.
          </div>
          <div className="flex flex-wrap gap-2">
            {inProgressSets.slice(0, 2).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSetId(s.id)}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA]/15 px-3 py-1.5 text-xs font-semibold text-[#315EEA] hover:bg-[#315EEA]/25"
              >
                <Play className="h-3 w-3" strokeWidth={2} />
                Resume: {s.title.slice(0, 26)} ({Object.keys(s.answers).length}/{s.questions.length})
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Segmented Navigation Tabs */}
      <nav className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-200/80 bg-zinc-100/80 p-1.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
        {(
          [
            ['practice', 'Question Practice', Layers],
            ['pyq', 'CBSE PYQ Library', GraduationCap],
            ['generator', 'Question Generator', Wand2],
            ['bank', `Personal Bank (${arenaBookmarks.length})`, Bookmark],
            ['revision', `Smart Revision (${dueRevisionAttempts.length})`, RotateCw],
            ['analytics', 'Learning Analytics', BarChart3],
          ] as Array<[ArenaTab, string, React.ComponentType<{ className?: string; strokeWidth?: number }>]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`btn-press inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap ${
              tab === id
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-[#131722] dark:text-zinc-50'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={1.85} />
            {label}
          </button>
        ))}
      </nav>

      {/* ==================== TAB 1: QUESTION PRACTICE ==================== */}
      {tab === 'practice' && (
        <div className="space-y-4">
          <div className="surface-card space-y-3 p-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" strokeWidth={1.8} />
                <input
                  type="text"
                  value={pSearch}
                  onChange={(e) => {
                    setPSearch(e.target.value);
                    setPPage(1);
                  }}
                  placeholder="Search questions, chapters, topics, tags..."
                  className="input-control w-full py-2 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={pSubject}
                onChange={(e) => {
                  setPSubject(e.target.value);
                  setPChapter('all');
                  setPPage(1);
                }}
                className="input-control px-3 py-2 text-xs"
              >
                <option value="all">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.shortName}</option>
                ))}
              </select>
              <select
                value={pType}
                onChange={(e) => {
                  setPType(e.target.value as 'all' | ArenaQuestionType);
                  setPPage(1);
                }}
                className="input-control px-3 py-2 text-xs"
              >
                <option value="all">All Question Types</option>
                {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <select
                value={pDiff}
                onChange={(e) => {
                  setPDiff(e.target.value as 'all' | QuestionDifficulty);
                  setPPage(1);
                }}
                className="input-control px-3 py-2 text-xs"
              >
                <option value="all">All Difficulties</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Challenging</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <div className="flex items-center gap-2">
                <Filter className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{filteredPractice.length} questions found</span>
                {pSubject !== 'all' && (
                  <select
                    value={pChapter}
                    onChange={(e) => {
                      setPChapter(e.target.value);
                      setPPage(1);
                    }}
                    className="input-control max-w-[210px] px-2 py-1 text-[11px]"
                  >
                    <option value="all">All Chapters</option>
                    {chapters
                      .filter((c) => c.subjectId === pSubject)
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                  </select>
                )}
              </div>
              <button
                type="button"
                disabled={filteredPractice.length === 0}
                onClick={() =>
                  void launchPracticeSession({
                    title: `Filtered Practice (${Math.min(15, filteredPractice.length)} Qs)`,
                    mode: 'practice',
                    subjectId: pSubject === 'all' ? null : pSubject,
                    chapterId: pChapter === 'all' ? null : pChapter,
                    questions: filteredPractice.slice(0, 15),
                    timerEnabled: true,
                  })
                }
                className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" strokeWidth={2} />
                Start Practice Session
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {pagedPractice.map((q) => {
              const subj = subjects.find((s) => s.id === q.subjectId);
              const attempted = attemptedIds.has(q.id);
              const saved = bookmarkedIds.has(q.id);
              return (
                <article key={q.id} className="surface-card flex flex-col justify-between gap-3 p-5">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {subj && <SubjectIconTile subject={subj} size="sm" />}
                        <div className="min-w-0 text-[11px] text-zinc-500 dark:text-zinc-400">
                          <span className="font-semibold" style={{ color: subj?.color ?? '#315EEA' }}>
                            {subj?.shortName ?? 'CBSE'}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span className="truncate">{q.chapterName}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono font-semibold tabular-nums">{q.marks}m</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void upsertArenaBookmark({ question: q, category: 'revise' }).then(() =>
                            notify({ title: 'Saved to Personal Bank', message: q.topic, tone: 'success', durationMs: 2000 })
                          )
                        }
                        className={`rounded-lg p-1 ${saved ? 'text-[#315EEA]' : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'}`}
                        title="Bookmark to Personal Question Bank"
                      >
                        <Bookmark className="h-4 w-4" fill={saved ? 'currentColor' : 'none'} strokeWidth={1.8} />
                      </button>
                    </div>
                    <p className="line-clamp-3 text-sm font-medium leading-relaxed text-zinc-900 dark:text-zinc-50">
                      {q.question}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {QUESTION_TYPE_LABELS[q.questionType]} · {q.difficulty} · {q.origin === 'user_imported_pyq' ? `Imported PYQ (${q.examYear ?? '—'})` : 'Practice Bank'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-zinc-200/70 pt-3 dark:border-white/[0.06]">
                    <span className={`text-[11px] font-semibold ${attempted ? 'text-[#159653]' : 'text-zinc-400'}`}>
                      {attempted ? 'Attempted' : 'Unattempted'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void launchPracticeSession({
                          title: `${q.chapterName} — ${q.topic}`,
                          mode: q.origin === 'user_imported_pyq' ? 'pyq' : 'practice',
                          subjectId: q.subjectId,
                          chapterId: q.chapterId,
                          questions: [q],
                          timerEnabled: false,
                        })
                      }
                      className="btn-press accent-text inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                    >
                      Solve with Solution
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-zinc-500">
              <span>Page {pPage} of {totalPages}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pPage <= 1}
                  onClick={() => setPPage((p) => p - 1)}
                  className="btn-press rounded-lg border border-zinc-200 px-3 py-1 disabled:opacity-40 dark:border-white/10"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pPage >= totalPages}
                  onClick={() => setPPage((p) => p + 1)}
                  className="btn-press rounded-lg border border-zinc-200 px-3 py-1 disabled:opacity-40 dark:border-white/10"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: CBSE PYQ LIBRARY ==================== */}
      {tab === 'pyq' && (
        <div className="space-y-5">
          {/* PYQ Completion Dashboard */}
          <div className="surface-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                CBSE Previous Year Question Library
              </h2>
              <p className="max-w-2xl text-xs text-zinc-600 dark:text-zinc-300">
                Links directly to official authorised CBSE portals &amp; marking schemes (no invented PYQs or copyrighted full-paper copies). Import your downloaded PYQ items below for interactive solving, search, and completion tracking.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="btn-press accent-bg inline-flex items-center gap-1.5 self-start rounded-xl px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5" strokeWidth={1.85} />
              Import PYQ Questions
            </button>
          </div>

          <PyqRepositoryPanel
            subjects={subjects}
            paperRepo={paperRepo}
            arenaQuestions={arenaQuestions}
            pyqCollections={pyqCollections}
            onNavigateMockTests={onNavigateMockTests}
            onStartQuestions={(title, qs) =>
              launchPracticeSession({
                title,
                mode: 'pyq',
                subjectId: null,
                chapterId: null,
                questions: qs,
                timerEnabled: false,
              })
            }
          />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="surface-card p-4">
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Official Paper References</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#315EEA] tabular-nums">
                {PYQ_OFFICIAL_REFERENCES.length}
              </p>
            </div>
            <div className="surface-card p-4">
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Imported PYQ Items</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#8051C9] tabular-nums">
                {importedPyqs.length}
              </p>
            </div>
            <div className="surface-card p-4">
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Attempted PYQs</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#159653] tabular-nums">
                {importedPyqs.filter((q) => attemptedIds.has(q.id)).length}
              </p>
            </div>
            <div className="surface-card p-4">
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">PYQ Completion</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#D97716] tabular-nums">
                {importedPyqs.length > 0
                  ? `${Math.round((importedPyqs.filter((q) => attemptedIds.has(q.id)).length / importedPyqs.length) * 100)}%`
                  : '0%'}
              </p>
            </div>
          </div>

          {/* Official CBSE Authorised References */}
          <div className="surface-card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                Authorised Official CBSE Archives &amp; Marking Schemes
              </h3>
              <div className="flex flex-wrap gap-2">
                <select
                  value={pyqSubject}
                  onChange={(e) => setPyqSubject(e.target.value)}
                  className="input-control px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All 6 Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.shortName}</option>
                  ))}
                </select>
                <select
                  value={pyqYear}
                  onChange={(e) => setPyqYear(e.target.value)}
                  className="input-control px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All Years</option>
                  <option value="2025">2025</option>
                  <option value="2024">2024</option>
                  <option value="2023">2023</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {PYQ_OFFICIAL_REFERENCES.filter(
                (r) =>
                  (pyqSubject === 'all' || r.subjectId === pyqSubject) &&
                  (pyqYear === 'all' || String(r.year) === pyqYear)
              ).map((ref) => {
                const subj = subjects.find((s) => s.id === ref.subjectId);
                return (
                  <div key={ref.id} className="surface-subtle flex flex-col justify-between gap-2.5 p-4">
                    <div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span className="font-semibold" style={{ color: subj?.color ?? '#315EEA' }}>
                          {subj?.shortName}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{ref.year}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{ref.paperType}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">{ref.marksTotal} marks</span>
                      </div>
                      <h4 className="mt-1 font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                        {ref.title}
                      </h4>
                      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">{ref.chapterFocus}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                      <a
                        href={ref.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="accent-text inline-flex items-center gap-1 font-semibold hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.85} />
                        Open Official Portal
                      </a>
                      {ref.markingSchemeUrl && (
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Includes Marking Scheme PDF link
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Student-Imported PYQs */}
          <div className="surface-card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                Your Imported PYQ Items ({importedPyqs.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={pyqSearch}
                  onChange={(e) => setPyqSearch(e.target.value)}
                  placeholder="Search imported PYQs..."
                  className="input-control px-3 py-1.5 text-xs"
                />
                <select
                  value={pyqMarks}
                  onChange={(e) => setPyqMarks(e.target.value)}
                  className="input-control px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All Marks</option>
                  <option value="1">1 mark</option>
                  <option value="2">2 marks</option>
                  <option value="3">3 marks</option>
                  <option value="4">4 marks</option>
                  <option value="5">5 marks</option>
                </select>
              </div>
            </div>

            {importedPyqs.length === 0 ? (
              <div className="surface-subtle py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No PYQ questions imported yet. Click <strong>Import PYQ Questions</strong> above to add individual questions &amp; marking schemes from your official PDFs.
              </div>
            ) : (
              <div className="space-y-2.5">
                {importedPyqs
                  .filter(
                    (q) =>
                      (pyqSubject === 'all' || q.subjectId === pyqSubject) &&
                      (pyqYear === 'all' || String(q.examYear) === pyqYear) &&
                      (pyqMarks === 'all' || String(q.marks) === pyqMarks) &&
                      (!pyqSearch.trim() ||
                        `${q.question} ${q.chapterName} ${q.paperRef ?? ''}`
                          .toLowerCase()
                          .includes(pyqSearch.toLowerCase()))
                  )
                  .map((q) => (
                    <div key={q.id} className="surface-subtle flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {q.examYear ?? 'Year N/A'} · {q.chapterName} · {q.marks}m · {attemptedIds.has(q.id) ? 'Attempted' : 'Unattempted'}
                        </p>
                        <p className="mt-1 font-medium text-zinc-900 dark:text-zinc-100">{q.question}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void launchPracticeSession({
                              title: `PYQ ${q.examYear ?? ''} — ${q.chapterName}`,
                              mode: 'pyq',
                              subjectId: q.subjectId,
                              chapterId: q.chapterId,
                              questions: [q],
                              timerEnabled: false,
                            })
                          }
                          className="btn-press accent-bg rounded-lg px-3 py-1.5 font-semibold text-white"
                        >
                          Solve
                        </button>
                        <button
                          type="button"
                          onClick={() => void db.arenaQuestions.delete(q.id)}
                          className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                          title="Delete imported item"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: UNLIMITED QUESTION GENERATOR ==================== */}
      {tab === 'generator' && (
        <section className="surface-card space-y-5 p-6">
          <div>
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Unlimited Practice Question Generator
            </h2>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
              Creates duplicate-free practice sets strictly inside your selected syllabus chapter with mathematically verified offline solutions for Maths &amp; Science. All generated items are transparently labeled as practice questions (never official PYQs).
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Subject</label>
              <select
                value={genSubject}
                onChange={(e) => {
                  setGenSubject(e.target.value);
                  setGenChapter('');
                }}
                className="input-control mt-1 w-full px-3 py-2 text-xs"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Chapter (Syllabus Locked)</label>
              <select
                value={genChapter}
                onChange={(e) => setGenChapter(e.target.value)}
                className="input-control mt-1 w-full px-3 py-2 text-xs"
              >
                <option value="">All chapters in subject</option>
                {chapters
                  .filter((c) => c.subjectId === genSubject)
                  .map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Difficulty</label>
              <select
                value={genDifficulty}
                onChange={(e) => setGenDifficulty(e.target.value as 'mixed' | QuestionDifficulty)}
                className="input-control mt-1 w-full px-3 py-2 text-xs"
              >
                <option value="mixed">Balanced Mix</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Challenging / HOTS</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Question Format</label>
              <select
                value={genFormat}
                onChange={(e) => setGenFormat(e.target.value as 'mixed' | ArenaQuestionType)}
                className="input-control mt-1 w-full px-3 py-2 text-xs"
              >
                <option value="mixed">Mixed Board Pattern</option>
                {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Topic Keyword (optional)</label>
              <input
                type="text"
                value={genTopic}
                onChange={(e) => setGenTopic(e.target.value)}
                placeholder="e.g. Discriminant, Ohm's Law"
                className="input-control mt-1 w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Number of Questions</label>
              <input
                type="number"
                min={2}
                max={25}
                value={genCount}
                onChange={(e) => setGenCount(Math.min(25, Math.max(2, Number(e.target.value) || 5)))}
                className="input-control mt-1 w-full px-3 py-2 font-mono text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Marks per Subjective Q</label>
              <select
                value={genMarks}
                onChange={(e) => setGenMarks(Number(e.target.value))}
                className="input-control mt-1 w-full px-3 py-2 font-mono text-xs tabular-nums"
              >
                {[1, 2, 3, 4, 5].map((m) => (
                  <option key={m} value={m}>{m} {m === 1 ? 'mark' : 'marks'}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-200">
                <input
                  type="checkbox"
                  checked={genTimer}
                  onChange={(e) => setGenTimer(e.target.checked)}
                />
                Enable session countdown timer
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-zinc-200/70 pt-4 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => void handleGenerateOffline()}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold text-white"
            >
              <Wand2 className="h-4 w-4" strokeWidth={1.85} />
              Generate Verified Practice Set (Offline)
            </button>

            {aiAvailable && (
              <button
                type="button"
                disabled={aiGenerating}
                onClick={() => void handleOptionalAiGenerate()}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-[#8051C9]/40 bg-[#8051C9]/14 px-4 py-2.5 text-xs font-semibold text-[#8051C9] hover:bg-[#8051C9]/22 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" strokeWidth={1.85} />
                {aiGenerating ? 'Generating...' : 'Generate Extra Set with AI'}
              </button>
            )}
            {!aiAvailable && (
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Running 100% locally via verified offline solvers (zero API key required).
              </span>
            )}
          </div>
        </section>
      )}

      {/* ==================== TAB 4: PERSONAL QUESTION BANK ==================== */}
      {tab === 'bank' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setBankCat('all')}
              className={`btn-press rounded-lg px-3 py-1.5 text-xs font-semibold ${
                bankCat === 'all' ? 'accent-bg text-white' : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300'
              }`}
            >
              All Saved ({arenaBookmarks.length})
            </button>
            {BOOKMARK_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setBankCat(cat.id)}
                className={`btn-press rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  bankCat === cat.id ? 'text-white' : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300'
                }`}
                style={bankCat === cat.id ? { backgroundColor: cat.color } : undefined}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {filteredBookmarks.length === 0 ? (
            <div className="surface-card py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No saved questions in this category yet. Click <strong>Save</strong> inside any question to build your personal revision bank.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredBookmarks.map((bm) => {
                const isEditing = editingBmId === bm.id;
                const linkedNote = notebookNotes.find((n) => n.id === bm.attachedNoteId);
                return (
                  <article key={bm.id} className="surface-card space-y-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {bm.questionSnapshot.chapterName} · {bm.questionSnapshot.marks}m · Category: <strong className="text-[#315EEA]">{bm.category.replace('_', ' ')}</strong>
                          {bm.reminderDate && ` · Reminder: ${formatDateLabel(bm.reminderDate)}`}
                        </p>
                        <p className="mt-1 text-sm font-medium text-zinc-900 dark:text-zinc-50">
                          {bm.questionSnapshot.question}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void launchPracticeSession({
                              title: `Reattempt — ${bm.questionSnapshot.topic}`,
                              mode: 'revision',
                              subjectId: bm.subjectId,
                              chapterId: bm.chapterId,
                              questions: [bm.questionSnapshot],
                              timerEnabled: false,
                            })
                          }
                          className="btn-press accent-bg rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Reattempt
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingBmId(null);
                            } else {
                              setEditingBmId(bm.id);
                              setBmNoteDraft(bm.personalExplanation);
                              setBmTagsDraft(bm.tags.join(', '));
                              setBmReminderDraft(bm.reminderDate ?? '');
                              setBmLinkedNoteId(bm.attachedNoteId ?? '');
                            }
                          }}
                          className="btn-press rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 dark:border-white/10 dark:text-zinc-300"
                        >
                          {isEditing ? 'Close' : 'Edit Notes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void db.arenaBookmarks.delete(bm.id)}
                          className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </button>
                      </div>
                    </div>

                    {(bm.personalExplanation || bm.tags.length > 0 || linkedNote) && !isEditing && (
                      <div className="surface-subtle space-y-1 p-3 text-xs text-zinc-600 dark:text-zinc-300">
                        {bm.personalExplanation && <p>{bm.personalExplanation}</p>}
                        <p className="text-[11px] text-zinc-400">
                          {bm.tags.length > 0 && `Tags: ${bm.tags.join(', ')}`}
                          {linkedNote && ` · Attached note: ${linkedNote.title}`}
                        </p>
                      </div>
                    )}

                    {isEditing && (
                      <div className="surface-subtle space-y-2.5 p-4 text-xs">
                        <textarea
                          rows={2}
                          value={bmNoteDraft}
                          onChange={(e) => setBmNoteDraft(e.target.value)}
                          placeholder="Your personal explanation, shortcut trick, or reminder..."
                          className="input-control w-full px-3 py-2 text-xs"
                        />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={bmTagsDraft}
                            onChange={(e) => setBmTagsDraft(e.target.value)}
                            placeholder="Tags (comma separated)"
                            className="input-control px-3 py-1.5 text-xs"
                          />
                          <input
                            type="date"
                            value={bmReminderDraft}
                            onChange={(e) => setBmReminderDraft(e.target.value)}
                            className="input-control px-3 py-1.5 text-xs"
                          />
                          <select
                            value={bmLinkedNoteId}
                            onChange={(e) => setBmLinkedNoteId(e.target.value)}
                            className="input-control px-3 py-1.5 text-xs"
                          >
                            <option value="">Attach Digital Note (optional)</option>
                            {notebookNotes.map((n) => (
                              <option key={n.id} value={n.id}>{n.title}</option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await db.arenaBookmarks.update(bm.id, {
                              personalExplanation: bmNoteDraft.trim(),
                              tags: bmTagsDraft.split(',').map((t) => t.trim()).filter(Boolean),
                              reminderDate: bmReminderDraft || null,
                              attachedNoteId: bmLinkedNoteId || null,
                              updatedAt: Date.now(),
                            });
                            setEditingBmId(null);
                            notify({ title: 'Personal note saved', message: 'Updated in Personal Question Bank.', tone: 'success' });
                          }}
                          className="btn-press rounded-lg bg-[#159653] px-3.5 py-1.5 font-semibold text-white"
                        >
                          Save Details
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 5: SMART REVISION ENGINE ==================== */}
      {tab === 'revision' && (
        <div className="space-y-5">
          <div className="surface-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Smart Spaced-Repetition Engine
              </h2>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
                Driven strictly by real attempt accuracy. Questions require 2 consecutive correct answers to become mastered — never marked mastered just by opening.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-zinc-500">Intervals (days):</span>
              <input
                type="text"
                value={intervalDraft}
                onChange={(e) => setIntervalDraft(e.target.value)}
                className="input-control w-32 px-2.5 py-1.5 font-mono text-xs tabular-nums"
              />
              <button
                type="button"
                onClick={() => void handleSaveIntervals()}
                className="btn-press accent-bg rounded-lg px-3 py-1.5 font-semibold text-white"
              >
                Save
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="surface-card p-5">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Due Today</p>
              <p className="mt-1 font-mono text-3xl font-bold text-[#D97716] tabular-nums">
                {dueRevisionAttempts.length}
              </p>
              <p className="mt-1 text-[11px] text-zinc-400">Scheduled via spaced intervals</p>
            </div>
            <div className="surface-card p-5">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Answered Incorrectly</p>
              <p className="mt-1 font-mono text-3xl font-bold text-rose-500 tabular-nums">
                {incorrectAttempts.length}
              </p>
              <p className="mt-1 text-[11px] text-zinc-400">Needs focused reattempt</p>
            </div>
            <div className="surface-card p-5">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Mastered (2+ Streak)</p>
              <p className="mt-1 font-mono text-3xl font-bold text-[#159653] tabular-nums">
                {masteredAttempts.length}
              </p>
              <p className="mt-1 text-[11px] text-zinc-400">Verified through repeated recall</p>
            </div>
          </div>

          <div className="surface-card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                Revision Queue Due Today ({dueRevisionAttempts.length})
              </h3>
              {dueRevisionAttempts.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const qs = dueRevisionAttempts
                      .map(
                        (a) =>
                          allBankQuestions.find((q) => q.id === a.questionId) ??
                          arenaBookmarks.find((b) => b.questionId === a.questionId)?.questionSnapshot
                      )
                      .filter(Boolean) as ArenaQuestion[];
                    void launchPracticeSession({
                      title: 'Smart Revision Queue — Due Today',
                      mode: 'revision',
                      subjectId: null,
                      chapterId: null,
                      questions: qs,
                      timerEnabled: false,
                    });
                  }}
                  className="btn-press accent-bg rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  Start Revision Quiz
                </button>
              )}
            </div>

            {dueRevisionAttempts.length === 0 ? (
              <div className="surface-subtle flex items-center justify-center gap-2 py-8 text-xs text-[#159653]">
                <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
                All scheduled spaced-repetition questions are caught up for today!
              </div>
            ) : (
              <ul className="space-y-2">
                {dueRevisionAttempts.slice(0, 12).map((a) => {
                  const subj = subjects.find((s) => s.id === a.subjectId);
                  return (
                    <li key={a.id} className="surface-subtle flex items-center justify-between gap-3 px-4 py-3 text-xs">
                      <div>
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">{a.topic}</p>
                        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          {subj?.shortName ?? 'Subject'} · Due {a.nextReviewDate} · Streak {a.correctStreak}
                        </p>
                      </div>
                      <span className={`font-semibold ${a.isCorrect === false ? 'text-rose-500' : 'text-[#D97716]'}`}>
                        {a.isCorrect === false ? 'Retry Needed' : 'Recall Check'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 6: LEARNING ANALYTICS ==================== */}
      {tab === 'analytics' && (
        <StudyArenaAnalytics
          subjects={subjects}
          chapters={chapters}
          attempts={arenaAttempts}
          mockAttempts={mockAttempts}
          notebookNotes={notebookNotes}
          onPracticeWeakChapter={(subjectId, chapterId) => {
            const qs = generateOfflinePracticeSet(
              {
                subjectId,
                chapterId,
                difficulty: 'medium',
                questionFormat: 'mixed',
                count: 5,
              },
              subjects,
              chapters,
              arenaQuestions
            );
            const chName = chapters.find((c) => c.id === chapterId)?.name ?? 'Weak Topic Drill';
            void launchPracticeSession({
              title: `Targeted Practice — ${chName}`,
              mode: 'revision',
              subjectId,
              chapterId,
              questions: qs,
              timerEnabled: true,
            });
          }}
        />
      )}

      {/* ==================== PYQ IMPORT MODAL ==================== */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setImportOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleImportPyqs}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto p-6"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                  Import PYQ Questions into Local Library
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Paste JSON array OR one line per question: Question | Answer | Marks | Type | Year
                </p>
              </div>
              <button type="button" onClick={() => setImportOpen(false)} className="rounded-lg p-1 text-zinc-400">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                value={impSubject}
                onChange={(e) => {
                  setImpSubject(e.target.value);
                  setImpChapter('');
                }}
                className="input-control px-3 py-2 text-xs"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.shortName}</option>
                ))}
              </select>
              <select
                value={impChapter}
                onChange={(e) => setImpChapter(e.target.value)}
                className="input-control px-3 py-2 text-xs"
              >
                <option value="">General / Chapter N/A</option>
                {chapters.filter((c) => c.subjectId === impSubject).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input
                type="number"
                value={impYear}
                onChange={(e) => setImpYear(e.target.value)}
                placeholder="Year (e.g. 2024)"
                className="input-control px-3 py-2 font-mono text-xs tabular-nums"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={impSourceLabel}
                onChange={(e) => setImpSourceLabel(e.target.value)}
                placeholder="Source label (e.g. CBSE SQP 2024–25)"
                className="input-control px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={impPaperRef}
                onChange={(e) => setImpPaperRef(e.target.value)}
                placeholder="Paper / Set code (e.g. Set 30/1/2)"
                className="input-control px-3 py-2 text-xs"
              />
            </div>

            <textarea
              rows={7}
              value={impRawText}
              onChange={(e) => setImpRawText(e.target.value)}
              placeholder={'Example:\nFind HCF(96, 404) by prime factorisation. | HCF = 4 | 2 | numerical | 2024\nState Ohm\'s Law. | V = IR at constant temperature. | 2 | vsa | 2023'}
              className="input-control w-full px-3.5 py-2.5 font-mono text-xs"
            />
            {impError && <p className="text-xs font-medium text-rose-500">{impError}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-600 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Import to PYQ Library
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
