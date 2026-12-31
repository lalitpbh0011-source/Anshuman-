import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Eye,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import {
  buildEmptySections,
  CBSE_PAPER_BLUEPRINTS,
  resolveVerificationStatus,
  VERIFICATION_BADGE_META,
} from '../data/cbsePaperRepository';
import { VERIFIED_PRACTICE_BANK } from '../data/cbsePracticeBank';
import { db } from '../db/database';
import { createId } from '../lib/dateUtils';
import { generateOfflinePracticeSet } from '../lib/practiceGenerator';
import type {
  ArenaQuestion,
  ArenaQuestionType,
  Chapter,
  ContentLanguage,
  CustomMockPaper,
  MockPaperPattern,
  MockPaperSection,
  QuestionDifficulty,
  Subject,
} from '../types/study';

const ALL_TYPES: Array<{ id: ArenaQuestionType; label: string }> = [
  { id: 'mcq', label: 'MCQ' },
  { id: 'assertion_reason', label: 'Assertion-Reason' },
  { id: 'vsa', label: 'VSA' },
  { id: 'sa', label: 'SA' },
  { id: 'la', label: 'LA' },
  { id: 'case_based', label: 'Case-Based' },
  { id: 'competency', label: 'Competency' },
  { id: 'numerical', label: 'Numerical' },
  { id: 'diagram_based', label: 'Diagram-Based' },
  { id: 'map_based', label: 'Map-Based' },
  { id: 'source_based', label: 'Source-Based' },
];

interface MockTestMakerProps {
  subjects: Subject[];
  chapters: Chapter[];
  arenaQuestions: ArenaQuestion[];
  initialPaper?: CustomMockPaper | null;
  onStartPaper: (paper: CustomMockPaper) => Promise<void>;
  onSaved?: (paper: CustomMockPaper) => void;
}

export const MockTestMaker: React.FC<MockTestMakerProps> = ({
  subjects,
  chapters,
  arenaQuestions,
  initialPaper = null,
  onStartPaper,
  onSaved,
}) => {
  const { notify } = useToast();

  const [paperId, setPaperId] = useState<string>(initialPaper?.id ?? '');
  const [title, setTitle] = useState(initialPaper?.title ?? 'CBSE Class 10 Custom Mock Paper');
  const [subjectId, setSubjectId] = useState<string | 'mixed'>(
    initialPaper?.subjectId ?? subjects[0]?.id ?? 'subj_math_041'
  );
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>(initialPaper?.chapterIds ?? []);
  const [pattern, setPattern] = useState<MockPaperPattern>(initialPaper?.pattern ?? 'quick_20');
  const [language, setLanguage] = useState<ContentLanguage>(initialPaper?.language ?? 'en');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty | 'mixed'>('mixed');
  const [sourceMode, setSourceMode] = useState<'pyq_only' | 'practice_only' | 'mixed'>(
    initialPaper?.sourceMode ?? 'mixed'
  );
  const [enabledTypes, setEnabledTypes] = useState<ArenaQuestionType[]>([
    'mcq',
    'assertion_reason',
    'vsa',
    'sa',
    'la',
    'case_based',
    'numerical',
  ]);
  const [durationMinutes, setDurationMinutes] = useState<number>(initialPaper?.durationMinutes ?? 35);
  const [targetMarks, setTargetMarks] = useState<number>(initialPaper?.targetMarks ?? 20);
  const [instructions, setInstructions] = useState(
    initialPaper?.instructions ??
      '1. All questions are compulsory.\n2. Marks are indicated against each question.\n3. Read Assertion-Reason and Case-Based passages carefully before answering.'
  );

  const [sections, setSections] = useState<MockPaperSection[]>(
    initialPaper?.sections ?? buildEmptySections('quick_20')
  );
  const [questions, setQuestions] = useState<ArenaQuestion[]>(initialPaper?.questions ?? []);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Custom question modal
  const [customModalSectionId, setCustomModalSectionId] = useState<string | null>(null);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [cqText, setCqText] = useState('');
  const [cqAnswer, setCqAnswer] = useState('');
  const [cqType, setCqType] = useState<ArenaQuestionType>('sa');
  const [cqMarks, setCqMarks] = useState(3);
  const [cqOptions, setCqOptions] = useState(['', '', '', '']);
  const [cqCorrectIdx, setCqCorrectIdx] = useState(0);

  const availableChapters = useMemo(
    () => (subjectId === 'mixed' ? chapters : chapters.filter((c) => c.subjectId === subjectId)),
    [chapters, subjectId]
  );

  const qMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const computedMarks = useMemo(() => {
    const usedIds = new Set<string>();
    let total = 0;
    for (const sec of sections) {
      for (const id of sec.questionIds) {
        if (usedIds.has(id)) continue;
        usedIds.add(id);
        total += qMap.get(id)?.marks ?? 0;
      }
    }
    return total;
  }, [sections, qMap]);

  const totalQuestionCount = useMemo(
    () => sections.reduce((sum, s) => sum + s.questionIds.filter((id) => qMap.has(id)).length, 0),
    [sections, qMap]
  );

  const marksValid = totalQuestionCount > 0 && computedMarks === targetMarks;

  const activeBlueprint = CBSE_PAPER_BLUEPRINTS.find((b) => b.id === pattern);

  const handleApplyPattern = (nextPattern: MockPaperPattern) => {
    setPattern(nextPattern);
    const bp = CBSE_PAPER_BLUEPRINTS.find((b) => b.id === nextPattern);
    if (!bp) return;
    setTargetMarks(bp.totalMarks);
    setDurationMinutes(bp.durationMinutes);
    setSections(buildEmptySections(nextPattern));
    setQuestions([]);
  };

  const toggleChapter = (id: string) => {
    setSelectedChapterIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleType = (id: ArenaQuestionType) => {
    setEnabledTypes((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const handleAutoGenerate = () => {
    const poolBase = [...arenaQuestions, ...VERIFIED_PRACTICE_BANK].filter((q) => {
      if (subjectId !== 'mixed' && q.subjectId !== subjectId) return false;
      if (selectedChapterIds.length > 0 && (!q.chapterId || !selectedChapterIds.includes(q.chapterId))) {
        return false;
      }
      if (difficulty !== 'mixed' && q.difficulty !== difficulty) return false;
      if (sourceMode === 'pyq_only' && q.origin !== 'user_imported_pyq') return false;
      if (sourceMode === 'practice_only' && q.origin === 'user_imported_pyq') return false;
      if (language === 'hi' && q.language && q.language === 'en') return false;
      if (!enabledTypes.includes(q.questionType)) return false;
      return true;
    });

    const bp = CBSE_PAPER_BLUEPRINTS.find((b) => b.id === pattern);
    const targetSections = sections.length > 0 ? sections : buildEmptySections(pattern);
    const usedPrompts = new Set<string>();
    const newQuestions: ArenaQuestion[] = [];
    const nextSections: MockPaperSection[] = [];

    const fallbackSubjectId = subjectId === 'mixed' ? subjects[0]?.id ?? 'subj_math_041' : subjectId;

    targetSections.forEach((sec, secIdx) => {
      const bpSec = bp?.sections[secIdx];
      const desiredCount = bpSec?.targetCount ?? Math.max(2, Math.round(targetMarks / (targetSections.length * 2)));
      const marksEach = bpSec?.marksEach ?? (sec.label.includes('A') ? 1 : sec.label.includes('B') ? 2 : sec.label.includes('C') ? 3 : 4);
      const secQIds: string[] = [];

      // Try matching pool first
      const preferredTypes: ArenaQuestionType[] =
        marksEach === 1
          ? ['mcq', 'assertion_reason']
          : marksEach === 2
          ? ['vsa', 'numerical']
          : marksEach === 3
          ? ['sa', 'numerical', 'diagram_based']
          : ['la', 'case_based', 'competency', 'source_based', 'map_based'];

      const sortedPool = [...poolBase].sort((a, b) => {
        const aPref = preferredTypes.includes(a.questionType) ? 0 : 1;
        const bPref = preferredTypes.includes(b.questionType) ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        return Math.abs(a.marks - marksEach) - Math.abs(b.marks - marksEach);
      });

      for (const cand of sortedPool) {
        if (secQIds.length >= desiredCount) break;
        const pKey = cand.question.trim().toLowerCase().slice(0, 80);
        if (usedPrompts.has(pKey)) continue;
        usedPrompts.add(pKey);
        const cloned: ArenaQuestion = {
          ...cand,
          id: `${cand.id}_${secIdx}_${secQIds.length}`,
          marks: marksEach,
          sectionLabel: sec.label,
        };
        newQuestions.push(cloned);
        secQIds.push(cloned.id);
      }

      // Fill remaining slots using verified offline procedural generator (unless pyq_only!)
      if (secQIds.length < desiredCount && sourceMode !== 'pyq_only') {
        const needed = desiredCount - secQIds.length;
        const subId =
          subjectId === 'mixed'
            ? subjects[secIdx % Math.max(1, subjects.length)]?.id ?? fallbackSubjectId
            : subjectId;
        const gen = generateOfflinePracticeSet(
          {
            subjectId: subId,
            chapterId: selectedChapterIds[0] ?? null,
            count: needed + 4,
            difficulty,
            questionFormat: marksEach === 1 ? 'mcq' : marksEach === 2 ? 'vsa' : marksEach === 3 ? 'sa' : 'la',
            marksPerQuestion: marksEach,
            topicFilter: '',
            allowOutsideSyllabus: false,
          },
          subjects,
          chapters,
          arenaQuestions
        );
        for (const g of gen) {
          if (secQIds.length >= desiredCount) break;
          const pKey = g.question.trim().toLowerCase().slice(0, 80);
          if (usedPrompts.has(pKey)) continue;
          usedPrompts.add(pKey);
          const stamped: ArenaQuestion = {
            ...g,
            marks: marksEach,
            sectionLabel: sec.label,
          };
          newQuestions.push(stamped);
          secQIds.push(stamped.id);
        }
      }

      nextSections.push({
        ...sec,
        questionIds: secQIds,
      });
    });

    setQuestions(newQuestions);
    setSections(nextSections);
    const totalNow = newQuestions.reduce((s, q) => s + q.marks, 0);
    if (totalNow > 0 && totalNow !== targetMarks) {
      notify({
        title: 'Paper generated (marks mismatch)',
        message: `Generated ${newQuestions.length} questions totalling ${totalNow}M vs target ${targetMarks}M. Adjust or click Sync Marks.`,
        tone: 'warning',
      });
    } else if (newQuestions.length === 0) {
      notify({
        title: 'No matching questions found',
        message: 'Try switching source mode to Mixed or broadening chapter/type filters.',
        tone: 'warning',
      });
    } else {
      notify({
        title: 'Balanced paper generated',
        message: `${newQuestions.length} questions · exactly ${totalNow} marks across ${nextSections.length} sections.`,
        tone: 'success',
      });
    }
  };

  const handleAddSection = () => {
    const nextLetter = String.fromCharCode(65 + sections.length);
    setSections((prev) => [
      ...prev,
      {
        id: createId('sec'),
        label: `Section ${nextLetter}`,
        title: 'Custom Section',
        instructions: 'Answer all questions in this section.',
        questionIds: [],
      },
    ]);
  };

  const handleRemoveSection = (secId: string) => {
    setSections((prev) => prev.filter((s) => s.id !== secId));
  };

  const handleMoveQuestion = (secId: string, idx: number, dir: -1 | 1) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== secId) return s;
        const arr = [...s.questionIds];
        const nextIdx = idx + dir;
        if (nextIdx < 0 || nextIdx >= arr.length) return s;
        [arr[idx], arr[nextIdx]] = [arr[nextIdx], arr[idx]];
        return { ...s, questionIds: arr };
      })
    );
  };

  const handleRemoveQuestion = (secId: string, qId: string) => {
    setSections((prev) =>
      prev.map((s) =>
        s.id === secId ? { ...s, questionIds: s.questionIds.filter((id) => id !== qId) } : s
      )
    );
  };

  const handleReplaceQuestion = (secId: string, qId: string) => {
    const current = qMap.get(qId);
    if (!current) return;
    const usedPrompts = new Set(questions.map((q) => q.question.trim().toLowerCase().slice(0, 80)));
    const altPool = [...VERIFIED_PRACTICE_BANK, ...arenaQuestions].filter(
      (cand) =>
        cand.subjectId === current.subjectId &&
        !usedPrompts.has(cand.question.trim().toLowerCase().slice(0, 80))
    );
    const replacementBase =
      altPool.find((c) => c.questionType === current.questionType) ?? altPool[0];
    if (!replacementBase) {
      notify({ title: 'No alternate found', message: 'Import or add a custom question to replace this item.', tone: 'info' });
      return;
    }
    const replacement: ArenaQuestion = {
      ...replacementBase,
      id: createId('qrep'),
      marks: current.marks,
      sectionLabel: current.sectionLabel,
    };
    setQuestions((prev) => [...prev.filter((x) => x.id !== qId), replacement]);
    setSections((prev) =>
      prev.map((s) =>
        s.id === secId
          ? { ...s, questionIds: s.questionIds.map((id) => (id === qId ? replacement.id : id)) }
          : s
      )
    );
    notify({ title: 'Question replaced', message: 'Kept mark weight unchanged.', tone: 'success', durationMs: 2000 });
  };

  const openCustomQuestionModal = (secId: string, q?: ArenaQuestion) => {
    setCustomModalSectionId(secId);
    if (q) {
      setEditingQuestionId(q.id);
      setCqText(q.question);
      setCqAnswer(q.answer);
      setCqType(q.questionType);
      setCqMarks(q.marks);
      setCqOptions(q.options && q.options.length === 4 ? q.options : ['', '', '', '']);
      setCqCorrectIdx(q.correctOptionIndex ?? 0);
    } else {
      setEditingQuestionId(null);
      setCqText('');
      setCqAnswer('');
      setCqType('sa');
      setCqMarks(3);
      setCqOptions(['', '', '', '']);
      setCqCorrectIdx(0);
    }
  };

  const handleSaveCustomQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customModalSectionId || !cqText.trim()) return;
    const sec = sections.find((s) => s.id === customModalSectionId);
    const isMcq = cqType === 'mcq' || cqType === 'assertion_reason';
    const cleanOptions = isMcq ? cqOptions.map((o) => o.trim()).filter(Boolean) : undefined;
    const qObj: ArenaQuestion = {
      id: editingQuestionId || createId('custq'),
      className: 'Class 10',
      subjectId: subjectId === 'mixed' ? subjects[0]?.id ?? 'subj_math_041' : subjectId,
      chapterId: selectedChapterIds[0] ?? null,
      chapterName:
        chapters.find((c) => c.id === selectedChapterIds[0])?.name ?? 'Custom Question',
      topic: 'Custom Paper Item',
      questionType: cqType,
      difficulty: 'medium',
      marks: Math.max(1, Math.round(cqMarks)),
      examYear: null,
      origin: 'user_custom',
      sourceLabel: 'Student-Created Question',
      verificationStatus: 'student_created',
      sectionLabel: sec?.label,
      language,
      question: cqText.trim(),
      options: cleanOptions && cleanOptions.length >= 2 ? cleanOptions : undefined,
      correctOptionIndex:
        cleanOptions && cleanOptions.length >= 2
          ? Math.min(cqCorrectIdx, cleanOptions.length - 1)
          : null,
      answer:
        isMcq && cleanOptions && cleanOptions[cqCorrectIdx]
          ? cleanOptions[cqCorrectIdx]
          : cqAnswer.trim() || 'Student-authored answer key.',
      tags: ['student-created'],
      verifiedKey: Boolean(cqAnswer.trim() || (isMcq && cleanOptions && cleanOptions.length >= 2)),
      createdAt: Date.now(),
    };

    if (editingQuestionId) {
      setQuestions((prev) => prev.map((x) => (x.id === editingQuestionId ? qObj : x)));
    } else {
      setQuestions((prev) => [...prev, qObj]);
      setSections((prev) =>
        prev.map((s) =>
          s.id === customModalSectionId ? { ...s, questionIds: [...s.questionIds, qObj.id] } : s
        )
      );
    }
    setCustomModalSectionId(null);
  };

  const buildPaperObject = (forceNewId = false): CustomMockPaper => {
    const now = Date.now();
    const id = !forceNewId && paperId ? paperId : createId('mpaper');
    const orderedQuestions: ArenaQuestion[] = [];
    const seen = new Set<string>();
    const cleanSections = sections.map((sec) => ({
      ...sec,
      questionIds: sec.questionIds.filter((qid) => {
        const q = qMap.get(qid);
        if (!q || seen.has(qid)) return false;
        seen.add(qid);
        orderedQuestions.push({ ...q, sectionLabel: sec.label });
        return true;
      }),
    }));
    const actualMarks = orderedQuestions.reduce((s, q) => s + q.marks, 0);
    return {
      id,
      title: title.trim() || 'Custom CBSE Mock Paper',
      subjectId,
      chapterIds: selectedChapterIds,
      pattern,
      language,
      instructions,
      durationMinutes: Math.max(10, Math.round(durationMinutes)),
      targetMarks,
      computedMarks: actualMarks,
      sections: cleanSections,
      questions: orderedQuestions,
      sourceMode,
      createdAt: initialPaper?.createdAt && !forceNewId ? initialPaper.createdAt : now,
      updatedAt: now,
    };
  };

  const handleSavePaper = async (duplicate = false) => {
    if (!marksValid) {
      notify({
        title: 'Invalid marks total',
        message: `Paper computes to ${computedMarks}M but target is ${targetMarks}M. Adjust questions or click Sync Marks.`,
        tone: 'error',
      });
      return;
    }
    const obj = buildPaperObject(duplicate);
    if (duplicate) obj.title = `${obj.title} (Copy)`;
    await db.mockPapers.put(obj);
    if (!duplicate) setPaperId(obj.id);
    onSaved?.(obj);
    notify({
      title: duplicate ? 'Paper duplicated' : 'Mock paper saved',
      message: `${obj.title} · ${obj.computedMarks} Marks · ${obj.questions.length} Qs`,
      tone: 'success',
    });
  };

  const handleStartNow = async () => {
    if (!marksValid) {
      notify({
        title: 'Fix marks mismatch first',
        message: `Computed ${computedMarks}M must equal target ${targetMarks}M before starting.`,
        tone: 'error',
      });
      return;
    }
    const obj = buildPaperObject(false);
    await db.mockPapers.put(obj);
    await onStartPaper(obj);
  };

  return (
    <div className="space-y-5">
      {/* Configuration Card */}
      <div className="surface-card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Advanced Mock Test Maker
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Build balanced CBSE-pattern or custom exam papers with section controls, custom questions, and strict mark validation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold tabular-nums ${
                marksValid
                  ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-500'
                  : 'border-amber-500/35 bg-amber-500/12 text-amber-500'
              }`}
            >
              {marksValid ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {computedMarks} / {targetMarks} Marks
            </span>
            {computedMarks !== targetMarks && totalQuestionCount > 0 && (
              <button
                type="button"
                onClick={() => setTargetMarks(computedMarks)}
                className="btn-press rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-500 hover:bg-amber-500/20"
              >
                Sync Target to {computedMarks}M
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Paper Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="input-control mt-1 w-full px-3 py-2 text-xs font-medium"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Subject</label>
            <select
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setSelectedChapterIds([]);
              }}
              className="input-control mt-1 w-full px-3 py-2 text-xs"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="mixed">Mixed Subjects</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Exam Pattern</label>
            <select
              value={pattern}
              onChange={(e) => handleApplyPattern(e.target.value as MockPaperPattern)}
              className="input-control mt-1 w-full px-3 py-2 text-xs"
            >
              {CBSE_PAPER_BLUEPRINTS.map((bp) => (
                <option key={bp.id} value={bp.id}>
                  {bp.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div>
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Question Source</label>
            <select
              value={sourceMode}
              onChange={(e) => setSourceMode(e.target.value as 'pyq_only' | 'practice_only' | 'mixed')}
              className="input-control mt-1 w-full px-2.5 py-2 text-xs"
            >
              <option value="mixed">PYQs + Practice Bank</option>
              <option value="pyq_only">Imported PYQs Only</option>
              <option value="practice_only">Practice Bank Only</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty | 'mixed')}
              className="input-control mt-1 w-full px-2.5 py-2 text-xs"
            >
              <option value="mixed">Balanced Mix</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as ContentLanguage)}
              className="input-control mt-1 w-full px-2.5 py-2 text-xs"
            >
              <option value="en">English</option>
              <option value="hi">Hindi (where available)</option>
              <option value="bilingual">Bilingual</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Target Marks</label>
            <input
              type="number"
              min={5}
              max={100}
              value={targetMarks}
              onChange={(e) => setTargetMarks(Number(e.target.value) || 20)}
              className="input-control mt-1 w-full px-2.5 py-2 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Duration (min)</label>
            <input
              type="number"
              min={10}
              max={240}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 35)}
              className="input-control mt-1 w-full px-2.5 py-2 font-mono text-xs tabular-nums"
            />
          </div>
        </div>

        {/* Chapter Multi-Select */}
        {availableChapters.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                Active Syllabus Chapters ({selectedChapterIds.length === 0 ? 'All Selected' : `${selectedChapterIds.length} filtered`})
              </span>
              {selectedChapterIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedChapterIds([])}
                  className="text-[#315EEA] hover:underline"
                >
                  Clear filter
                </button>
              )}
            </div>
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {availableChapters.map((ch) => {
                const active = selectedChapterIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleChapter(ch.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[#315EEA]/50 bg-[#315EEA]/15 text-[#315EEA]'
                        : 'border-zinc-200/80 text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    {ch.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Question Formats */}
        <div>
          <span className="mb-1.5 block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
            Included Question Formats
          </span>
          <div className="flex flex-wrap gap-1.5">
            {ALL_TYPES.map((t) => {
              const active = enabledTypes.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleType(t.id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-[#159653]/45 bg-[#159653]/12 text-[#159653]'
                      : 'border-zinc-200/80 text-zinc-500 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-zinc-400'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Instructions + Generate */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <label className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">General Instructions</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="input-control mt-1 w-full resize-none px-3 py-2 text-xs"
            />
          </div>
          <div className="flex flex-col justify-end gap-2 lg:col-span-4">
            <button
              type="button"
              onClick={handleAutoGenerate}
              className="btn-press inline-flex items-center justify-center gap-2 rounded-xl bg-[#315EEA] px-4 py-2.5 text-xs font-semibold text-white hover:opacity-95"
            >
              <Wand2 className="h-4 w-4" strokeWidth={1.8} />
              Auto-Generate Balanced Paper
            </button>
            {activeBlueprint && (
              <p className="text-[10px] leading-snug text-zinc-400">{activeBlueprint.verifiedPatternNote}</p>
            )}
          </div>
        </div>
      </div>

      {/* Sections & Questions Builder */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
            Sections &amp; Question Paper Blueprint ({totalQuestionCount} Questions · {computedMarks}M)
          </h3>
          <button
            type="button"
            onClick={handleAddSection}
            className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Section
          </button>
        </div>

        {sections.map((sec) => {
          const secMarks = sec.questionIds.reduce((sum, id) => sum + (qMap.get(id)?.marks ?? 0), 0);
          return (
            <div key={sec.id} className="surface-card space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/70 pb-3 dark:border-white/[0.07]">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={sec.label}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s) => (s.id === sec.id ? { ...s, label: e.target.value } : s))
                      )
                    }
                    className="input-control w-28 px-2.5 py-1 text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={sec.title}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s) => (s.id === sec.id ? { ...s, title: e.target.value } : s))
                      )
                    }
                    className="input-control w-56 px-2.5 py-1 text-xs"
                  />
                  <span className="font-mono text-[11px] font-semibold text-zinc-500 tabular-nums">
                    {sec.questionIds.length} Qs · {secMarks}M
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openCustomQuestionModal(sec.id)}
                    className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#159653]/12 px-2.5 py-1 text-[11px] font-semibold text-[#159653] hover:bg-[#159653]/20"
                  >
                    <Plus className="h-3 w-3" />
                    Add Custom Q
                  </button>
                  {sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSection(sec.id)}
                      className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                      title="Remove section"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {sec.questionIds.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  No questions in this section yet. Click <strong>Auto-Generate Balanced Paper</strong> or <strong>Add Custom Q</strong>.
                </p>
              ) : (
                <ul className="space-y-2">
                  {sec.questionIds.map((qid, idx) => {
                    const q = qMap.get(qid);
                    if (!q) return null;
                    const vStatus = resolveVerificationStatus(q);
                    const vMeta = VERIFICATION_BADGE_META[vStatus];
                    return (
                      <li
                        key={qid}
                        className="surface-subtle flex flex-wrap items-start justify-between gap-3 p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
                            <span className="font-mono text-zinc-500">Q{idx + 1}</span>
                            <span
                              className="rounded px-1.5 py-0.5"
                              style={{ backgroundColor: vMeta.bg, color: vMeta.color }}
                            >
                              {vMeta.shortLabel}
                            </span>
                            <span className="uppercase text-zinc-500">
                              {q.questionType.replace('_', ' ')}
                            </span>
                            <span className="text-zinc-400">· {q.marks}M</span>
                            <span className="truncate text-zinc-400">· {q.chapterName}</span>
                          </div>
                          <p className="mt-1.5 text-zinc-800 dark:text-zinc-200">{q.question}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(sec.id, idx, -1)}
                            disabled={idx === 0}
                            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200/70 disabled:opacity-30 dark:hover:bg-white/[0.08]"
                            title="Move up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(sec.id, idx, 1)}
                            disabled={idx === sec.questionIds.length - 1}
                            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200/70 disabled:opacity-30 dark:hover:bg-white/[0.08]"
                            title="Move down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReplaceQuestion(sec.id, qid)}
                            className="rounded-md p-1 text-zinc-400 hover:bg-sky-500/15 hover:text-sky-500"
                            title="Replace question"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openCustomQuestionModal(sec.id, q)}
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-white/[0.08]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveQuestion(sec.id, qid)}
                            className="rounded-md p-1 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                            title="Remove question"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {/* Action Bar */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={totalQuestionCount === 0}
            onClick={() => setPreviewOpen(true)}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
          >
            <Eye className="h-3.5 w-3.5" />
            Preview &amp; Print PDF
          </button>
          <button
            type="button"
            disabled={!marksValid}
            onClick={() => void handleSavePaper(true)}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicate
          </button>
          <button
            type="button"
            disabled={!marksValid}
            onClick={() => void handleSavePaper(false)}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-[#315EEA]/40 bg-[#315EEA]/10 px-3.5 py-2 text-xs font-semibold text-[#315EEA] hover:bg-[#315EEA]/20 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            Save Paper
          </button>
        </div>

        <button
          type="button"
          disabled={!marksValid}
          onClick={() => void handleStartNow()}
          className="btn-press inline-flex items-center gap-2 rounded-xl bg-[#159653] px-5 py-2.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5" />
          Start Examination ({computedMarks}M · {durationMinutes}m)
        </button>
      </div>

      {/* Add/Edit Custom Question Modal */}
      {customModalSectionId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setCustomModalSectionId(null)}
        >
          <form
            onSubmit={handleSaveCustomQuestion}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card w-full max-w-lg space-y-3.5 p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                {editingQuestionId ? 'Edit Question' : 'Add Custom Question'}
              </h3>
              <button
                type="button"
                onClick={() => setCustomModalSectionId(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.08]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-zinc-500">Type</label>
                <select
                  value={cqType}
                  onChange={(e) => setCqType(e.target.value as ArenaQuestionType)}
                  className="input-control mt-1 w-full px-2.5 py-2 text-xs"
                >
                  {ALL_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-zinc-500">Marks</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={cqMarks}
                  onChange={(e) => setCqMarks(Number(e.target.value) || 1)}
                  className="input-control mt-1 w-full px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-zinc-500">Question Prompt</label>
              <textarea
                required
                rows={3}
                value={cqText}
                onChange={(e) => setCqText(e.target.value)}
                className="input-control mt-1 w-full p-2.5 text-xs"
                placeholder="Write the exact examination question..."
              />
            </div>
            {(cqType === 'mcq' || cqType === 'assertion_reason') && (
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-zinc-500">Options (select correct key)</label>
                {cqOptions.map((opt, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="cq_correct"
                      checked={cqCorrectIdx === i}
                      onChange={() => setCqCorrectIdx(i)}
                    />
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) =>
                        setCqOptions((prev) => prev.map((v, idx) => (idx === i ? e.target.value : v)))
                      }
                      placeholder={`Option ${String.fromCharCode(65 + i)}`}
                      className="input-control flex-1 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            )}
            <div>
              <label className="text-[11px] font-semibold text-zinc-500">Answer / Marking Rubric</label>
              <textarea
                rows={2}
                value={cqAnswer}
                onChange={(e) => setCqAnswer(e.target.value)}
                className="input-control mt-1 w-full p-2.5 text-xs"
                placeholder="Model answer or key marking steps..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomModalSectionId(null)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-600 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white"
              >
                {editingQuestionId ? 'Update Question' : 'Add to Section'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Complete Paper Preview Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="modal-enter flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white text-zinc-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-3 print:hidden">
              <span className="font-display text-sm font-bold">Complete Question Paper Preview</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-[#315EEA] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / Export PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-8 text-sm">
              <div className="border-b-2 border-zinc-900 pb-4 text-center">
                <h1 className="font-display text-xl font-bold">{title}</h1>
                <div className="mt-2 flex justify-between font-mono text-xs font-semibold">
                  <span>Time Allowed: {durationMinutes} Minutes</span>
                  <span>Maximum Marks: {computedMarks}</span>
                </div>
              </div>
              <div className="mt-4 rounded-lg bg-zinc-50 p-3 text-xs whitespace-pre-line text-zinc-700">
                <strong className="block mb-1">General Instructions:</strong>
                {instructions}
              </div>
              <div className="mt-6 space-y-6">
                {sections.map((sec) => (
                  <div key={sec.id}>
                    <div className="border-b border-zinc-300 pb-1 text-center">
                      <h2 className="font-display text-sm font-bold uppercase">
                        {sec.label} — {sec.title}
                      </h2>
                      <p className="text-[11px] text-zinc-500">{sec.instructions}</p>
                    </div>
                    <ol className="mt-3 space-y-3">
                      {sec.questionIds.map((qid, idx) => {
                        const q = qMap.get(qid);
                        if (!q) return null;
                        return (
                          <li key={qid} className="text-xs leading-relaxed">
                            <div className="flex items-start justify-between gap-4">
                              <span>
                                <strong>Q{idx + 1}.</strong> {q.question}
                              </span>
                              <span className="shrink-0 font-mono font-semibold">[{q.marks}]</span>
                            </div>
                            {q.options && q.options.length > 0 && (
                              <ul className="mt-1.5 grid grid-cols-1 gap-1 pl-6 sm:grid-cols-2">
                                {q.options.map((opt, oi) => (
                                  <li key={oi}>
                                    ({String.fromCharCode(97 + oi)}) {opt}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
