import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Filter,
  GitCommitHorizontal,
  Layers,
  ListChecks,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db, saveStudentProfile } from '../db/database';
import {
  computeExamCountdown,
  computeSyllabusMemory,
  createDefaultStudentProfile,
} from '../lib/academicProfile';
import {
  calculateChapterProgress,
  createId,
  formatDateLabel,
  getLocalDateKey,
} from '../lib/dateUtils';
import {
  buildExamStudyPlan,
  computeExamPreparationMetrics,
  EXAM_CATEGORIES,
  getCalendarDaysBetween,
  getExamCategoryMeta,
  getExamLiveStatus,
  getExamUrgency,
  type ProposedExamTask,
  type UnifiedExamRecord,
} from '../lib/examIntelligence';
import { getSubjectColor, hexToRgba, StatusLabel, SubjectIconTile } from '../lib/subjectTheme';
import type {
  Chapter,
  ExamCategory,
  ExamEvent,
  PlannerTask,
  RevisionItem,
  StudentProfile,
  Subject,
} from '../types/study';
import { ExamAnalyticsCharts } from './ExamAnalyticsCharts';
import { ExamHeroCountdown, LiveCompactCountdown } from './ExamHeroCountdown';

interface ExamCountdownProps {
  subjects: Subject[];
  exams: ExamEvent[];
  profile?: StudentProfile | null;
  chapters?: Chapter[];
  revisions?: RevisionItem[];
  tasks?: PlannerTask[];
}

const PROFILE_BOARD_EXAM_ID = '__profile_board_exam__';

export const ExamCountdown: React.FC<ExamCountdownProps> = ({
  subjects,
  exams,
  profile,
  chapters = [],
  revisions = [],
  tasks = [],
}) => {
  const { notify } = useToast();
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey());

  useEffect(() => {
    const syncDate = () => {
      const next = getLocalDateKey();
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const id = window.setInterval(syncDate, 30000);
    const onVisible = () => {
      if (!document.hidden) syncDate();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Search, filter & sort for Smart Exam Cards
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExamCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'today' | 'completed'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'urgency' | 'prep_asc' | 'title'>('date');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit Exam Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<UnifiedExamRecord | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<ExamCategory>('pre_board');
  const [formSubjectId, setFormSubjectId] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formTime, setFormTime] = useState('09:00');
  const [formTargetMarks, setFormTargetMarks] = useState('');
  const [formMaxMarks, setFormMaxMarks] = useState('80');
  const [formNotes, setFormNotes] = useState('');
  const [formChapterIds, setFormChapterIds] = useState<string[]>([]);
  const [formMakePrimary, setFormMakePrimary] = useState(false);

  // Preparation Intelligence pending topics filter
  const [prepSubjectFilter, setPrepSubjectFilter] = useState<string>('all');
  const [showAllPendingTopics, setShowAllPendingTopics] = useState(false);

  // Smart Exam Planner state
  const [plannerTargetExamId, setPlannerTargetExamId] = useState<string>('');
  const [plannerHorizonDays, setPlannerHorizonDays] = useState(7);
  const [plannerBlocksPerDay, setPlannerBlocksPerDay] = useState(2);
  const [plannerBlockMinutes, setPlannerBlockMinutes] = useState(45);
  const [plannerStartTime, setPlannerStartTime] = useState('16:30');
  const [selectedPlanKeys, setSelectedPlanKeys] = useState<Record<string, boolean>>({});
  const [awaitingPlanConfirmation, setAwaitingPlanConfirmation] = useState(false);
  const [addingPlanTasks, setAddingPlanTasks] = useState(false);

  const effectiveProfile = useMemo(
    () => profile ?? createDefaultStudentProfile(),
    [profile]
  );

  const syllabusMemory = useMemo(
    () => computeSyllabusMemory(subjects, chapters, revisions),
    [subjects, chapters, revisions]
  );

  // Combine Profile Board Examination + all custom ExamEvent records cleanly
  const allExams: UnifiedExamRecord[] = useMemo(() => {
    const customPrimaryExists = exams.some((e) => Boolean(e.isPrimary));

    const boardRecord: UnifiedExamRecord = {
      id: PROFILE_BOARD_EXAM_ID,
      source: 'profile',
      title: effectiveProfile.examName || 'CBSE Class 10 Board Examinations 2027',
      category: 'board',
      subjectId: null,
      date: effectiveProfile.examDate || '2027-02-15',
      time: effectiveProfile.examTime || '10:30',
      isPrimary: !customPrimaryExists,
      targetMarks: effectiveProfile.targetPercentage,
      maxMarks: 100,
      notes: 'Primary Academic Profile examination target (full enrolled syllabus).',
      createdAt: effectiveProfile.createdAt || Date.now(),
    };

    const customRecords: UnifiedExamRecord[] = exams.map((ex) => ({
      id: ex.id,
      source: 'custom',
      title: ex.title,
      category: ex.category ?? 'custom',
      subjectId: ex.subjectId,
      date: ex.date,
      time: ex.time || '09:00',
      isPrimary: Boolean(ex.isPrimary),
      syllabusChapterIds: ex.syllabusChapterIds,
      targetMarks: ex.targetMarks,
      maxMarks: ex.maxMarks,
      notes: ex.notes,
      createdAt: ex.createdAt,
      rawExam: ex,
    }));

    return [boardRecord, ...customRecords];
  }, [effectiveProfile, exams]);

  const primaryExam = useMemo(
    () => allExams.find((e) => e.isPrimary) ?? allExams[0],
    [allExams]
  );

  // Enrich each exam with real countdown snapshot, status, urgency, and syllabus prep metrics
  const enrichedExams = useMemo(() => {
    const now = Date.now();
    return allExams.map((exam) => {
      const snap = computeExamCountdown(exam.date, exam.time, now);
      const status = getExamLiveStatus(snap, exam.date, todayKey);
      const daysLeft = getCalendarDaysBetween(todayKey, exam.date);
      const urgency = getExamUrgency(snap, status);
      const prep = computeExamPreparationMetrics({
        subjectId: exam.subjectId,
        syllabusChapterIds: exam.syllabusChapterIds,
        chapters,
        revisions,
        daysRemaining: Math.max(0, daysLeft),
        isCompletedExam: status === 'completed',
      });
      return {
        exam,
        snap,
        status,
        daysLeft,
        urgency,
        prep,
      };
    });
  }, [allExams, todayKey, chapters, revisions]);

  const chronologicalTimeline = useMemo(
    () =>
      [...enrichedExams].sort(
        (a, b) =>
          a.exam.date.localeCompare(b.exam.date) ||
          (a.exam.time || '09:00').localeCompare(b.exam.time || '09:00')
      ),
    [enrichedExams]
  );

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...enrichedExams]
      .filter((row) => {
        if (categoryFilter !== 'all' && row.exam.category !== categoryFilter) return false;
        if (statusFilter !== 'all' && row.status !== statusFilter) return false;
        if (q) {
          const subjName = row.exam.subjectId
            ? subjects.find((s) => s.id === row.exam.subjectId)?.name ?? ''
            : 'General';
          const hay = `${row.exam.title} ${row.exam.notes} ${subjName} ${getExamCategoryMeta(row.exam.category).label}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'title') return a.exam.title.localeCompare(b.exam.title);
        if (sortBy === 'prep_asc') return a.prep.syllabusPct - b.prep.syllabusPct;
        if (sortBy === 'urgency') {
          const rank = (r: typeof a) =>
            r.status === 'today' ? -1 : r.status === 'completed' ? 99999 : Math.max(0, r.daysLeft);
          return rank(a) - rank(b);
        }
        // 'date' (upcoming first chronologically, then completed most recent first)
        const aComp = a.status === 'completed' ? 1 : 0;
        const bComp = b.status === 'completed' ? 1 : 0;
        if (aComp !== bComp) return aComp - bComp;
        return aComp === 0
          ? a.exam.date.localeCompare(b.exam.date)
          : b.exam.date.localeCompare(a.exam.date);
      });
  }, [enrichedExams, categoryFilter, statusFilter, searchQuery, sortBy, subjects]);

  // Select primary exam handler
  const handleSelectPrimaryExam = async (examId: string) => {
    await db.transaction('rw', [db.exams], async () => {
      const allCustom = await db.exams.toArray();
      for (const item of allCustom) {
        const shouldBePrimary = examId !== PROFILE_BOARD_EXAM_ID && item.id === examId;
        if (Boolean(item.isPrimary) !== shouldBePrimary) {
          await db.exams.update(item.id, { isPrimary: shouldBePrimary });
        }
      }
    });
    const picked = allExams.find((e) => e.id === examId);
    notify({
      title: 'Primary examination updated',
      message: picked?.title ?? 'Primary countdown updated',
      tone: 'success',
      durationMs: 2400,
    });
  };

  // Save inline primary edit from Hero
  const handleSavePrimarySchedule = async (patch: {
    title: string;
    category: ExamCategory;
    date: string;
    time: string;
  }) => {
    if (primaryExam.source === 'profile') {
      await saveStudentProfile({
        examName: patch.title,
        examDate: patch.date,
        examTime: patch.time,
      });
    } else {
      await db.exams.update(primaryExam.id, {
        title: patch.title,
        category: patch.category,
        date: patch.date,
        time: patch.time,
        updatedAt: Date.now(),
      });
    }
    notify({
      title: 'Exam schedule saved',
      message: `${patch.title} · ${patch.date} ${patch.time}`,
      tone: 'success',
    });
  };

  // Modal helpers
  const modalSubjectChapters = useMemo(() => {
    if (!formSubjectId) return [];
    return chapters
      .filter((c) => c.subjectId === formSubjectId)
      .sort((a, b) => a.order - b.order);
  }, [chapters, formSubjectId]);

  const openAddModal = (presetCategory: ExamCategory = 'pre_board') => {
    setEditingExam(null);
    setFormTitle('');
    setFormCategory(presetCategory);
    setFormSubjectId('');
    setFormDate('');
    setFormTime('09:00');
    setFormTargetMarks('');
    setFormMaxMarks('80');
    setFormNotes('');
    setFormChapterIds([]);
    setFormMakePrimary(false);
    setModalOpen(true);
  };

  const openEditModal = (exam: UnifiedExamRecord) => {
    setEditingExam(exam);
    setFormTitle(exam.title);
    setFormCategory(exam.category);
    setFormSubjectId(exam.subjectId ?? '');
    setFormDate(exam.date);
    setFormTime(exam.time || '09:00');
    setFormTargetMarks(exam.targetMarks !== undefined ? String(exam.targetMarks) : '');
    setFormMaxMarks(exam.maxMarks !== undefined ? String(exam.maxMarks) : '80');
    setFormNotes(exam.notes ?? '');
    setFormChapterIds(exam.syllabusChapterIds ?? []);
    setFormMakePrimary(exam.isPrimary);
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = formTitle.trim();
    if (!cleanTitle || !/^\d{4}-\d{2}-\d{2}$/.test(formDate)) return;
    const safeTime = /^\d{2}:\d{2}$/.test(formTime) ? formTime : '09:00';
    const now = Date.now();

    try {
      if (editingExam?.source === 'profile') {
        await saveStudentProfile({
          examName: cleanTitle,
          examDate: formDate,
          examTime: safeTime,
          targetPercentage: formTargetMarks ? Math.min(100, Math.max(1, Number(formTargetMarks))) : effectiveProfile.targetPercentage,
        });
        if (formMakePrimary) {
          await handleSelectPrimaryExam(PROFILE_BOARD_EXAM_ID);
        }
        notify({ title: 'Board exam updated', message: cleanTitle, tone: 'success' });
      } else if (editingExam?.source === 'custom') {
        await db.transaction('rw', [db.exams], async () => {
          if (formMakePrimary) {
            const others = await db.exams.toArray();
            for (const item of others) {
              if (item.id !== editingExam.id && item.isPrimary) {
                await db.exams.update(item.id, { isPrimary: false });
              }
            }
          }
          await db.exams.update(editingExam.id, {
            title: cleanTitle,
            category: formCategory,
            subjectId: formSubjectId || null,
            date: formDate,
            time: safeTime,
            isPrimary: formMakePrimary,
            syllabusChapterIds: formSubjectId && formChapterIds.length > 0 ? formChapterIds : undefined,
            targetMarks: formTargetMarks ? Number(formTargetMarks) : undefined,
            maxMarks: formMaxMarks ? Number(formMaxMarks) : undefined,
            notes: formNotes.trim(),
            updatedAt: now,
          });
        });
        notify({ title: 'Examination updated', message: cleanTitle, tone: 'success' });
      } else {
        const newId = createId('exam');
        await db.transaction('rw', [db.exams], async () => {
          if (formMakePrimary) {
            const others = await db.exams.toArray();
            for (const item of others) {
              if (item.isPrimary) await db.exams.update(item.id, { isPrimary: false });
            }
          }
          await db.exams.add({
            id: newId,
            title: cleanTitle,
            category: formCategory,
            subjectId: formSubjectId || null,
            date: formDate,
            time: safeTime,
            isPrimary: formMakePrimary,
            syllabusChapterIds: formSubjectId && formChapterIds.length > 0 ? formChapterIds : undefined,
            targetMarks: formTargetMarks ? Number(formTargetMarks) : undefined,
            maxMarks: formMaxMarks ? Number(formMaxMarks) : undefined,
            notes: formNotes.trim(),
            createdAt: now,
            updatedAt: now,
          });
        });
        notify({ title: 'Examination scheduled', message: cleanTitle, tone: 'success' });
      }
      setModalOpen(false);
    } catch {
      notify({
        title: 'Save failed',
        message: 'Could not store examination schedule locally.',
        tone: 'error',
      });
    }
  };

  const handleDeleteExam = async (exam: UnifiedExamRecord) => {
    if (exam.source === 'profile') return;
    await db.exams.delete(exam.id);
    setConfirmDeleteId(null);
    notify({ title: 'Examination removed', message: exam.title, tone: 'info' });
  };

  // Pending Topics for Preparation Intelligence Panel
  const pendingTopics = useMemo(() => {
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const rows = chapters
      .filter((ch) => {
        if (ch.status === 'completed') return false;
        if (prepSubjectFilter !== 'all' && ch.subjectId !== prepSubjectFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
        if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
        return calculateChapterProgress(b) - calculateChapterProgress(a) || a.order - b.order;
      })
      .map((ch) => ({
        chapter: ch,
        subject: subjectMap.get(ch.subjectId),
        pct: calculateChapterProgress(ch),
      }));
    return rows;
  }, [chapters, subjects, prepSubjectFilter]);

  // Smart Exam Planner: keep target synced to an upcoming exam
  const upcomingExams = useMemo(
    () => chronologicalTimeline.filter((row) => row.status !== 'completed'),
    [chronologicalTimeline]
  );

  useEffect(() => {
    if (!plannerTargetExamId || !upcomingExams.some((r) => r.exam.id === plannerTargetExamId)) {
      setPlannerTargetExamId(
        upcomingExams.find((r) => r.exam.isPrimary)?.exam.id ?? upcomingExams[0]?.exam.id ?? ''
      );
    }
  }, [plannerTargetExamId, upcomingExams]);

  const activePlannerExam = useMemo(
    () => upcomingExams.find((r) => r.exam.id === plannerTargetExamId)?.exam ?? null,
    [upcomingExams, plannerTargetExamId]
  );

  const proposedPlan: ProposedExamTask[] = useMemo(() => {
    if (!activePlannerExam) return [];
    return buildExamStudyPlan({
      examTitle: activePlannerExam.title,
      examDate: activePlannerExam.date,
      subjectId: activePlannerExam.subjectId,
      syllabusChapterIds: activePlannerExam.syllabusChapterIds,
      todayKey,
      subjects,
      chapters,
      revisions,
      existingTasks: tasks,
      horizonDays: plannerHorizonDays,
      maxBlocksPerDay: plannerBlocksPerDay,
      blockMinutes: plannerBlockMinutes,
      preferredStartHHMM: plannerStartTime,
    });
  }, [
    activePlannerExam,
    todayKey,
    subjects,
    chapters,
    revisions,
    tasks,
    plannerHorizonDays,
    plannerBlocksPerDay,
    plannerBlockMinutes,
    plannerStartTime,
  ]);

  // Default-select all proposed tasks whenever plan regenerates
  useEffect(() => {
    const next: Record<string, boolean> = {};
    for (const p of proposedPlan) next[p.key] = true;
    setSelectedPlanKeys(next);
    setAwaitingPlanConfirmation(false);
  }, [proposedPlan]);

  const selectedProposedTasks = useMemo(
    () => proposedPlan.filter((p) => selectedPlanKeys[p.key]),
    [proposedPlan, selectedPlanKeys]
  );

  const handleConfirmAddPlanTasks = async () => {
    if (selectedProposedTasks.length === 0 || !activePlannerExam) return;
    setAddingPlanTasks(true);
    try {
      const now = Date.now();
      const toInsert: PlannerTask[] = selectedProposedTasks.map((p, idx) => ({
        id: createId('task'),
        date: p.date,
        dueDate: activePlannerExam.date,
        startTime: p.startTime,
        title: p.title,
        subjectId: p.subjectId,
        chapterId: p.chapterId,
        examId: activePlannerExam.id,
        priority: p.priority,
        plannedMinutes: p.plannedMinutes,
        notes: `Exam prep for ${activePlannerExam.title} · ${p.reason}`,
        completed: false,
        completedAt: null,
        createdAt: now + idx,
      }));
      await db.tasks.bulkAdd(toInsert);
      setAwaitingPlanConfirmation(false);
      notify({
        title: `${toInsert.length} preparation task${toInsert.length === 1 ? '' : 's'} added`,
        message: 'Scheduled cleanly without overlapping your Study Planner.',
        tone: 'success',
      });
    } catch {
      notify({
        title: 'Planner update failed',
        message: 'Could not add preparation tasks locally.',
        tone: 'error',
      });
    } finally {
      setAddingPlanTasks(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Hero Mission-Control Countdown */}
      <ExamHeroCountdown
        primaryExam={primaryExam}
        allExams={allExams}
        overallSyllabusPct={syllabusMemory.completionPct}
        overallRevisionPct={syllabusMemory.revisionCompletionPct}
        onSelectPrimaryExam={handleSelectPrimaryExam}
        onSavePrimarySchedule={handleSavePrimarySchedule}
        onOpenAddExam={() => openAddModal('pre_board')}
      />

      {/* 2. Chronological Examination Timeline */}
      <section className="surface-card p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <GitCommitHorizontal className="h-4.5 w-4.5 text-[#315EEA]" strokeWidth={1.85} />
            <div>
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Examination Chronological Timeline
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Board exams, pre-boards, school exams, unit tests, practicals, and custom targets
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
            {EXAM_CATEGORIES.map((c) => (
              <span key={c.id} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                {c.shortLabel}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-4 flex gap-3 overflow-x-auto pb-2">
          {chronologicalTimeline.map((row) => {
            const cat = getExamCategoryMeta(row.exam.category);
            const subj = row.exam.subjectId
              ? subjects.find((s) => s.id === row.exam.subjectId)
              : null;
            const statusText =
              row.status === 'completed'
                ? 'Completed'
                : row.status === 'today'
                  ? 'Today'
                  : `${row.daysLeft}d left`;

            return (
              <button
                key={row.exam.id}
                type="button"
                onClick={() => openEditModal(row.exam)}
                className={`surface-subtle card-interactive group relative min-w-[235px] max-w-[260px] shrink-0 overflow-hidden p-4 text-left ${
                  row.exam.isPrimary ? 'ring-1 ring-[#315EEA]/60' : ''
                }`}
              >
                <div
                  className="absolute inset-x-0 top-0 h-0.5"
                  style={{ backgroundColor: cat.color }}
                />
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold" style={{ color: cat.color }}>
                    {cat.shortLabel}
                  </span>
                  <span
                    className="font-mono font-bold tabular-nums"
                    style={{ color: row.urgency.color }}
                  >
                    {statusText}
                  </span>
                </div>
                <p className="mt-1.5 truncate font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  {row.exam.title}
                </p>
                <p className="mt-1 truncate text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {subj?.shortName ?? 'All Subjects'} · {formatDateLabel(row.exam.date)} ·{' '}
                  {row.exam.time}
                </p>
                <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="font-mono tabular-nums">
                    Prep {row.prep.syllabusPct}%
                  </span>
                  {row.exam.isPrimary && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#315EEA]">
                      <Star className="h-3 w-3" fill="currentColor" />
                      Primary
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Smart Examination Cards (Filter, Search, Sort & Manage) */}
      <section className="space-y-4">
        <div className="surface-card space-y-3 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`btn-press rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  categoryFilter === 'all'
                    ? 'accent-bg text-white'
                    : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-300'
                }`}
              >
                All Categories
              </button>
              {EXAM_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryFilter(c.id)}
                  className={`btn-press rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    categoryFilter === c.id
                      ? 'text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-300'
                  }`}
                  style={categoryFilter === c.id ? { backgroundColor: c.color } : undefined}
                >
                  {c.shortLabel}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => openAddModal('pre_board')}
              className="btn-press accent-bg inline-flex items-center gap-1.5 self-start rounded-xl px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap lg:self-auto"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              New Exam
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search examinations by title, subject, category, or notes..."
                className="input-control w-full py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'upcoming' | 'today' | 'completed')
                }
                aria-label="Filter exam status"
                className="input-control px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="upcoming">Upcoming</option>
                <option value="today">Today</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'date' | 'urgency' | 'prep_asc' | 'title')
              }
              aria-label="Sort examinations"
              className="input-control px-2.5 py-1.5 text-xs"
            >
              <option value="date">Sort: Date (Soonest)</option>
              <option value="urgency">Sort: Most Urgent</option>
              <option value="prep_asc">Sort: Lowest Prep First</option>
              <option value="title">Sort: Title A–Z</option>
            </select>

            {(categoryFilter !== 'all' || statusFilter !== 'all' || searchQuery.trim()) && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('all');
                  setStatusFilter('all');
                  setSearchQuery('');
                }}
                className="btn-press inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                Reset
              </button>
            )}
          </div>
        </div>

        {filteredCards.length === 0 ? (
          <div className="surface-card flex flex-col items-center justify-center px-6 py-12 text-center">
            <CalendarDays className="mb-3 h-7 w-7 text-zinc-400" strokeWidth={1.5} />
            <p className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
              No examinations match these filters
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Reset active filters or add a new examination date.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredCards.map(({ exam, status, urgency, prep }) => {
              const cat = getExamCategoryMeta(exam.category);
              const subj = exam.subjectId
                ? subjects.find((s) => s.id === exam.subjectId)
                : null;
              const subjColor = subj ? getSubjectColor(subj) : cat.color;

              return (
                <article
                  key={exam.id}
                  className="surface-card flex flex-col justify-between overflow-hidden"
                >
                  <div className="h-0.5 w-full" style={{ backgroundColor: cat.color }} />

                  <div className="space-y-4 p-5">
                    {/* Top row: Subject Icon + Title + Live Countdown */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        {subj ? (
                          <SubjectIconTile subject={subj} size="md" />
                        ) : (
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                            style={{
                              backgroundColor: hexToRgba(cat.color, 0.14),
                              borderColor: hexToRgba(cat.color, 0.28),
                              color: cat.color,
                            }}
                          >
                            <Layers className="h-5 w-5" strokeWidth={1.75} />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span className="font-semibold" style={{ color: cat.color }}>
                              {cat.label}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span style={{ color: subjColor }}>
                              {subj?.shortName ?? 'All Subjects'}
                            </span>
                          </div>
                          <h3 className="mt-0.5 truncate font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                            {exam.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                            {formatDateLabel(exam.date)} ({exam.date}) · {exam.time}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Countdown + Target Marks + Prep Status */}
                    <div className="surface-subtle grid grid-cols-3 gap-2 p-3">
                      <div>
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Countdown</p>
                        <div className="mt-0.5">
                          <LiveCompactCountdown date={exam.date} time={exam.time} />
                        </div>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Target Score</p>
                        <p className="mt-0.5 font-mono text-xs font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                          {exam.targetMarks !== undefined && exam.maxMarks
                            ? `${exam.targetMarks}/${exam.maxMarks}`
                            : exam.targetMarks !== undefined
                              ? `${exam.targetMarks}%`
                              : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Prep Status</p>
                        <div className="mt-0.5">
                          <StatusLabel label={prep.statusLabel} tone={prep.statusTone} />
                        </div>
                      </div>
                    </div>

                    {/* Syllabus Completion vs Revision Completion */}
                    <div className="space-y-2.5 text-xs">
                      <div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-600 dark:text-zinc-300">
                            Syllabus Completion ({prep.completedChapters}/{prep.totalChapters} ch)
                          </span>
                          <span className="font-mono font-bold text-[#315EEA] tabular-nums">
                            {prep.syllabusPct}%
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                          <div
                            className="progress-smooth h-full rounded-full bg-[#315EEA]"
                            style={{ width: `${prep.syllabusPct}%` }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-600 dark:text-zinc-300">
                            Revision Completion ({prep.revisedChapters}/{prep.totalChapters} ch)
                          </span>
                          <span className="font-mono font-bold text-[#8051C9] tabular-nums">
                            {prep.revisionPct}%
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                          <div
                            className="progress-smooth h-full rounded-full bg-[#8051C9]"
                            style={{ width: `${prep.revisionPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {exam.notes && (
                      <p className="line-clamp-2 text-xs text-zinc-600 dark:text-zinc-300">
                        {exam.notes}
                      </p>
                    )}
                  </div>

                  {/* Card Footer Controls */}
                  <div className="flex items-center justify-between gap-2 border-t border-zinc-200/60 px-5 py-3 dark:border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      {exam.isPrimary ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#315EEA]">
                          <Star className="h-3.5 w-3.5" fill="currentColor" />
                          Primary
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSelectPrimaryExam(exam.id)}
                          className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06] whitespace-nowrap"
                        >
                          <Star className="h-3 w-3" strokeWidth={1.75} />
                          Set Primary
                        </button>
                      )}
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: urgency.color }}
                      >
                        {status === 'completed'
                          ? 'Completed'
                          : status === 'today'
                            ? 'Today'
                            : urgency.phaseLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(exam)}
                        className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
                        aria-label={`Edit ${exam.title}`}
                        title="Edit examination"
                      >
                        <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>

                      {exam.source === 'custom' &&
                        (confirmDeleteId === exam.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteExam(exam)}
                              className="btn-press rounded-lg bg-red-600 px-2 py-1 text-xs font-semibold text-white"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 text-xs text-zinc-500"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(exam.id)}
                            className="btn-press rounded-lg p-1.5 text-zinc-400 hover:text-red-500"
                            aria-label={`Delete ${exam.title}`}
                            title="Delete examination"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        ))}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4 & 5: Examination Preparation Intelligence + Smart Exam Planner */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* 4. Examination Preparation Intelligence Panel */}
        <section className="surface-card flex flex-col justify-between p-6 xl:col-span-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#8051C9]/30 bg-[#8051C9]/12 text-[#8051C9]">
                  <Target className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                    Preparation Intelligence
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Real syllabus &amp; revision metrics from your chapters
                  </p>
                </div>
              </div>
              <span className="font-mono text-lg font-bold text-[#315EEA] tabular-nums">
                {syllabusMemory.completionPct}%
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="surface-subtle p-3">
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Total Chapters</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-zinc-900 tabular-nums dark:text-zinc-50">
                  {syllabusMemory.totalChapters}
                </p>
              </div>
              <div className="surface-subtle p-3">
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Completed</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-[#159653] tabular-nums">
                  {syllabusMemory.completedChapters}
                </p>
              </div>
              <div className="surface-subtle p-3">
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Remaining</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-[#D97716] tabular-nums">
                  {syllabusMemory.remainingChapters}
                </p>
              </div>
              <div className="surface-subtle p-3">
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Revised (≥1×)</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-[#8051C9] tabular-nums">
                  {syllabusMemory.revisionCompleted}
                  <span className="ml-1 text-[11px] font-normal text-zinc-400">
                    ({syllabusMemory.revisionCompletionPct}%)
                  </span>
                </p>
              </div>
              <div className="surface-subtle p-3">
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">In Progress</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-[#078C99] tabular-nums">
                  {syllabusMemory.inProgressChapters}
                </p>
              </div>
              <div className="surface-subtle p-3">
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">Pending Revisions</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-rose-500 tabular-nums">
                  {syllabusMemory.revisionPending}
                </p>
              </div>
            </div>

            {/* Pending Topics List */}
            <div className="space-y-2.5 border-t border-zinc-200/70 pt-4 dark:border-white/[0.07]">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  <BookOpen className="h-3.5 w-3.5 text-[#D97716]" strokeWidth={1.75} />
                  Pending Topics ({pendingTopics.length})
                </p>
                <select
                  value={prepSubjectFilter}
                  onChange={(e) => setPrepSubjectFilter(e.target.value)}
                  className="input-control px-2.5 py-1 text-[11px]"
                  aria-label="Filter pending topics by subject"
                >
                  <option value="all">All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shortName}
                    </option>
                  ))}
                </select>
              </div>

              {pendingTopics.length === 0 ? (
                <div className="surface-subtle flex items-center gap-2.5 px-4 py-5 text-xs text-[#159653]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} />
                  All chapters in this scope are marked completed!
                </div>
              ) : (
                <>
                  <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {(showAllPendingTopics ? pendingTopics : pendingTopics.slice(0, 7)).map(
                      ({ chapter, subject, pct }) => {
                        const color = getSubjectColor(subject);
                        return (
                          <li
                            key={chapter.id}
                            className="surface-subtle flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                                {chapter.name}
                              </p>
                              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                                <span style={{ color }} className="font-semibold">
                                  {subject?.shortName ?? 'Subject'}
                                </span>{' '}
                                · {chapter.status === 'in_progress' ? 'In progress' : 'Not started'} ·{' '}
                                {chapter.revisionDates.length} rev
                              </p>
                            </div>
                            <span
                              className="shrink-0 font-mono text-xs font-bold tabular-nums"
                              style={{ color }}
                            >
                              {pct}%
                            </span>
                          </li>
                        );
                      }
                    )}
                  </ul>

                  {pendingTopics.length > 7 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPendingTopics((v) => !v)}
                      className="accent-text text-xs font-semibold hover:underline"
                    >
                      {showAllPendingTopics
                        ? 'Show fewer topics'
                        : `Show all ${pendingTopics.length} pending topics`}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* 5. Smart Exam Planner (Conflict-free & Confirmation-gated) */}
        <section className="surface-card flex flex-col justify-between space-y-4 p-6 xl:col-span-7">
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#078C99]/30 bg-[#078C99]/12 text-[#078C99]">
                  <CalendarCheck className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                    Smart Exam Planner
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Distributes incomplete chapters &amp; revisions across open days without timetable overlaps
                  </p>
                </div>
              </div>
            </div>

            {/* Planner Parameters */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Target Exam
                </label>
                <select
                  value={plannerTargetExamId}
                  onChange={(e) => setPlannerTargetExamId(e.target.value)}
                  className="input-control mt-1 w-full px-3 py-1.5 text-xs"
                >
                  {upcomingExams.length === 0 ? (
                    <option value="">No upcoming exams</option>
                  ) : (
                    upcomingExams.map((r) => (
                      <option key={r.exam.id} value={r.exam.id}>
                        {r.exam.title} ({r.daysLeft === 0 ? 'Today' : `${r.daysLeft}d`})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Horizon
                </label>
                <select
                  value={plannerHorizonDays}
                  onChange={(e) => setPlannerHorizonDays(Number(e.target.value))}
                  className="input-control mt-1 w-full px-2.5 py-1.5 text-xs"
                >
                  <option value={3}>3 days</option>
                  <option value={7}>7 days</option>
                  <option value={14}>14 days</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Daily Slots
                </label>
                <select
                  value={plannerBlocksPerDay}
                  onChange={(e) => setPlannerBlocksPerDay(Number(e.target.value))}
                  className="input-control mt-1 w-full px-2.5 py-1.5 text-xs"
                >
                  <option value={1}>1 / day</option>
                  <option value={2}>2 / day</option>
                  <option value={3}>3 / day</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Start &amp; Duration
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="time"
                    value={plannerStartTime}
                    onChange={(e) => setPlannerStartTime(e.target.value)}
                    className="input-control w-full px-2 py-1.5 font-mono text-xs tabular-nums"
                  />
                  <select
                    value={plannerBlockMinutes}
                    onChange={(e) => setPlannerBlockMinutes(Number(e.target.value))}
                    className="input-control px-2 py-1.5 font-mono text-xs tabular-nums"
                  >
                    <option value={30}>30m</option>
                    <option value={45}>45m</option>
                    <option value={60}>60m</option>
                    <option value={90}>90m</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Proposed Schedule Preview */}
            {!activePlannerExam ? (
              <div className="surface-subtle py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Add or select an upcoming examination to generate a conflict-free study plan.
              </div>
            ) : proposedPlan.length === 0 ? (
              <div className="surface-subtle flex flex-col items-center justify-center py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                <CheckCircle2 className="mb-2 h-6 w-6 text-[#159653]" strokeWidth={1.75} />
                All chapters for <strong>{activePlannerExam.title}</strong> are already completed &amp; revised or already scheduled in your Study Planner.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>
                    {selectedProposedTasks.length} of {proposedPlan.length} overlap-free preparation blocks selected
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const allSelected = selectedProposedTasks.length === proposedPlan.length;
                      const next: Record<string, boolean> = {};
                      for (const p of proposedPlan) next[p.key] = !allSelected;
                      setSelectedPlanKeys(next);
                    }}
                    className="accent-text font-semibold hover:underline"
                  >
                    {selectedProposedTasks.length === proposedPlan.length
                      ? 'Deselect All'
                      : 'Select All'}
                  </button>
                </div>

                <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {proposedPlan.map((block) => {
                    const checked = Boolean(selectedPlanKeys[block.key]);
                    return (
                      <li key={block.key}>
                        <label
                          className={`surface-subtle flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors ${
                            checked ? 'border-[#315EEA]/40' : 'opacity-65'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedPlanKeys((prev) => ({
                                  ...prev,
                                  [block.key]: e.target.checked,
                                }))
                              }
                            />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                                {block.title}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                <span
                                  className="font-semibold"
                                  style={{ color: block.subjectColor }}
                                >
                                  {block.subjectShortName}
                                </span>{' '}
                                · {block.reason}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                            <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                              {formatDateLabel(block.date)}
                            </p>
                            <p className="text-zinc-500 dark:text-zinc-400">
                              {block.startTime}–{block.endTime} ({block.plannedMinutes}m)
                            </p>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {/* Explicit User Confirmation Bar before creating tasks */}
          {proposedPlan.length > 0 && (
            <div className="border-t border-zinc-200/70 pt-3.5 dark:border-white/[0.07]">
              {awaitingPlanConfirmation ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-[#315EEA]/40 bg-[#315EEA]/10 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2 text-xs text-zinc-800 dark:text-zinc-100">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#315EEA]" strokeWidth={1.75} />
                    <span>
                      Confirm adding <strong>{selectedProposedTasks.length}</strong> non-overlapping
                      task{selectedProposedTasks.length === 1 ? '' : 's'} directly to your Study Planner?
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={addingPlanTasks}
                      onClick={() => void handleConfirmAddPlanTasks()}
                      className="btn-press rounded-lg bg-[#159653] px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      {addingPlanTasks ? 'Adding...' : 'Confirm & Add Tasks'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAwaitingPlanConfirmation(false)}
                      className="btn-press rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:border-white/15 dark:text-zinc-300"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <AlertCircle className="h-3.5 w-3.5 text-[#078C99]" strokeWidth={1.75} />
                    Slots automatically avoid existing Study Planner tasks.
                  </span>
                  <button
                    type="button"
                    disabled={selectedProposedTasks.length === 0}
                    onClick={() => setAwaitingPlanConfirmation(true)}
                    className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    <ListChecks className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Schedule {selectedProposedTasks.length} Task
                    {selectedProposedTasks.length === 1 ? '' : 's'} in Planner
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 6. Visual Analytics */}
      <ExamAnalyticsCharts
        todayKey={todayKey}
        syllabusMemory={syllabusMemory}
        examRows={enrichedExams.map((r) => ({
          exam: r.exam,
          daysLeft: r.daysLeft,
          status: r.status,
          prep: r.prep,
        }))}
        tasks={tasks}
        subjects={subjects}
      />

      {/* Add / Edit Examination Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingExam ? 'Edit examination' : 'Add examination'}
        >
          <form
            onSubmit={handleSaveModal}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card max-h-[92vh] w-full max-w-2xl overflow-y-auto p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#315EEA]/15 text-[#315EEA]">
                  <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                    {editingExam ? 'Edit Examination Schedule' : 'Schedule New Examination'}
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Uses your local timezone for exact countdown calculations.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.08]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Examination Title *
                </label>
                <input
                  autoFocus
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g. Mathematics Pre-Board I / Science Practical"
                  className="input-control mt-1 w-full px-3.5 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as ExamCategory)}
                    disabled={editingExam?.source === 'profile'}
                    className="input-control mt-1 w-full px-3 py-2 text-xs disabled:opacity-70"
                  >
                    {EXAM_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Subject Scope
                  </label>
                  <select
                    value={formSubjectId}
                    onChange={(e) => {
                      setFormSubjectId(e.target.value);
                      setFormChapterIds([]);
                    }}
                    disabled={editingExam?.source === 'profile'}
                    className="input-control mt-1 w-full px-3 py-2 text-xs disabled:opacity-70"
                  >
                    <option value="">All / Full Syllabus</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Examination Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Local Start Time
                  </label>
                  <input
                    type="time"
                    required
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    className="input-control mt-1 w-full px-3 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Target
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formTargetMarks}
                      onChange={(e) => setFormTargetMarks(e.target.value)}
                      placeholder="75"
                      className="input-control mt-1 w-full px-2.5 py-2 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Max
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={formMaxMarks}
                      onChange={(e) => setFormMaxMarks(e.target.value)}
                      disabled={editingExam?.source === 'profile'}
                      className="input-control mt-1 w-full px-2.5 py-2 font-mono text-xs tabular-nums disabled:opacity-70"
                    />
                  </div>
                </div>
              </div>

              {/* Optional Chapter-level Syllabus Selection for Subject Exams */}
              {editingExam?.source !== 'profile' && modalSubjectChapters.length > 0 && (
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Chapters Included ({formChapterIds.length === 0 ? 'All Subject Chapters' : `${formChapterIds.length} selected`})
                    </label>
                    {formChapterIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFormChapterIds([])}
                        className="text-[11px] text-zinc-400 hover:text-zinc-600"
                      >
                        Reset to all
                      </button>
                    )}
                  </div>
                  <div className="surface-subtle mt-1.5 grid max-h-36 grid-cols-1 gap-1.5 overflow-y-auto p-3 sm:grid-cols-2">
                    {modalSubjectChapters.map((ch) => {
                      const checked = formChapterIds.includes(ch.id);
                      return (
                        <label
                          key={ch.id}
                          className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700 dark:text-zinc-300"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setFormChapterIds((prev) =>
                                e.target.checked
                                  ? [...prev, ch.id]
                                  : prev.filter((id) => id !== ch.id)
                              );
                            }}
                          />
                          <span className="truncate">{ch.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {editingExam?.source !== 'profile' && (
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Syllabus Scope / Preparation Notes
                  </label>
                  <textarea
                    rows={2}
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Chapters covered, practical viva topics, or marking reminders..."
                    className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                  />
                </div>
              )}

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={formMakePrimary}
                  onChange={(e) => setFormMakePrimary(e.target.checked)}
                />
                Set as Primary Hero Countdown Examination
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={2} />
                {editingExam ? 'Save Changes' : 'Save Examination'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
