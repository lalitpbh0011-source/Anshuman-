import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  History,
  Pencil,
  Plus,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { addManualSession, db } from '../db/database';
import {
  escapeCsvCell,
  formatDateLabel,
  formatDuration,
  formatTime,
  getLocalDateKey,
  shiftDateKey,
} from '../lib/dateUtils';
import { countUniqueSessions, dedupeSessions } from '../lib/studyMetrics';
import {
  getSubjectColor,
  hexToRgba,
  StatusLabel,
  SubjectIconTile,
} from '../lib/subjectTheme';
import type {
  AppSettings,
  Chapter,
  CompletionStatus,
  StudySession,
  Subject,
} from '../types/study';
import { DataTable, type DataTableColumn } from './DataTable';

interface StudyHistoryProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  onOpenBackup: () => void;
}

export const StudyHistory: React.FC<StudyHistoryProps> = ({
  settings,
  subjects,
  chapters,
  sessions,
  onOpenBackup,
}) => {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [chapterFilter, setChapterFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CompletionStatus>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Manual Entry Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [addDate, setAddDate] = useState(() => getLocalDateKey());
  const [addSubjectId, setAddSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [addChapterId, setAddChapterId] = useState('');
  const [addMinutes, setAddMinutes] = useState('30');
  const [addTime, setAddTime] = useState('16:00');
  const [addNotes, setAddNotes] = useState('');

  // Edit Modal
  const [editingSession, setEditingSession] = useState<StudySession | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editSubjectId, setEditSubjectId] = useState('');
  const [editChapterId, setEditChapterId] = useState('');
  const [editMinutes, setEditMinutes] = useState('');
  const [editStatus, setEditStatus] = useState<CompletionStatus>('completed');
  const [editNotes, setEditNotes] = useState('');

  const cardSurface = 'surface-card overflow-hidden';

  const filterChapters = useMemo(() => {
    const list =
      subjectFilter === 'all'
        ? chapters
        : chapters.filter((c) => c.subjectId === subjectFilter);
    return [...list].sort((a, b) => a.order - b.order);
  }, [chapters, subjectFilter]);

  const filteredSessions = useMemo(() => {
    return dedupeSessions(sessions)
      .filter((s) => {
        if (fromDate && s.date < fromDate) return false;
        if (toDate && s.date > toDate) return false;
        if (subjectFilter !== 'all' && s.subjectId !== subjectFilter) return false;
        if (chapterFilter !== 'all' && s.chapterId !== chapterFilter) return false;
        if (statusFilter !== 'all' && s.completionStatus !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => b.startTimestamp - a.startTimestamp);
  }, [sessions, fromDate, toDate, subjectFilter, chapterFilter, statusFilter]);

  const summary = useMemo(() => {
    const totalSeconds = filteredSessions.reduce((acc, s) => acc + s.durationSeconds, 0);
    const completedCount = countUniqueSessions(filteredSessions, { status: 'completed' });
    const uniqueCount = countUniqueSessions(filteredSessions);
    const avgSeconds = uniqueCount > 0 ? Math.round(totalSeconds / uniqueCount) : 0;
    return { totalSeconds, completedCount, uniqueCount, avgSeconds };
  }, [filteredSessions]);

  const applyDatePreset = (days: number | null) => {
    if (days === null) {
      setFromDate('');
      setToDate('');
      return;
    }
    const today = getLocalDateKey();
    setFromDate(shiftDateKey(today, -(days - 1)));
    setToDate(today);
  };

  const handleExportCsv = () => {
    const headers = [
      'Session ID',
      'Date',
      'Start Time',
      'End Time',
      'Duration (Minutes)',
      'Duration (Seconds)',
      'Paused Duration (Minutes)',
      'Subject',
      'Chapter',
      'Type',
      'Status',
      'Notes',
    ];
    const rows = filteredSessions.map((s) => [
      s.id,
      s.date,
      new Date(s.startTimestamp).toISOString(),
      new Date(s.endTimestamp).toISOString(),
      (s.durationSeconds / 60).toFixed(2),
      s.durationSeconds,
      ((s.pausedDurationSeconds ?? 0) / 60).toFixed(2),
      s.subjectName,
      s.chapterName,
      s.sessionType,
      s.completionStatus,
      s.notes,
    ]);
    const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `study-os-2027-history-${getLocalDateKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(addMinutes);
    if (!Number.isFinite(mins) || mins < 1 || !addSubjectId) return;
    await addManualSession({
      date: addDate,
      subjectId: addSubjectId,
      chapterId: addChapterId || null,
      durationMinutes: mins,
      startTimeHHMM: addTime,
      notes: addNotes,
    });
    setShowAddModal(false);
    setAddNotes('');
    setAddChapterId('');
    setAddMinutes('30');
  };

  const openEditModal = (s: StudySession) => {
    setEditingSession(s);
    setEditDate(s.date);
    setEditSubjectId(s.subjectId);
    setEditChapterId(s.chapterId ?? '');
    setEditMinutes(String(Math.max(1, Math.round(s.durationSeconds / 60))));
    setEditStatus(s.completionStatus);
    setEditNotes(s.notes);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSession) return;
    const mins = Number(editMinutes);
    if (!Number.isFinite(mins) || mins < 1) return;
    const subject = subjects.find((x) => x.id === editSubjectId);
    const chapter = editChapterId ? chapters.find((x) => x.id === editChapterId) : undefined;
    const durationSeconds = Math.round(mins * 60);
    await db.sessions.update(editingSession.id, {
      date: editDate,
      subjectId: editSubjectId,
      subjectName: subject?.name ?? editingSession.subjectName,
      chapterId: chapter ? chapter.id : null,
      chapterName: chapter ? chapter.name : '',
      durationSeconds,
      endTimestamp: editingSession.startTimestamp + durationSeconds * 1000,
      completionStatus: editStatus,
      notes: editNotes.trim(),
    });
    setEditingSession(null);
  };

  const columns = useMemo<DataTableColumn<StudySession>[]>(
    () => [
      {
        key: 'date',
        label: 'Date & Time',
        sortable: true,
        sortValue: (s) => s.startTimestamp,
        render: (s) => (
          <div className="whitespace-nowrap">
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {formatDateLabel(s.date)}
            </p>
            <p className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
              {formatTime(s.startTimestamp, settings.clockFormat)}–{formatTime(s.endTimestamp, settings.clockFormat)}
            </p>
          </div>
        ),
      },
      {
        key: 'subject',
        label: 'Subject',
        sortable: true,
        sortValue: (s) => s.subjectName,
        render: (s) => {
          const subj = subjects.find((x) => x.id === s.subjectId);
          const color = getSubjectColor(subj, s.subjectId);
          return (
            <div className="flex items-center gap-2.5">
              <SubjectIconTile subject={subj} fallbackLabel={s.subjectName} size="sm" />
              <span className="font-semibold text-xs whitespace-nowrap" style={{ color }}>
                {subj?.shortName ?? s.subjectName}
              </span>
            </div>
          );
        },
      },
      {
        key: 'chapter',
        label: 'Chapter & Notes',
        sortable: true,
        sortValue: (s) => s.chapterName || 'General',
        render: (s) => (
          <div className="min-w-[160px] max-w-[280px]">
            <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {s.chapterName || 'General / Mixed practice'}
            </p>
            {s.notes && (
              <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                {s.notes}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'type',
        label: 'Session Type',
        sortable: true,
        sortValue: (s) => s.sessionType,
        render: (s) => {
          const label =
            s.sessionType === 'focus'
              ? 'Pomodoro'
              : s.sessionType === 'stopwatch'
                ? 'Stopwatch'
                : 'Manual Log';
          const tone =
            s.sessionType === 'focus'
              ? 'blue'
              : s.sessionType === 'stopwatch'
                ? 'teal'
                : 'purple';
          return <StatusLabel label={label} tone={tone} />;
        },
      },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        sortValue: (s) => s.completionStatus,
        render: (s) => {
          const tone =
            s.completionStatus === 'completed'
              ? 'green'
              : s.completionStatus === 'partial'
                ? 'amber'
                : 'rose';
          const label =
            s.completionStatus === 'completed'
              ? 'Completed'
              : s.completionStatus === 'partial'
                ? 'Saved (Partial)'
                : 'Interrupted';
          return <StatusLabel label={label} tone={tone} />;
        },
      },
      {
        key: 'duration',
        label: 'Duration',
        align: 'right',
        sortable: true,
        sortValue: (s) => s.durationSeconds,
        render: (s) => {
          const subj = subjects.find((x) => x.id === s.subjectId);
          const color = getSubjectColor(subj, s.subjectId);
          const paused = s.pausedDurationSeconds ?? 0;
          return (
            <div className="text-right whitespace-nowrap">
              <span
                className="font-mono text-sm font-bold tabular-nums"
                style={{ color }}
              >
                {formatDuration(s.durationSeconds)}
              </span>
              {paused >= 5 && (
                <p className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {formatDuration(paused)} paused
                </p>
              )}
            </div>
          );
        },
      },
      {
        key: 'actions',
        label: 'Actions',
        align: 'right',
        render: (s) =>
          confirmDeleteId === s.id ? (
            <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  void db.sessions.delete(s.id);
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
            <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => openEditModal(s)}
                className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                aria-label="Edit session"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(s.id)}
                className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/30"
                aria-label="Delete session"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ),
      },
    ],
    [subjects, settings.clockFormat, confirmDeleteId]
  );

  const addSubjectChapters = chapters
    .filter((c) => c.subjectId === (addSubjectId || subjects[0]?.id))
    .sort((a, b) => a.order - b.order);

  const editSubjectChapters = chapters
    .filter((c) => c.subjectId === editSubjectId)
    .sort((a, b) => a.order - b.order);

  const kpis = [
    {
      label: 'Saved Sessions',
      value: String(summary.uniqueCount),
      color: '#315EEA',
      icon: History,
    },
    {
      label: 'Total Duration',
      value: formatDuration(summary.totalSeconds),
      color: '#159653',
      icon: Clock,
    },
    {
      label: 'Completed Sessions',
      value: String(summary.completedCount),
      color: '#078C99',
      icon: CheckCircle2,
    },
    {
      label: 'Avg Session Length',
      value: formatDuration(summary.avgSeconds),
      color: '#8051C9',
      icon: Timer,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className={cardSurface}>
        <div
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, #315EEA 0%, #159653 25%, #D97716 50%, #C13D7C 75%, #8051C9 100%)',
          }}
        />
        <div className="flex flex-col gap-4 p-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
              Study History
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Searchable, sortable archive of all saved Pomodoro, Stopwatch, and manual study sessions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setAddSubjectId(subjects[0]?.id ?? '');
                setShowAddModal(true);
              }}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#254bd1] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              Log Session
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredSessions.length === 0}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              Export CSV
            </button>
            <button
              type="button"
              onClick={onOpenBackup}
              className="btn-press rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 whitespace-nowrap dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
            >
              Backup &amp; Restore
            </button>
          </div>
        </div>
      </section>

      {/* Summary Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className={cardSurface}>
              <div className="h-1 w-full" style={{ backgroundColor: card.color }} />
              <div className="flex items-center justify-between p-5">
                <div>
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {card.label}
                  </p>
                  <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
                    {card.value}
                  </p>
                </div>
                <span
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: hexToRgba(card.color, 0.14),
                    color: card.color,
                  }}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.75} />
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Filter Bar & Paginated DataTable */}
      <section className={cardSurface}>
        <div className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'All Time', days: null },
                { label: 'Last 7 Days', days: 7 },
                { label: 'Last 30 Days', days: 30 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyDatePreset(preset.days)}
                  className="btn-press rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:bg-white/[0.1]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {(fromDate || toDate || subjectFilter !== 'all' || chapterFilter !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setSubjectFilter('all');
                  setChapterFilter('all');
                  setStatusFilter('all');
                }}
                className="text-xs font-semibold text-[#315EEA] hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>

          <DataTable
            rows={filteredSessions}
            columns={columns}
            rowKey={(s) => s.id}
            searchPlaceholder="Search subject, chapter, or notes..."
            searchFn={(s, q) =>
              `${s.subjectName} ${s.chapterName} ${s.notes} ${s.sessionType} ${s.completionStatus}`
                .toLowerCase()
                .includes(q)
            }
            initialSortKey="date"
            initialSortDir="desc"
            defaultPageSize={8}
            emptyTitle="No matching study sessions found"
            emptyDescription="Record a Focus Room session, log one manually, or adjust your filters."
            filters={
              <>
                <select
                  value={subjectFilter}
                  onChange={(e) => {
                    setSubjectFilter(e.target.value);
                    setChapterFilter('all');
                  }}
                  aria-label="Filter by subject"
                  className="input-control px-3 py-2 text-xs"
                >
                  <option value="all">All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shortName}
                    </option>
                  ))}
                </select>
                <select
                  value={chapterFilter}
                  onChange={(e) => setChapterFilter(e.target.value)}
                  aria-label="Filter by chapter"
                  className="input-control px-3 py-2 text-xs"
                >
                  <option value="all">All Chapters</option>
                  {filterChapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | CompletionStatus)}
                  aria-label="Filter by status"
                  className="input-control px-3 py-2 text-xs"
                >
                  <option value="all">All Status</option>
                  <option value="completed">Completed</option>
                  <option value="partial">Partial</option>
                  <option value="interrupted">Interrupted</option>
                </select>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  aria-label="From date"
                  className="input-control px-2.5 py-1.5 text-xs"
                />
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  aria-label="To date"
                  className="input-control px-2.5 py-1.5 text-xs"
                />
              </>
            }
          />
        </div>
      </section>

      {/* Manual Entry Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAddSubmit}
            className="surface-card modal-enter w-full max-w-md p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Log Offline Study Session
              </h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="btn-press text-zinc-400">
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Date</label>
                  <input type="date" required value={addDate} onChange={(e) => setAddDate(e.target.value)} className="input-control mt-1 w-full px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Start Time</label>
                  <input type="time" value={addTime} onChange={(e) => setAddTime(e.target.value)} className="input-control mt-1 w-full px-3 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Subject</label>
                <select required value={addSubjectId} onChange={(e) => { setAddSubjectId(e.target.value); setAddChapterId(''); }} className="input-control mt-1 w-full px-3 py-2 text-sm">
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Chapter</label>
                <select value={addChapterId} onChange={(e) => setAddChapterId(e.target.value)} className="input-control mt-1 w-full px-3 py-2 text-sm">
                  <option value="">General / Mixed practice</option>
                  {addSubjectChapters.map((c) => <option key={c.id} value={c.id}>{c.order}. {c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Duration (minutes)</label>
                <input type="number" min={1} max={720} required value={addMinutes} onChange={(e) => setAddMinutes(e.target.value)} className="input-control mt-1 w-full px-3 py-2 font-mono text-sm tabular-nums" />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Notes</label>
                <textarea rows={2} value={addNotes} onChange={(e) => setAddNotes(e.target.value)} className="input-control mt-1 w-full px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddModal(false)} className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-300">Cancel</button>
              <button type="submit" className="btn-press rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#254bd1]">Save Session</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Modal */}
      {editingSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleEditSubmit}
            className="surface-card modal-enter w-full max-w-md p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">Edit Study Session</h3>
              <button type="button" onClick={() => setEditingSession(null)} className="btn-press text-zinc-400"><X className="h-4 w-4" strokeWidth={1.75} /></button>
            </div>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Date</label>
                  <input type="date" required value={editDate} onChange={(e) => setEditDate(e.target.value)} className="input-control mt-1 w-full px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Duration (min)</label>
                  <input type="number" min={1} max={720} required value={editMinutes} onChange={(e) => setEditMinutes(e.target.value)} className="input-control mt-1 w-full px-3 py-2 font-mono text-sm tabular-nums" />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Subject</label>
                <select value={editSubjectId} onChange={(e) => { setEditSubjectId(e.target.value); setEditChapterId(''); }} className="input-control mt-1 w-full px-3 py-2 text-sm">
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Chapter</label>
                <select value={editChapterId} onChange={(e) => setEditChapterId(e.target.value)} className="input-control mt-1 w-full px-3 py-2 text-sm">
                  <option value="">General / Mixed practice</option>
                  {editSubjectChapters.map((c) => <option key={c.id} value={c.id}>{c.order}. {c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Status</label>
                <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as CompletionStatus)} className="input-control mt-1 w-full px-3 py-2 text-sm">
                  <option value="completed">Completed</option>
                  <option value="partial">Partial</option>
                  <option value="interrupted">Interrupted</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Notes</label>
                <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="input-control mt-1 w-full px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingSession(null)} className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-300">Cancel</button>
              <button type="submit" className="btn-press rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#254bd1]">Update Record</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
