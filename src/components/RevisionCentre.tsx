import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { completeRevisionItem, db, scheduleRevision } from '../db/database';
import { formatDateLabel, getLocalDateKey, shiftDateKey } from '../lib/dateUtils';
import { buildRevisionSuggestions } from '../lib/planningEngine';
import {
  getSubjectColor,
  hexToRgba,
  StatusLabel,
  SubjectIconTile,
} from '../lib/subjectTheme';
import type { AppSettings, Chapter, RevisionItem, Subject } from '../types/study';
import { DataTable, type DataTableColumn } from './DataTable';

interface RevisionCentreProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  revisions: RevisionItem[];
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

export const RevisionCentre: React.FC<RevisionCentreProps> = ({
  settings,
  subjects,
  chapters,
  revisions,
  onUpdateSettings,
}) => {
  const todayKey = getLocalDateKey();

  const [subjectId, setSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [intervalDays, setIntervalDays] = useState(() => settings.defaultRevisionIntervalDays || 7);
  const [scheduledDate, setScheduledDate] = useState(() =>
    shiftDateKey(todayKey, settings.defaultRevisionIntervalDays || 7)
  );
  const [notes, setNotes] = useState('');
  const [autoScheduleNext, setAutoScheduleNext] = useState(true);
  const [tab, setTab] = useState<'upcoming' | 'overdue' | 'suggestions' | 'history'>('upcoming');
  const [customIntervalInput, setCustomIntervalInput] = useState(() =>
    (settings.revisionIntervals ?? [1, 3, 7, 14, 30]).join(', ')
  );
  const [intervalFeedback, setIntervalFeedback] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  const cardSurface = 'surface-card overflow-hidden';

  const activeIntervals = useMemo(() => {
    const raw = settings.revisionIntervals?.filter((n) => n >= 1) ?? [];
    return raw.length > 0 ? [...raw].sort((a, b) => a - b) : [1, 3, 7, 14, 30];
  }, [settings.revisionIntervals]);

  const subjectChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === (subjectId || subjects[0]?.id))
        .sort((a, b) => a.order - b.order),
    [chapters, subjectId, subjects]
  );

  const grouped = useMemo(() => {
    const overdue = revisions
      .filter((r) => r.status === 'pending' && r.scheduledDate < todayKey)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    const upcoming = revisions
      .filter((r) => r.status === 'pending' && r.scheduledDate >= todayKey)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    const completed = revisions
      .filter((r) => r.status === 'completed')
      .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    return { overdue, upcoming, completed };
  }, [revisions, todayKey]);

  const suggestions = useMemo(
    () =>
      buildRevisionSuggestions({
        todayKey,
        chapters,
        subjects,
        revisions,
        intervals: activeIntervals,
      }),
    [todayKey, chapters, subjects, revisions, activeIntervals]
  );

  const handleIntervalPick = (days: number) => {
    setIntervalDays(days);
    setScheduledDate(shiftDateKey(todayKey, days));
  };

  const handleSaveCustomIntervals = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Array.from(
      new Set(
        customIntervalInput
          .split(',')
          .map((s) => Math.round(Number(s.trim())))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= 365)
      )
    ).sort((a, b) => a - b);
    if (parsed.length === 0) {
      setIntervalFeedback('Enter at least one valid day number (1–365), separated by commas.');
      return;
    }
    await onUpdateSettings({ revisionIntervals: parsed });
    setCustomIntervalInput(parsed.join(', '));
    setIntervalFeedback(`Saved spaced intervals: ${parsed.map((d) => `${d}d`).join(', ')}.`);
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenChapterId = chapterId || subjectChapters[0]?.id;
    if (!subjectId || !chosenChapterId) return;
    await scheduleRevision({
      subjectId,
      chapterId: chosenChapterId,
      scheduledDate,
      intervalDays,
      notes,
    });
    setNotes('');
  };

  const handleReschedule = async (item: RevisionItem, nextDate: string) => {
    if (!nextDate) return;
    await db.revisions.update(item.id, { scheduledDate: nextDate });
  };

  const handleSaveNote = async (id: string) => {
    await db.revisions.update(id, { notes: editingNoteText.trim() });
    setEditingNoteId(null);
    setEditingNoteText('');
  };

  const chapterRevisionMeta = useMemo(() => {
    const map = new Map<
      string,
      { count: number; lastRevised: string | null; nextScheduled: string | null }
    >();
    const byChapter = new Map<string, RevisionItem[]>();
    for (const r of revisions) {
      const list = byChapter.get(r.chapterId) ?? [];
      list.push(r);
      byChapter.set(r.chapterId, list);
    }
    for (const ch of chapters) {
      const items = byChapter.get(ch.id) ?? [];
      const completedDates = new Set<string>(ch.revisionDates ?? []);
      for (const it of items) {
        if (it.status === 'completed') {
          completedDates.add(it.completedAt ? getLocalDateKey(it.completedAt) : it.scheduledDate);
        }
      }
      const sortedCompleted = Array.from(completedDates).sort();
      const pendingDates = items
        .filter((it) => it.status === 'pending')
        .map((it) => it.scheduledDate)
        .sort();
      map.set(ch.id, {
        count: sortedCompleted.length,
        lastRevised: sortedCompleted.length > 0 ? sortedCompleted[sortedCompleted.length - 1] : null,
        nextScheduled: pendingDates[0] ?? null,
      });
    }
    return map;
  }, [chapters, revisions]);

  const subjectRevisionSummary = useMemo(() => {
    return subjects.map((subj) => {
      const color = getSubjectColor(subj);
      const subjChs = chapters.filter((c) => c.subjectId === subj.id);
      const revisedChCount = subjChs.filter((c) => c.revisionDates.length > 0).length;
      const subjRevs = revisions.filter((r) => r.subjectId === subj.id);
      const completed = subjRevs.filter((r) => r.status === 'completed').length;
      const overdue = subjRevs.filter((r) => r.status === 'pending' && r.scheduledDate < todayKey).length;
      const upcoming = subjRevs.filter((r) => r.status === 'pending' && r.scheduledDate >= todayKey).length;
      const revisedPct = subjChs.length > 0 ? Math.round((revisedChCount / subjChs.length) * 100) : 0;
      return {
        subject: subj,
        color,
        revisedPct,
        revisedChCount,
        totalChs: subjChs.length,
        completed,
        overdue,
        upcoming,
      };
    });
  }, [subjects, chapters, revisions, todayKey]);

  const revisionColumns = useMemo<DataTableColumn<RevisionItem>[]>(
    () => [
      {
        key: 'subject',
        label: 'Subject',
        sortable: true,
        sortValue: (item) => subjects.find((s) => s.id === item.subjectId)?.shortName ?? 'Subject',
        render: (item) => {
          const subj = subjects.find((s) => s.id === item.subjectId);
          const color = getSubjectColor(subj, item.subjectId);
          return (
            <div className="flex items-center gap-2.5">
              <SubjectIconTile subject={subj} size="sm" />
              <span className="text-xs font-semibold whitespace-nowrap" style={{ color }}>
                {subj?.shortName ?? 'Subject'}
              </span>
            </div>
          );
        },
      },
      {
        key: 'chapter',
        label: 'Chapter & Note',
        sortable: true,
        sortValue: (item) => chapters.find((c) => c.id === item.chapterId)?.name ?? 'Chapter',
        render: (item) => {
          const ch = chapters.find((c) => c.id === item.chapterId);
          const meta = chapterRevisionMeta.get(item.chapterId);
          const isEditing = editingNoteId === item.id;
          return (
            <div className="min-w-[180px] max-w-[290px]">
              <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {ch?.name ?? 'Chapter'}
              </p>
              {meta && (
                <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                  {meta.count} rev{meta.count === 1 ? '' : 's'}
                  {meta.lastRevised ? ` · Last ${formatDateLabel(meta.lastRevised)}` : ''}
                  {meta.nextScheduled && item.status === 'completed'
                    ? ` · Next ${formatDateLabel(meta.nextScheduled)}`
                    : ''}
                </p>
              )}
              {isEditing ? (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    value={editingNoteText}
                    onChange={(e) => setEditingNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSaveNote(item.id);
                      if (e.key === 'Escape') {
                        setEditingNoteId(null);
                        setEditingNoteText('');
                      }
                    }}
                    placeholder="Revision note..."
                    className="input-control w-full rounded-lg border-blue-400 px-2 py-1 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveNote(item.id)}
                    className="btn-press rounded-lg bg-[#315EEA] p-1 text-white"
                    aria-label="Save revision note"
                  >
                    <Check className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteId(null);
                      setEditingNoteText('');
                    }}
                    className="btn-press rounded-lg border border-zinc-200 p-1 text-zinc-500 dark:border-white/10"
                    aria-label="Cancel note edit"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>
              ) : (
                <div className="mt-0.5 flex items-center gap-1.5">
                  <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {item.notes || 'No revision note yet'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteId(item.id);
                      setEditingNoteText(item.notes ?? '');
                    }}
                    className="shrink-0 rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                    aria-label="Edit revision note"
                  >
                    <Pencil className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>
              )}
            </div>
          );
        },
      },
      {
        key: 'date',
        label: 'Due / Completed Date',
        sortable: true,
        sortValue: (item) => item.scheduledDate,
        render: (item) => (
          <div className="whitespace-nowrap text-xs">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
              {item.status === 'completed'
                ? item.completedAt
                  ? formatDateLabel(getLocalDateKey(item.completedAt))
                  : 'Completed'
                : formatDateLabel(item.scheduledDate)}
            </p>
            <p className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
              {item.scheduledDate}
            </p>
          </div>
        ),
      },
      {
        key: 'interval',
        label: 'Interval',
        align: 'center',
        sortable: true,
        sortValue: (item) => item.intervalDays,
        render: (item) => <StatusLabel label={`${item.intervalDays}d cycle`} tone="purple" />,
      },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        sortValue: (item) =>
          item.status === 'completed'
            ? 'Completed'
            : item.scheduledDate < todayKey
              ? 'Overdue'
              : 'Scheduled',
        render: (item) => {
          if (item.status === 'completed') return <StatusLabel label="Completed" tone="green" />;
          if (item.scheduledDate < todayKey) return <StatusLabel label="Overdue" tone="rose" />;
          if (item.scheduledDate === todayKey) return <StatusLabel label="Due Today" tone="amber" />;
          return <StatusLabel label="Upcoming" tone="blue" />;
        },
      },
      {
        key: 'actions',
        label: 'Actions',
        align: 'right',
        render: (item) => {
          const isConfirming = confirmDeleteId === item.id;
          return (
            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
              {item.status === 'pending' && !isConfirming && (
                <>
                  <input
                    type="date"
                    value={item.scheduledDate}
                    onChange={(e) => void handleReschedule(item, e.target.value)}
                    className="input-control rounded-lg px-2 py-1 text-[11px]"
                    aria-label="Reschedule date"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void completeRevisionItem(
                        item,
                        autoScheduleNext ? item.intervalDays : undefined
                      )
                    }
                    className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#159653] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:opacity-90 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Done
                  </button>
                </>
              )}
              {isConfirming ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      void db.revisions.delete(item.id);
                      setConfirmDeleteId(null);
                    }}
                    className="btn-press rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="btn-press rounded-lg border border-zinc-200 px-2 py-1 text-[11px] text-zinc-600 dark:border-white/10 dark:text-zinc-300"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(item.id)}
                  className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/30"
                  aria-label="Delete revision"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>
          );
        },
      },
    ],
    [subjects, chapters, todayKey, confirmDeleteId, autoScheduleNext, chapterRevisionMeta, editingNoteId, editingNoteText]
  );

  const activeList =
    tab === 'overdue' ? grouped.overdue : tab === 'history' ? grouped.completed : grouped.upcoming;

  const kpiCards = [
    { label: 'Overdue', value: grouped.overdue.length, color: '#DC2626', icon: AlertTriangle },
    { label: 'Upcoming', value: grouped.upcoming.length, color: '#315EEA', icon: CalendarClock },
    { label: 'Smart Suggestions', value: suggestions.length, color: '#8051C9', icon: Sparkles },
    { label: 'Completed', value: grouped.completed.length, color: '#159653', icon: CheckCircle2 },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className={cardSurface}>
        <div
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, #DC2626 0%, #315EEA 33%, #8051C9 66%, #159653 100%)',
          }}
        />
        <div className="p-6">
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
            Smart Revision Centre
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Spaced-revision engine with colour-coded subject tracking, overdue alerts, custom intervals, and editable revision notes. Revision status is tracked strictly separately from syllabus chapter completion.
          </p>
        </div>
      </section>

      {/* 4 Colourful KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className={cardSurface}>
              <div className="h-1 w-full" style={{ backgroundColor: card.color }} />
              <div className="flex items-center justify-between p-5">
                <div>
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {card.label}
                  </p>
                  <p
                    className="mt-1.5 font-mono text-3xl font-bold tabular-nums"
                    style={{ color: card.color }}
                  >
                    {card.value}
                  </p>
                </div>
                <span
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl"
                  style={{ backgroundColor: hexToRgba(card.color, 0.14), color: card.color }}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.75} />
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Overdue Alert Banner */}
      {grouped.overdue.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-rose-300/60 bg-rose-50/95 px-4 py-3 text-xs text-rose-900 sm:flex-row sm:items-center sm:justify-between dark:border-rose-500/35 dark:bg-rose-950/45 dark:text-rose-200">
          <span>
            You have <strong className="font-mono">{grouped.overdue.length}</strong> overdue{' '}
            {grouped.overdue.length === 1 ? 'revision' : 'revisions'}. Reviewing overdue chapters keeps retention strong.
          </span>
          <button
            type="button"
            onClick={() => setTab('overdue')}
            className="font-semibold underline underline-offset-2 shrink-0"
          >
            View Overdue
          </button>
        </div>
      )}

      {/* Schedule New Revision Form */}
      <form onSubmit={handleSchedule} className={`${cardSurface} p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
            Schedule Revision
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {activeIntervals.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleIntervalPick(d)}
                className={`btn-press rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  intervalDays === d
                    ? 'border-[#315EEA] bg-[#315EEA]/15 text-[#315EEA]'
                    : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400'
                }`}
              >
                +{d}d
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-12">
          <select
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setChapterId('');
            }}
            className="input-control px-3 py-2 text-sm md:col-span-3"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            value={chapterId || subjectChapters[0]?.id || ''}
            onChange={(e) => setChapterId(e.target.value)}
            className="input-control px-3 py-2 text-sm md:col-span-4"
          >
            {subjectChapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.order}. {c.name}
              </option>
            ))}
          </select>

          <input
            type="date"
            required
            value={scheduledDate}
            onChange={(e) => setScheduledDate(e.target.value)}
            className="input-control px-3 py-2 text-sm md:col-span-2"
          />

          <input
            type="number"
            min={1}
            max={365}
            value={intervalDays}
            onChange={(e) => setIntervalDays(Math.max(1, Number(e.target.value) || 1))}
            title="Custom interval (days)"
            className="input-control px-3 py-2 font-mono text-sm tabular-nums md:col-span-1"
          />

          <button
            type="submit"
            disabled={subjectChapters.length === 0}
            className="btn-press inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#315EEA] px-4 py-2 text-sm font-semibold text-white hover:bg-[#254bd1] disabled:opacity-50 md:col-span-2 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Schedule
          </button>
        </div>

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional focus note (e.g. Derive mirror formula & solve 10 PYQs)"
          className="input-control mt-3 w-full px-3.5 py-2 text-xs placeholder:text-zinc-400"
        />
      </form>

      {/* Revisions Table & Smart Suggestions */}
      <section className={cardSurface}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/70 px-6 py-3.5 dark:border-white/[0.07]">
          <div className="inline-flex flex-wrap rounded-xl bg-zinc-200/75 p-1 dark:bg-white/[0.06]">
            {(
              [
                ['upcoming', `Upcoming (${grouped.upcoming.length})`],
                ['overdue', `Overdue (${grouped.overdue.length})`],
                ['suggestions', `Smart Suggestions (${suggestions.length})`],
                ['history', `Completed (${grouped.completed.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`btn-press rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === key
                    ? 'bg-[#315EEA] text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-zinc-600 dark:text-zinc-400">
            <input
              type="checkbox"
              checked={autoScheduleNext}
              onChange={(e) => setAutoScheduleNext(e.target.checked)}
            />
            Auto-schedule next interval
          </label>
        </div>

        <div className="p-6">
          {tab === 'suggestions' ? (
            suggestions.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                <Sparkles className="mb-2 h-8 w-8 text-zinc-300 dark:text-zinc-600" strokeWidth={1.75} />
                Mark progress on chapters in Subjects &amp; Chapters to unlock spaced-revision suggestions.
              </div>
            ) : (
              <ul className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
                {suggestions.map((sug) => {
                  const color = getSubjectColor(sug.subject, sug.chapter.subjectId);
                  return (
                    <li
                      key={sug.chapter.id}
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <SubjectIconTile subject={sug.subject} size="md" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {sug.chapter.name}
                          </p>
                          <p className="mt-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                            <span className="font-semibold" style={{ color }}>
                              {sug.subject?.shortName ?? 'Subject'}
                            </span>
                            {' · '}Recommended <span className="font-mono">{sug.suggestedDate}</span>{' '}
                            (+{sug.suggestedInterval}d) · {sug.reason}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void scheduleRevision({
                            subjectId: sug.chapter.subjectId,
                            chapterId: sug.chapter.id,
                            scheduledDate: sug.suggestedDate,
                            intervalDays: sug.suggestedInterval,
                            notes: sug.reason,
                          })
                        }
                        className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#8051C9] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Schedule Revision
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <DataTable
              rows={activeList}
              columns={revisionColumns}
              rowKey={(item) => item.id}
              searchPlaceholder="Search chapter, subject, or notes..."
              searchFn={(item, q) => {
                const subj = subjects.find((s) => s.id === item.subjectId)?.name ?? '';
                const ch = chapters.find((c) => c.id === item.chapterId)?.name ?? '';
                return `${subj} ${ch} ${item.notes ?? ''} ${item.scheduledDate}`.toLowerCase().includes(q);
              }}
              initialSortKey="date"
              initialSortDir={tab === 'history' ? 'desc' : 'asc'}
              defaultPageSize={8}
              emptyTitle={
                tab === 'overdue'
                  ? 'No overdue revisions'
                  : tab === 'history'
                    ? 'No completed revisions logged yet'
                    : 'No upcoming revisions scheduled yet'
              }
              emptyDescription="Schedule a spaced revision above or review Smart Suggestions."
            />
          )}
        </div>
      </section>

      {/* Subject-Wise Revision Analytics */}
      <section className={`${cardSurface} p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              Subject-Wise Revision Coverage
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Revision coverage across chapters (tracked independently from chapter syllabus completion)
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {subjectRevisionSummary.map((row) => (
            <div
              key={row.subject.id}
              className="rounded-xl border border-zinc-200/75 p-4 dark:border-white/[0.07]"
              style={{ backgroundColor: hexToRgba(row.color, 0.05) }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <SubjectIconTile subject={row.subject} size="sm" />
                  <span className="truncate text-xs font-bold" style={{ color: row.color }}>
                    {row.subject.shortName}
                  </span>
                </div>
                <span className="font-mono text-xs font-bold tabular-nums" style={{ color: row.color }}>
                  {row.revisedPct}%
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${row.revisedPct}%`, backgroundColor: row.color }}
                />
              </div>
              <p className="mt-2 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                {row.revisedChCount}/{row.totalChs} chapters revised · {row.completed} done · {row.upcoming} upcoming
                {row.overdue > 0 ? ` · ${row.overdue} overdue` : ''}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Custom Spaced Revision Intervals */}
      <form onSubmit={handleSaveCustomIntervals} className={`${cardSurface} p-6`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex-1">
            <label
              htmlFor="custom-intervals"
              className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50"
            >
              Custom Spaced Revision Intervals (days)
            </label>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Used for quick-schedule buttons and Smart Suggestions (comma-separated, e.g. 1, 3, 7, 14, 30).
            </p>
            <input
              id="custom-intervals"
              type="text"
              value={customIntervalInput}
              onChange={(e) => setCustomIntervalInput(e.target.value)}
              className="input-control mt-2.5 w-full max-w-md px-3.5 py-2 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            className="btn-press rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200"
          >
            Save Intervals
          </button>
        </div>
        {intervalFeedback && (
          <p className="mt-2 text-xs font-medium text-[#159653]">{intervalFeedback}</p>
        )}
      </form>
    </div>
  );
};
