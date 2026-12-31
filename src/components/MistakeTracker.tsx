import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Eye,
  FileWarning,
  Filter,
  History,
  Lightbulb,
  ListChecks,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Sigma,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db } from '../db/database';
import { createId, formatDateLabel, getLocalDateKey, shiftDateKey } from '../lib/dateUtils';
import { getSubjectColor, hexToRgba, StatusLabel, SubjectIconTile } from '../lib/subjectTheme';
import type {
  Chapter,
  MistakeCategory,
  MistakeEntry,
  MistakePriority,
  MistakeSeverity,
  MistakeStatus,
  Subject,
} from '../types/study';

interface MistakeTrackerProps {
  subjects: Subject[];
  chapters: Chapter[];
  mistakes: MistakeEntry[];
}

const PRIMARY_CATEGORIES: Array<{
  id: MistakeCategory;
  label: string;
  description: string;
  color: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    id: 'concept',
    label: 'Concept Gap',
    description: 'Core theory or principle was unclear',
    color: '#8051C9',
    icon: BookOpen,
  },
  {
    id: 'calculation',
    label: 'Calculation Error',
    description: 'Arithmetic, sign, or unit slip',
    color: '#D97716',
    icon: Sigma,
  },
  {
    id: 'misreading',
    label: 'Misreading',
    description: 'Missed a keyword, NOT, or condition',
    color: '#C13D7C',
    icon: Eye,
  },
  {
    id: 'formula',
    label: 'Formula Error',
    description: 'Wrong formula or recalled coefficient',
    color: '#315EEA',
    icon: FileWarning,
  },
  {
    id: 'presentation',
    label: 'Presentation Error',
    description: 'Missing steps, units, diagram, or format',
    color: '#078C99',
    icon: Pencil,
  },
];

const CATEGORY_META: Record<
  MistakeCategory,
  { label: string; color: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }
> = {
  concept: { label: 'Concept Gap', color: '#8051C9', icon: BookOpen },
  calculation: { label: 'Calculation Error', color: '#D97716', icon: Sigma },
  misreading: { label: 'Misreading', color: '#C13D7C', icon: Eye },
  formula: { label: 'Formula Error', color: '#315EEA', icon: FileWarning },
  presentation: { label: 'Presentation Error', color: '#078C99', icon: Pencil },
  silly: { label: 'Careless Slip', color: '#C13D7C', icon: AlertTriangle },
  memory: { label: 'Memory / Formula', color: '#315EEA', icon: FileWarning },
  time_pressure: { label: 'Time Pressure', color: '#D97716', icon: Clock },
};

const SEVERITY_META: Record<
  MistakeSeverity,
  { label: string; tone: 'neutral' | 'amber' | 'rose' | 'purple'; color: string }
> = {
  low: { label: 'Low', tone: 'neutral', color: '#64748b' },
  medium: { label: 'Medium', tone: 'amber', color: '#D97716' },
  high: { label: 'High', tone: 'rose', color: '#DC2626' },
  critical: { label: 'Critical', tone: 'purple', color: '#C13D7C' },
};

const PRIORITY_META: Record<MistakePriority, { label: string; weight: number }> = {
  high: { label: 'P1 High', weight: 3 },
  medium: { label: 'P2 Medium', weight: 2 },
  low: { label: 'P3 Low', weight: 1 },
};

const STATUS_META: Record<MistakeStatus, { label: string; tone: 'rose' | 'amber' | 'green' }> = {
  open: { label: 'Open', tone: 'rose' },
  reviewed: { label: 'Reviewed', tone: 'amber' },
  resolved: { label: 'Resolved', tone: 'green' },
};

export const MistakeTracker: React.FC<MistakeTrackerProps> = ({
  subjects,
  chapters,
  mistakes,
}) => {
  const { notify } = useToast();
  const todayKey = getLocalDateKey();

  const [viewMode, setViewMode] = useState<'log' | 'analytics'>('log');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state
  const [subjectId, setSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [topic, setTopic] = useState('');
  const [category, setCategory] = useState<MistakeCategory>('concept');
  const [severity, setSeverity] = useState<MistakeSeverity>('medium');
  const [priority, setPriority] = useState<MistakePriority>('medium');
  const [questionPrompt, setQuestionPrompt] = useState('');
  const [whatWentWrong, setWhatWentWrong] = useState('');
  const [correctApproach, setCorrectApproach] = useState('');
  const [correctionNotes, setCorrectionNotes] = useState('');
  const [keyTakeaway, setKeyTakeaway] = useState('');
  const [nextReviewDate, setNextReviewDate] = useState(() => shiftDateKey(getLocalDateKey(), 3));

  // Filter & search state
  const [filterStatus, setFilterStatus] = useState<'all' | MistakeStatus>('all');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterChapter, setFilterChapter] = useState('all');
  const [filterCategory, setFilterCategory] = useState<'all' | MistakeCategory>('all');
  const [filterSeverity, setFilterSeverity] = useState<'all' | MistakeSeverity>('all');
  const [repeatedOnly, setRepeatedOnly] = useState(false);
  const [dueOnly, setDueOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'priority' | 'repeats' | 'recent' | 'review'>('priority');
  const [search, setSearch] = useState('');

  // Inline states
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewNextDate, setReviewNextDate] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const formChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === (subjectId || subjects[0]?.id))
        .sort((a, b) => a.order - b.order),
    [chapters, subjectId, subjects]
  );

  const filterChapters = useMemo(() => {
    if (filterSubject === 'all') return [];
    return chapters
      .filter((c) => c.subjectId === filterSubject)
      .sort((a, b) => a.order - b.order);
  }, [chapters, filterSubject]);

  // Smart duplicate / repeated mistake detection while entering a new mistake
  const similarExistingMistake = useMemo(() => {
    if (editingId) return null;
    const cleanTopic = topic.trim().toLowerCase();
    if (cleanTopic.length < 4) return null;
    const tokens = cleanTopic.split(/\s+/).filter((t) => t.length >= 3);
    if (tokens.length === 0) return null;

    return (
      mistakes.find((m) => {
        if (m.subjectId !== (subjectId || subjects[0]?.id)) return false;
        const mTopic = m.topic.toLowerCase();
        if (mTopic === cleanTopic) return true;
        const sameChapter = chapterId && m.chapterId === chapterId;
        const matchedTokens = tokens.filter((tk) => mTopic.includes(tk));
        return sameChapter ? matchedTokens.length >= 1 : matchedTokens.length >= 2;
      }) ?? null
    );
  }, [editingId, topic, subjectId, subjects, chapterId, mistakes]);

  // Real computed statistics
  const stats = useMemo(() => {
    const total = mistakes.length;
    const open = mistakes.filter((m) => m.status === 'open').length;
    const reviewed = mistakes.filter((m) => m.status === 'reviewed').length;
    const resolved = mistakes.filter((m) => m.status === 'resolved').length;
    const repeated = mistakes.filter((m) => (m.repeatCount ?? 1) > 1).length;
    const totalOccurrences = mistakes.reduce((sum, m) => sum + (m.repeatCount ?? 1), 0);
    const dueToday = mistakes.filter(
      (m) => m.status !== 'resolved' && m.nextReviewDate && m.nextReviewDate <= todayKey
    ).length;
    const resolutionRate = total > 0 ? Math.round((resolved / total) * 100) : 0;

    const bySubject = subjects
      .map((s) => {
        const items = mistakes.filter((m) => m.subjectId === s.id);
        const sResolved = items.filter((m) => m.status === 'resolved').length;
        const sOpen = items.filter((m) => m.status !== 'resolved').length;
        const sRepeated = items.filter((m) => (m.repeatCount ?? 1) > 1).length;
        return {
          subject: s,
          total: items.length,
          open: sOpen,
          resolved: sResolved,
          repeated: sRepeated,
          rate: items.length > 0 ? Math.round((sResolved / items.length) * 100) : 0,
        };
      })
      .sort((a, b) => b.total - a.total);

    const byCategory = PRIMARY_CATEGORIES.map((cat) => {
      const count = mistakes.filter((m) => {
        if (cat.id === 'formula' && m.category === 'memory') return true;
        return m.category === cat.id;
      }).length;
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      return { ...cat, count, pct };
    });

    const chapterMap = new Map<
      string,
      { chapterId: string; chapterName: string; subject?: Subject; total: number; open: number; repeats: number }
    >();
    for (const m of mistakes) {
      if (!m.chapterId) continue;
      const ch = chapters.find((c) => c.id === m.chapterId);
      if (!ch) continue;
      const subj = subjects.find((s) => s.id === m.subjectId);
      const cur = chapterMap.get(ch.id) ?? {
        chapterId: ch.id,
        chapterName: ch.name,
        subject: subj,
        total: 0,
        open: 0,
        repeats: 0,
      };
      cur.total += 1;
      if (m.status !== 'resolved') cur.open += 1;
      if ((m.repeatCount ?? 1) > 1) cur.repeats += 1;
      chapterMap.set(ch.id, cur);
    }
    const chapterHotspots = Array.from(chapterMap.values())
      .sort((a, b) => b.open - a.open || b.repeats - a.repeats || b.total - a.total)
      .slice(0, 6);

    return {
      total,
      open,
      reviewed,
      resolved,
      repeated,
      totalOccurrences,
      dueToday,
      resolutionRate,
      bySubject,
      byCategory,
      chapterHotspots,
    };
  }, [mistakes, subjects, chapters, todayKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...mistakes]
      .filter((m) => {
        if (filterStatus !== 'all' && m.status !== filterStatus) return false;
        if (filterSubject !== 'all' && m.subjectId !== filterSubject) return false;
        if (filterChapter !== 'all' && m.chapterId !== filterChapter) return false;
        if (filterCategory !== 'all' && m.category !== filterCategory) return false;
        if (filterSeverity !== 'all' && (m.severity ?? 'medium') !== filterSeverity) return false;
        if (repeatedOnly && (m.repeatCount ?? 1) <= 1) return false;
        if (dueOnly && (m.status === 'resolved' || !m.nextReviewDate || m.nextReviewDate > todayKey)) {
          return false;
        }
        if (
          q &&
          !`${m.topic} ${m.questionPrompt} ${m.whatWentWrong} ${m.correctApproach} ${m.correctionNotes ?? ''} ${m.keyTakeaway ?? ''}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'repeats') {
          return (b.repeatCount ?? 1) - (a.repeatCount ?? 1) || b.createdAt - a.createdAt;
        }
        if (sortBy === 'recent') {
          return (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt);
        }
        if (sortBy === 'review') {
          const da = a.nextReviewDate ?? '9999-12-31';
          const db = b.nextReviewDate ?? '9999-12-31';
          return da.localeCompare(db) || b.createdAt - a.createdAt;
        }
        // priority
        const pa = PRIORITY_META[a.priority ?? 'medium'].weight;
        const pb = PRIORITY_META[b.priority ?? 'medium'].weight;
        const statusRank = (s: MistakeStatus) => (s === 'open' ? 2 : s === 'reviewed' ? 1 : 0);
        return (
          statusRank(b.status) - statusRank(a.status) ||
          pb - pa ||
          (b.repeatCount ?? 1) - (a.repeatCount ?? 1) ||
          b.createdAt - a.createdAt
        );
      });
  }, [
    mistakes,
    filterStatus,
    filterSubject,
    filterChapter,
    filterCategory,
    filterSeverity,
    repeatedOnly,
    dueOnly,
    todayKey,
    search,
    sortBy,
  ]);

  const resetForm = () => {
    setEditingId(null);
    setSubjectId(subjects[0]?.id ?? '');
    setChapterId('');
    setTopic('');
    setCategory('concept');
    setSeverity('medium');
    setPriority('medium');
    setQuestionPrompt('');
    setWhatWentWrong('');
    setCorrectApproach('');
    setCorrectionNotes('');
    setKeyTakeaway('');
    setNextReviewDate(shiftDateKey(getLocalDateKey(), 3));
  };

  const openCreateModal = () => {
    resetForm();
    if (filterSubject !== 'all') setSubjectId(filterSubject);
    if (filterChapter !== 'all') setChapterId(filterChapter);
    setModalOpen(true);
  };

  const openEditModal = (item: MistakeEntry) => {
    setEditingId(item.id);
    setSubjectId(item.subjectId || subjects[0]?.id || '');
    setChapterId(item.chapterId ?? '');
    setTopic(item.topic);
    setCategory(item.category);
    setSeverity(item.severity ?? 'medium');
    setPriority(item.priority ?? 'medium');
    setQuestionPrompt(item.questionPrompt);
    setWhatWentWrong(item.whatWentWrong);
    setCorrectApproach(item.correctApproach);
    setCorrectionNotes(item.correctionNotes ?? '');
    setKeyTakeaway(item.keyTakeaway ?? '');
    setNextReviewDate(item.nextReviewDate ?? '');
    setModalOpen(true);
  };

  const handleSaveMistake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || !whatWentWrong.trim()) return;
    const now = Date.now();
    try {
      if (editingId) {
        await db.mistakes.update(editingId, {
          subjectId: subjectId || subjects[0]?.id || '',
          chapterId: chapterId || null,
          topic: topic.trim(),
          category,
          severity,
          priority,
          questionPrompt: questionPrompt.trim(),
          whatWentWrong: whatWentWrong.trim(),
          correctApproach: correctApproach.trim(),
          correctionNotes: correctionNotes.trim(),
          keyTakeaway: keyTakeaway.trim(),
          nextReviewDate: nextReviewDate || null,
          updatedAt: now,
        });
        notify({ title: 'Mistake updated', message: topic.trim(), tone: 'success' });
      } else {
        await db.mistakes.add({
          id: createId('mst'),
          subjectId: subjectId || subjects[0]?.id || '',
          chapterId: chapterId || null,
          topic: topic.trim(),
          category,
          severity,
          priority,
          questionPrompt: questionPrompt.trim(),
          whatWentWrong: whatWentWrong.trim(),
          correctApproach: correctApproach.trim(),
          correctionNotes: correctionNotes.trim(),
          keyTakeaway: keyTakeaway.trim(),
          status: 'open',
          reviewCount: 0,
          repeatCount: 1,
          nextReviewDate: nextReviewDate || null,
          reviewHistory: [],
          lastReviewedAt: null,
          createdAt: now,
          updatedAt: now,
        });
        notify({ title: 'Mistake logged', message: topic.trim(), tone: 'success' });
      }
      setModalOpen(false);
      resetForm();
    } catch {
      notify({
        title: 'Save failed',
        message: 'Could not store mistake entry locally.',
        tone: 'error',
      });
    }
  };

  const handleIncrementRepeat = async (item: MistakeEntry, fromDuplicatePrompt = false) => {
    const nextRepeat = (item.repeatCount ?? 1) + 1;
    const now = Date.now();
    const nextStatus: MistakeStatus = item.status === 'resolved' ? 'open' : item.status;
    const nextHistory = [
      ...(item.reviewHistory ?? []),
      {
        reviewedAt: now,
        status: nextStatus,
        note: `Repeated occurrence #${nextRepeat}`,
      },
    ];
    await db.mistakes.update(item.id, {
      repeatCount: nextRepeat,
      status: nextStatus,
      nextReviewDate: shiftDateKey(todayKey, 1),
      reviewHistory: nextHistory,
      lastReviewedAt: now,
      updatedAt: now,
    });
    notify({
      title: 'Repeat count updated',
      message: `${item.topic} marked as ${nextRepeat}× repeated.`,
      tone: 'warning',
    });
    if (fromDuplicatePrompt) {
      setModalOpen(false);
      resetForm();
    }
  };

  const openReviewBox = (item: MistakeEntry) => {
    setReviewingId(item.id);
    setReviewNote('');
    setReviewNextDate(shiftDateKey(todayKey, item.status === 'open' ? 3 : 7));
  };

  const handleSubmitReview = async (item: MistakeEntry, nextStatus: MistakeStatus) => {
    const now = Date.now();
    const nextHistory = [
      ...(item.reviewHistory ?? []),
      {
        reviewedAt: now,
        status: nextStatus,
        note: reviewNote.trim() || undefined,
      },
    ];
    await db.mistakes.update(item.id, {
      status: nextStatus,
      reviewCount: item.reviewCount + 1,
      nextReviewDate: nextStatus === 'resolved' ? null : reviewNextDate || null,
      reviewHistory: nextHistory,
      lastReviewedAt: now,
      updatedAt: now,
    });
    setReviewingId(null);
    setReviewNote('');
    notify({
      title: nextStatus === 'resolved' ? 'Mistake resolved' : 'Review recorded',
      message: item.topic,
      tone: 'success',
    });
  };

  const handleQuickStatus = async (item: MistakeEntry, nextStatus: MistakeStatus) => {
    const now = Date.now();
    const nextHistory = [
      ...(item.reviewHistory ?? []),
      {
        reviewedAt: now,
        status: nextStatus,
      },
    ];
    await db.mistakes.update(item.id, {
      status: nextStatus,
      reviewCount: nextStatus === 'open' ? item.reviewCount : item.reviewCount + 1,
      nextReviewDate: nextStatus === 'resolved' ? null : item.nextReviewDate ?? shiftDateKey(todayKey, 3),
      reviewHistory: nextHistory,
      lastReviewedAt: now,
      updatedAt: now,
    });
    notify({
      title:
        nextStatus === 'resolved'
          ? 'Marked as Resolved'
          : nextStatus === 'reviewed'
            ? 'Marked as Reviewed'
            : 'Reopened for Review',
      message: item.topic,
      tone: nextStatus === 'resolved' ? 'success' : 'info',
    });
  };

  const handleDelete = async (item: MistakeEntry) => {
    await db.mistakes.delete(item.id);
    setConfirmDeleteId(null);
    notify({ title: 'Mistake deleted', message: item.topic, tone: 'info' });
  };

  const clearFilters = () => {
    setFilterStatus('all');
    setFilterSubject('all');
    setFilterChapter('all');
    setFilterCategory('all');
    setFilterSeverity('all');
    setRepeatedOnly(false);
    setDueOnly(false);
    setSearch('');
  };

  const hasActiveFilters =
    filterStatus !== 'all' ||
    filterSubject !== 'all' ||
    filterChapter !== 'all' ||
    filterCategory !== 'all' ||
    filterSeverity !== 'all' ||
    repeatedOnly ||
    dueOnly ||
    search.trim().length > 0;

  return (
    <div className="space-y-5">
      {/* Premium Section Header */}
      <section className="surface-card overflow-hidden">
        <div
          className="h-1 w-full"
          style={{
            background: 'linear-gradient(90deg, #DC2626 0%, #D97716 45%, #159653 100%)',
          }}
        />
        <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: 'rgba(220, 38, 38, 0.12)',
                borderColor: 'rgba(220, 38, 38, 0.28)',
                color: '#DC2626',
              }}
            >
              <AlertTriangle className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
                Mistake Tracker
              </h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                Capture exam slips, detect repeated patterns by chapter, document personal takeaways, and schedule spaced error reviews.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="inline-flex rounded-xl bg-zinc-200/75 p-1 dark:bg-white/[0.06]">
              <button
                type="button"
                onClick={() => setViewMode('log')}
                className={`btn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  viewMode === 'log'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <ListChecks className="h-3.5 w-3.5" strokeWidth={1.75} />
                Mistake Log
              </button>
              <button
                type="button"
                onClick={() => setViewMode('analytics')}
                className={`btn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  viewMode === 'analytics'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Analytics &amp; Patterns
              </button>
            </div>

            <button
              type="button"
              onClick={openCreateModal}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Log Mistake
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 divide-y divide-zinc-200/60 border-t border-zinc-200/70 sm:grid-cols-5 sm:divide-x sm:divide-y-0 dark:divide-white/[0.06] dark:border-white/[0.07]">
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Active (Open)</p>
            <p className="mt-1 font-mono text-xl font-bold text-rose-500 tabular-nums">
              {stats.open}
              <span className="ml-1.5 text-xs font-normal text-zinc-400">
                / {stats.total}
              </span>
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Reviewed</p>
            <p className="mt-1 font-mono text-xl font-bold text-amber-500 tabular-nums">
              {stats.reviewed}
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Resolution Rate</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#159653] tabular-nums">
              {stats.resolutionRate}%
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Repeated Patterns</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#C13D7C] tabular-nums">
              {stats.repeated}
            </p>
          </div>
          <div className="col-span-2 px-5 py-3.5 sm:col-span-1">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Due for Review</p>
            <button
              type="button"
              onClick={() => {
                setViewMode('log');
                setDueOnly((v) => !v);
              }}
              className="mt-1 inline-flex items-center gap-1.5 text-left font-mono text-xl font-bold text-[#315EEA] tabular-nums hover:underline"
            >
              {stats.dueToday}
              <CalendarClock className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </section>

      {/* Due Review Queue Banner */}
      {stats.dueToday > 0 && viewMode === 'log' && !dueOnly && (
        <div className="surface-card flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
              <CalendarClock className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <p className="text-xs text-zinc-700 dark:text-zinc-300">
              <strong className="font-mono tabular-nums text-amber-500">{stats.dueToday}</strong>{' '}
              mistake{stats.dueToday === 1 ? ' is' : 's are'} scheduled for review on or before today.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDueOnly(true)}
            className="btn-press rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 hover:bg-amber-500/20 dark:text-amber-300 whitespace-nowrap"
          >
            Focus Due Queue
          </button>
        </div>
      )}

      {viewMode === 'analytics' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Subject-wise Mistake Statistics */}
            <section className="surface-card p-6 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                    Subject-wise Mistake Breakdown
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Open vs resolved distribution across subjects
                  </p>
                </div>
                <span className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {stats.totalOccurrences} total occurrences
                </span>
              </div>

              {stats.total === 0 ? (
                <p className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Log mistakes from tests or practice to populate subject analytics.
                </p>
              ) : (
                <div className="mt-5 space-y-4">
                  {stats.bySubject.map((row) => {
                    const color = getSubjectColor(row.subject);
                    return (
                      <div key={row.subject.id}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setFilterSubject(row.subject.id);
                              setViewMode('log');
                            }}
                            className="flex min-w-0 items-center gap-2.5 text-left hover:opacity-80"
                          >
                            <SubjectIconTile subject={row.subject} size="sm" />
                            <span className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                              {row.subject.shortName}
                            </span>
                          </button>
                          <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                            <span className="text-rose-500">{row.open} open</span>
                            <span className="text-emerald-500">{row.resolved} resolved</span>
                            {row.repeated > 0 && (
                              <span className="text-[#C13D7C]">{row.repeated} repeated</span>
                            )}
                            <span className="w-9 text-right font-semibold" style={{ color }}>
                              {row.rate}%
                            </span>
                          </div>
                        </div>
                        <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                          {row.total > 0 && (
                            <>
                              <div
                                className="h-full transition-[width] duration-300"
                                style={{
                                  width: `${(row.resolved / row.total) * 100}%`,
                                  backgroundColor: '#159653',
                                }}
                                title={`${row.resolved} resolved`}
                              />
                              <div
                                className="h-full transition-[width] duration-300"
                                style={{
                                  width: `${(row.open / row.total) * 100}%`,
                                  backgroundColor: color,
                                  opacity: 0.75,
                                }}
                                title={`${row.open} open/reviewed`}
                              />
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Category Distribution */}
            <section className="surface-card p-6 lg:col-span-5">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Mistake Categories
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Root-cause breakdown across all logged errors
              </p>

              <div className="mt-5 space-y-3.5">
                {stats.byCategory.map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setFilterCategory(cat.id);
                        setViewMode('log');
                      }}
                      className="block w-full text-left transition-opacity hover:opacity-85"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 font-medium text-zinc-800 dark:text-zinc-200">
                          <span
                            className="inline-flex h-6 w-6 items-center justify-center rounded-lg"
                            style={{
                              backgroundColor: hexToRgba(cat.color, 0.14),
                              color: cat.color,
                            }}
                          >
                            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </span>
                          {cat.label}
                        </span>
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">
                          {cat.count} ({cat.pct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                        <div
                          className="h-full rounded-full transition-[width] duration-300"
                          style={{ width: `${cat.pct}%`, backgroundColor: cat.color }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Chapter Hotspots & Improvement Summary */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="surface-card p-6 lg:col-span-7">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-rose-500" strokeWidth={1.75} />
                <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                  Chapter-wise Error Hotspots
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Chapters with unresolved or repeated mistakes
              </p>

              {stats.chapterHotspots.length === 0 ? (
                <p className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Link chapters when logging mistakes to spot weak chapters automatically.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                  {stats.chapterHotspots.map((ch) => (
                    <div key={ch.chapterId} className="flex items-center justify-between gap-3 py-3 text-xs">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <SubjectIconTile subject={ch.subject} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                            {ch.chapterName}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {ch.subject?.shortName ?? 'Subject'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 font-mono text-[11px] tabular-nums">
                        <span className="text-rose-500">{ch.open} open</span>
                        <span className="text-zinc-500 dark:text-zinc-400">{ch.total} total</span>
                        {ch.repeats > 0 && (
                          <span className="text-[#C13D7C]">{ch.repeats} repeated</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="surface-card p-6 lg:col-span-5">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#159653]" strokeWidth={1.75} />
                <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                  Improvement Analytics
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Real mastery and review progress across your error log
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="surface-subtle p-3.5">
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Total Reviews Done</p>
                  <p className="mt-1 font-mono text-lg font-bold text-zinc-900 tabular-nums dark:text-zinc-50">
                    {mistakes.reduce((s, m) => s + (m.reviewCount ?? 0), 0)}
                  </p>
                </div>
                <div className="surface-subtle p-3.5">
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Resolved Rate</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#159653] tabular-nums">
                    {stats.resolutionRate}%
                  </p>
                </div>
                <div className="surface-subtle p-3.5">
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">High / Critical Open</p>
                  <p className="mt-1 font-mono text-lg font-bold text-rose-500 tabular-nums">
                    {
                      mistakes.filter(
                        (m) =>
                          m.status !== 'resolved' &&
                          (m.severity === 'high' || m.severity === 'critical')
                      ).length
                    }
                  </p>
                </div>
                <div className="surface-subtle p-3.5">
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Takeaways Documented</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#315EEA] tabular-nums">
                    {
                      mistakes.filter(
                        (m) => Boolean(m.keyTakeaway?.trim() || m.correctApproach?.trim())
                      ).length
                    }
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : (
        <>
          {/* Filter & Search Toolbar */}
          <section className="surface-card space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-xl bg-zinc-200/70 p-1 dark:bg-white/[0.06]">
                {(['all', 'open', 'reviewed', 'resolved'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setFilterStatus(s)}
                    className={`btn-press rounded-lg px-3 py-1.5 text-xs font-semibold capitalize whitespace-nowrap ${
                      filterStatus === s
                        ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search topic, question, mistake, or takeaway..."
                  className="input-control w-full py-1.5 pl-8 pr-3 text-xs"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'priority' | 'repeats' | 'recent' | 'review')
                }
                className="input-control px-3 py-1.5 text-xs"
                aria-label="Sort mistakes"
              >
                <option value="priority">Sort: Priority &amp; Status</option>
                <option value="repeats">Sort: Most Repeated</option>
                <option value="review">Sort: Review Due Date</option>
                <option value="recent">Sort: Recently Updated</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
              <select
                value={filterSubject}
                onChange={(e) => {
                  setFilterSubject(e.target.value);
                  setFilterChapter('all');
                }}
                className="input-control px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortName}
                  </option>
                ))}
              </select>

              {filterSubject !== 'all' && filterChapters.length > 0 && (
                <select
                  value={filterChapter}
                  onChange={(e) => setFilterChapter(e.target.value)}
                  className="input-control max-w-[220px] px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All Chapters</option>
                  {filterChapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value as 'all' | MistakeCategory)}
                className="input-control px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Categories</option>
                {PRIMARY_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>

              <select
                value={filterSeverity}
                onChange={(e) => setFilterSeverity(e.target.value as 'all' | MistakeSeverity)}
                className="input-control px-2.5 py-1.5 text-xs"
              >
                <option value="all">Any Severity</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              <button
                type="button"
                onClick={() => setRepeatedOnly((v) => !v)}
                className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                  repeatedOnly
                    ? 'border-rose-400/50 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                    : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400'
                }`}
              >
                <Repeat className="h-3 w-3" strokeWidth={1.75} />
                Repeated Only
              </button>

              <button
                type="button"
                onClick={() => setDueOnly((v) => !v)}
                className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                  dueOnly
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400'
                }`}
              >
                <CalendarClock className="h-3 w-3" strokeWidth={1.75} />
                Due Review
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="btn-press ml-auto inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  Clear Filters
                </button>
              )}
            </div>
          </section>

          {/* Mistakes List */}
          {filtered.length === 0 ? (
            <section className="surface-card flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-zinc-200/80 bg-zinc-100/80 text-zinc-400 dark:border-white/10 dark:bg-white/[0.04]">
                <AlertTriangle className="h-6 w-6" strokeWidth={1.75} />
              </div>
              <h3 className="mt-4 font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                {mistakes.length === 0
                  ? 'Your Mistake Log is Clear'
                  : 'No mistakes match these filters'}
              </h3>
              <p className="mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
                {mistakes.length === 0
                  ? 'Record tricky questions, sign errors, or formula gaps from practice papers so you fix them before exam day.'
                  : 'Try clearing a filter or adjusting your search query.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {mistakes.length === 0 ? (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    Log First Mistake
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </section>
          ) : (
            <div className="space-y-4">
              {filtered.map((item) => {
                const subj = subjects.find((s) => s.id === item.subjectId);
                const ch = item.chapterId ? chapters.find((c) => c.id === item.chapterId) : null;
                const catMeta = CATEGORY_META[item.category] ?? CATEGORY_META.concept;
                const CatIcon = catMeta.icon;
                const sev = item.severity ?? 'medium';
                const sevMeta = SEVERITY_META[sev];
                const pri = item.priority ?? 'medium';
                const statusMeta = STATUS_META[item.status];
                const isDue =
                  item.status !== 'resolved' &&
                  Boolean(item.nextReviewDate && item.nextReviewDate <= todayKey);
                const history = item.reviewHistory ?? [];
                const showHistory = expandedHistoryId === item.id;
                const isReviewing = reviewingId === item.id;
                const subjColor = getSubjectColor(subj, item.subjectId);

                return (
                  <article key={item.id} className="surface-card overflow-hidden">
                    <div
                      className="h-0.5 w-full"
                      style={{ backgroundColor: subjColor, opacity: item.status === 'resolved' ? 0.35 : 0.9 }}
                    />
                    <div className="space-y-4 p-5">
                      {/* Card Header */}
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <SubjectIconTile subject={subj} size="md" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                                {item.topic}
                              </h3>
                              {(item.repeatCount ?? 1) > 1 && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-500 tabular-nums">
                                  <Repeat className="h-3 w-3" strokeWidth={2} />
                                  Repeated {item.repeatCount}×
                                </span>
                              )}
                              {isDue && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-500">
                                  <CalendarClock className="h-3 w-3" strokeWidth={2} />
                                  Review Due
                                </span>
                              )}
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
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
                              <span className="inline-flex items-center gap-1" style={{ color: catMeta.color }}>
                                <CatIcon className="h-3 w-3" strokeWidth={1.75} />
                                {catMeta.label}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span style={{ color: sevMeta.color }}>{sevMeta.label} severity</span>
                              <span aria-hidden="true">·</span>
                              <span>{PRIORITY_META[pri].label}</span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                              <StatusLabel label={statusMeta.label} tone={statusMeta.tone} />
                              <span>Logged {formatDateLabel(getLocalDateKey(item.createdAt))}</span>
                              <span aria-hidden="true">·</span>
                              <span>{item.reviewCount} reviews</span>
                              {item.nextReviewDate && item.status !== 'resolved' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className={isDue ? 'font-semibold text-amber-500' : ''}>
                                    Next review: {formatDateLabel(item.nextReviewDate)} ({item.nextReviewDate})
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleIncrementRepeat(item)}
                            className="btn-press inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/20 whitespace-nowrap"
                            title="Log repeated occurrence"
                          >
                            <Repeat className="h-3 w-3" strokeWidth={2} />
                            +1 Repeat
                          </button>

                          <button
                            type="button"
                            onClick={() => (isReviewing ? setReviewingId(null) : openReviewBox(item))}
                            className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06] whitespace-nowrap"
                          >
                            <CalendarClock className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Review
                          </button>

                          {item.status !== 'resolved' ? (
                            <button
                              type="button"
                              onClick={() => void handleQuickStatus(item, 'resolved')}
                              className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#159653] px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap"
                            >
                              <Check className="h-3.5 w-3.5" strokeWidth={2} />
                              Resolve
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleQuickStatus(item, 'open')}
                              className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06] whitespace-nowrap"
                            >
                              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                              Reopen
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="btn-press rounded-lg border border-zinc-200 p-1.5 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
                            aria-label={`Edit ${item.topic}`}
                            title="Edit mistake"
                          >
                            <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>

                          {confirmDeleteId === item.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(item)}
                                className="btn-press rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="btn-press px-2 py-1.5 text-xs text-zinc-500"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                              aria-label={`Delete ${item.topic}`}
                              title="Delete mistake"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.questionPrompt && (
                        <div className="surface-subtle px-3.5 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                          <span className="font-semibold text-zinc-500 dark:text-zinc-400">Question context: </span>
                          {item.questionPrompt}
                        </div>
                      )}

                      {/* Structured Mistake & Solution Grid */}
                      <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                        <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.06] px-4 py-3 text-zinc-800 dark:text-zinc-200">
                          <p className="flex items-center gap-1.5 font-semibold text-rose-500">
                            <AlertOctagon className="h-3.5 w-3.5" strokeWidth={1.75} />
                            What Went Wrong
                          </p>
                          <p className="mt-1 whitespace-pre-wrap leading-relaxed">{item.whatWentWrong}</p>
                        </div>

                        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-4 py-3 text-zinc-800 dark:text-zinc-200">
                          <p className="flex items-center gap-1.5 font-semibold text-[#159653]">
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Correct Solution
                          </p>
                          <p className="mt-1 whitespace-pre-wrap leading-relaxed">
                            {item.correctApproach || 'No solution recorded yet — click Edit to add.'}
                          </p>
                        </div>
                      </div>

                      {(item.correctionNotes || item.keyTakeaway) && (
                        <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                          {item.correctionNotes && (
                            <div className="surface-subtle px-4 py-2.5">
                              <p className="font-semibold text-zinc-600 dark:text-zinc-300">
                                Personal Correction Notes
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
                                {item.correctionNotes}
                              </p>
                            </div>
                          )}
                          {item.keyTakeaway && (
                            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-4 py-2.5">
                              <p className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
                                <Lightbulb className="h-3.5 w-3.5" strokeWidth={1.75} />
                                Key Takeaway
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-zinc-800 dark:text-zinc-200">
                                {item.keyTakeaway}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Review & Schedule Drawer */}
                      {isReviewing && (
                        <div className="surface-subtle space-y-3 p-4">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              Record Review &amp; Next Check-In
                            </p>
                            <button
                              type="button"
                              onClick={() => setReviewingId(null)}
                              className="text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                            >
                              Close
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                            <input
                              type="text"
                              value={reviewNote}
                              onChange={(e) => setReviewNote(e.target.value)}
                              placeholder="Optional review note (e.g. Solved cleanly in 2 mins)"
                              className="input-control px-3 py-2 text-xs sm:col-span-8"
                            />
                            <input
                              type="date"
                              value={reviewNextDate}
                              onChange={(e) => setReviewNextDate(e.target.value)}
                              className="input-control px-3 py-2 text-xs sm:col-span-4"
                              aria-label="Next review date"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="text-zinc-500 dark:text-zinc-400">Schedule:</span>
                              {[1, 3, 7, 14].map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => setReviewNextDate(shiftDateKey(todayKey, d))}
                                  className="btn-press rounded-md border border-zinc-200 px-2 py-0.5 text-zinc-600 hover:bg-white dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                                >
                                  +{d}d
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleSubmitReview(item, 'reviewed')}
                                className="btn-press rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300"
                              >
                                Save as Reviewed
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSubmitReview(item, 'resolved')}
                                className="btn-press rounded-lg bg-[#159653] px-3 py-1.5 text-xs font-semibold text-white"
                              >
                                Mark Resolved
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Expandable Mistake History */}
                      {(history.length > 0 || item.lastReviewedAt) && (
                        <div className="border-t border-zinc-200/60 pt-2.5 dark:border-white/[0.06]">
                          <button
                            type="button"
                            onClick={() => setExpandedHistoryId(showHistory ? null : item.id)}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                          >
                            <History className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Mistake History ({history.length || item.reviewCount})
                            {showHistory ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>

                          {showHistory && (
                            <div className="mt-2.5 space-y-1.5 pl-1">
                              {history.length === 0 ? (
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  Last reviewed {item.lastReviewedAt ? formatDateLabel(getLocalDateKey(item.lastReviewedAt)) : '—'}
                                </p>
                              ) : (
                                [...history].reverse().map((entry, idx) => (
                                  <div
                                    key={`${entry.reviewedAt}_${idx}`}
                                    className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400"
                                  >
                                    <span className="font-mono text-zinc-500 tabular-nums">
                                      {new Date(entry.reviewedAt).toLocaleString([], {
                                        month: 'short',
                                        day: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-semibold capitalize">{entry.status}</span>
                                    {entry.note && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-zinc-700 dark:text-zinc-300">{entry.note}</span>
                                      </>
                                    )}
                                  </div>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Add / Edit Mistake Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit mistake' : 'Log new mistake'}
        >
          <form
            onSubmit={handleSaveMistake}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card max-h-[90vh] w-full max-w-2xl overflow-y-auto p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/15 text-rose-500">
                  <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                    {editingId ? 'Edit Mistake Entry' : 'Log New Mistake'}
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Break down what happened and record the exact correction for future revision.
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

            {similarExistingMistake && (
              <div className="mt-4 flex flex-col gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" strokeWidth={1.75} />
                  <div>
                    <p className="font-semibold text-amber-700 dark:text-amber-300">
                      Similar mistake already logged ({similarExistingMistake.repeatCount ?? 1}×)
                    </p>
                    <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                      &ldquo;{similarExistingMistake.topic}&rdquo; — avoid duplicates by incrementing its repeat counter.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleIncrementRepeat(similarExistingMistake, true)}
                  className="btn-press shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-600"
                >
                  +1 Repeat Existing
                </button>
              </div>
            )}

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Topic / Error Summary *
                </label>
                <input
                  autoFocus
                  type="text"
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Sign convention error in concave mirror numerical"
                  className="input-control mt-1 w-full px-3.5 py-2 text-sm"
                />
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
                    <option value="">Any / Cross-chapter</option>
                    {formChapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MistakeCategory)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    {PRIMARY_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Severity</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as MistakeSeverity)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as MistakePriority)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="high">P1 High</option>
                    <option value="medium">P2 Medium</option>
                    <option value="low">P3 Low</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Question Prompt / Source Reference
                </label>
                <input
                  type="text"
                  value={questionPrompt}
                  onChange={(e) => setQuestionPrompt(e.target.value)}
                  placeholder="Optional question text or sample paper reference"
                  className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    What Went Wrong *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={whatWentWrong}
                    onChange={(e) => setWhatWentWrong(e.target.value)}
                    placeholder="Describe the exact error you made..."
                    className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Correct Solution / Method
                  </label>
                  <textarea
                    rows={3}
                    value={correctApproach}
                    onChange={(e) => setCorrectApproach(e.target.value)}
                    placeholder="Exact steps, formula, or right answer..."
                    className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Personal Correction Notes
                  </label>
                  <textarea
                    rows={2}
                    value={correctionNotes}
                    onChange={(e) => setCorrectionNotes(e.target.value)}
                    placeholder="Steps to double-check in the exam..."
                    className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Key Takeaway (1-Line Rule)
                  </label>
                  <textarea
                    rows={2}
                    value={keyTakeaway}
                    onChange={(e) => setKeyTakeaway(e.target.value)}
                    placeholder="e.g. Always take u negative in mirror formula"
                    className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Schedule Next Review Date
                </label>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={nextReviewDate}
                    onChange={(e) => setNextReviewDate(e.target.value)}
                    className="input-control px-3 py-1.5 text-xs"
                  />
                  {[1, 3, 7, 14].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setNextReviewDate(shiftDateKey(todayKey, d))}
                      className="btn-press rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
                    >
                      In {d}d
                    </button>
                  ))}
                  {nextReviewDate && (
                    <button
                      type="button"
                      onClick={() => setNextReviewDate('')}
                      className="text-xs text-zinc-400 hover:text-zinc-600"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press accent-bg rounded-xl px-5 py-2 text-xs font-semibold text-white"
              >
                {editingId ? 'Save Changes' : 'Log Mistake'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
