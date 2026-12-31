import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  CheckCircle2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { usePomodoro } from '../context/PomodoroContext';
import { db, scheduleRevision } from '../db/database';
import {
  calculateChapterProgress,
  createId,
  formatDateLabel,
  formatDuration,
  getLocalDateKey,
  shiftDateKey,
} from '../lib/dateUtils';
import { mergeSavedAndLiveSessions } from '../lib/studyMetrics';
import type { Chapter, ChapterStatus, StudySession, Subject } from '../types/study';

interface ChapterManagerProps {
  subject: Subject;
  chapters: Chapter[];
  sessions: StudySession[];
  onBack: () => void;
}

const STATUS_LABELS: Record<ChapterStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
};

export const ChapterManager: React.FC<ChapterManagerProps> = ({
  subject,
  chapters,
  sessions,
  onBack,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ChapterStatus>('all');
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [newChapterName, setNewChapterName] = useState('');
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [editingNameValue, setEditingNameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newRevisionDate, setNewRevisionDate] = useState(() => getLocalDateKey());
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSavedFlag, setNoteSavedFlag] = useState(false);
  const [scheduleFeedback, setScheduleFeedback] = useState<string | null>(null);
  const [chapterError, setChapterError] = useState<string | null>(null);

  const { liveStudySessions } = usePomodoro();
  const cleanSessions = useMemo(
    () => mergeSavedAndLiveSessions(sessions, liveStudySessions),
    [sessions, liveStudySessions]
  );

  const { timeByChapter, lastStudiedByChapter } = useMemo(() => {
    const timeMap = new Map<string, number>();
    const lastMap = new Map<string, number>();
    for (const s of cleanSessions) {
      if (s.chapterId) {
        timeMap.set(s.chapterId, (timeMap.get(s.chapterId) ?? 0) + s.durationSeconds);
        const prev = lastMap.get(s.chapterId) ?? 0;
        if (s.endTimestamp > prev) lastMap.set(s.chapterId, s.endTimestamp);
      }
    }
    return { timeByChapter: timeMap, lastStudiedByChapter: lastMap };
  }, [cleanSessions]);

  const subjectChapters = useMemo(() => {
    return chapters
      .filter((c) => c.subjectId === subject.id)
      .sort((a, b) => a.order - b.order);
  }, [chapters, subject.id]);

  const filteredChapters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subjectChapters.filter((ch) => {
      if (statusFilter !== 'all' && ch.status !== statusFilter) return false;
      if (q && !ch.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [subjectChapters, search, statusFilter]);

  const selectedChapter = subjectChapters.find((c) => c.id === selectedChapterId) ?? null;

  const subjectProgress = useMemo(() => {
    if (subjectChapters.length === 0) return 0;
    const sum = subjectChapters.reduce((acc, ch) => acc + calculateChapterProgress(ch), 0);
    return Math.round(sum / subjectChapters.length);
  }, [subjectChapters]);

  const subjectTotalSeconds = useMemo(
    () =>
      cleanSessions
        .filter((s) => s.subjectId === subject.id)
        .reduce((a, s) => a + s.durationSeconds, 0),
    [cleanSessions, subject.id]
  );

  const handleAddChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    setChapterError(null);
    const trimmed = newChapterName.trim();
    if (!trimmed) return;
    const normalized = trimmed.toLowerCase();
    const isDuplicate = subjectChapters.some((c) => c.name.trim().toLowerCase() === normalized);
    if (isDuplicate) {
      setChapterError(`"${trimmed}" already exists in ${subject.shortName}.`);
      return;
    }
    const maxOrder = subjectChapters.reduce((m, c) => Math.max(m, c.order), 0);
    const now = Date.now();
    await db.chapters.add({
      id: createId('ch'),
      subjectId: subject.id,
      name: trimmed,
      order: maxOrder + 1,
      status: 'not_started',
      completedAt: null,
      ncertDone: false,
      notesDone: false,
      practiceDone: false,
      pyqDone: false,
      testDone: false,
      personalNotes: '',
      revisionDates: [],
      createdAt: now,
      updatedAt: now,
    });
    setNewChapterName('');
  };

  const updateChapter = async (id: string, patch: Partial<Chapter>) => {
    await db.chapters.update(id, { ...patch, updatedAt: Date.now() });
  };

  const handleSetChapterStatus = async (ch: Chapter, nextStatus: ChapterStatus) => {
    const completedAt =
      nextStatus === 'completed' ? ch.completedAt ?? Date.now() : null;
    await updateChapter(ch.id, { status: nextStatus, completedAt });
  };

  const handleToggleChecklist = async (
    ch: Chapter,
    field: 'ncertDone' | 'notesDone' | 'practiceDone' | 'pyqDone' | 'testDone'
  ) => {
    const nextVal = !ch[field];
    const updated = { ...ch, [field]: nextVal };
    const pct = calculateChapterProgress(updated);
    // Completion is strictly explicit via Mark Complete; checklist only moves not_started -> in_progress.
    const nextStatus: ChapterStatus =
      pct > 0 && ch.status === 'not_started' ? 'in_progress' : ch.status;
    await updateChapter(ch.id, { [field]: nextVal, status: nextStatus });
  };

  const handleSaveRename = async (id: string) => {
    setChapterError(null);
    const trimmed = editingNameValue.trim();
    if (trimmed) {
      const normalized = trimmed.toLowerCase();
      const isDuplicate = subjectChapters.some(
        (c) => c.id !== id && c.name.trim().toLowerCase() === normalized
      );
      if (isDuplicate) {
        setChapterError(`Another chapter named "${trimmed}" already exists.`);
        return;
      }
      await updateChapter(id, { name: trimmed });
    }
    setEditingNameId(null);
    setEditingNameValue('');
  };

  const handleDeleteChapter = async (id: string) => {
    await db.chapters.delete(id);
    if (selectedChapterId === id) setSelectedChapterId(null);
    setConfirmDeleteId(null);
  };

  const openDetails = (ch: Chapter) => {
    setSelectedChapterId(ch.id);
    setNoteDraft(ch.personalNotes);
    setNoteSavedFlag(false);
  };

  const handleSaveNotes = async () => {
    if (!selectedChapter) return;
    await updateChapter(selectedChapter.id, { personalNotes: noteDraft });
    setNoteSavedFlag(true);
    window.setTimeout(() => setNoteSavedFlag(false), 2000);
  };

  const handleAddRevisionDate = async (dateKey: string) => {
    if (!selectedChapter || !dateKey) return;
    if (selectedChapter.revisionDates.includes(dateKey)) return;
    const nextDates = [...selectedChapter.revisionDates, dateKey].sort();
    await updateChapter(selectedChapter.id, { revisionDates: nextDates });
  };

  const handleRemoveRevisionDate = async (dateKey: string) => {
    if (!selectedChapter) return;
    const nextDates = selectedChapter.revisionDates.filter((d) => d !== dateKey);
    await updateChapter(selectedChapter.id, { revisionDates: nextDates });
  };

  const handleScheduleReminder = async (days: number) => {
    if (!selectedChapter) return;
    const targetDate = shiftDateKey(getLocalDateKey(), days);
    await scheduleRevision({
      subjectId: subject.id,
      chapterId: selectedChapter.id,
      scheduledDate: targetDate,
      intervalDays: days,
    });
    setScheduleFeedback(`Scheduled in Revision Centre for ${formatDateLabel(targetDate)}`);
    window.setTimeout(() => setScheduleFeedback(null), 3000);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="surface-card p-6">
        <button
          type="button"
          onClick={onBack}
          className="btn-press inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          All Subjects
        </button>

        <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {subject.name}
            </h1>
            <p className="mt-1 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              Code {subject.code} · {subjectChapters.length} chapters · {subjectProgress}% syllabus progress · {formatDuration(subjectTotalSeconds)} studied
            </p>
          </div>

          <form onSubmit={handleAddChapter} className="flex w-full gap-2 md:w-auto">
            <input
              type="text"
              value={newChapterName}
              onChange={(e) => setNewChapterName(e.target.value)}
              placeholder="Add chapter for 2026–27..."
              className="input-control w-full rounded-xl px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 md:w-64 dark:text-zinc-100"
            />
            <button
              type="submit"
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Add
            </button>
          </form>
        </div>

        <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
          Chapter list is fully editable. Marking a chapter complete is an explicit action and stays separate from revision tracking.
        </p>
        {chapterError && (
          <p className="mt-2 rounded-lg border border-rose-300/60 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-700/60 dark:bg-rose-950/40 dark:text-rose-200">
            {chapterError}
          </p>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-xl bg-zinc-200/70 p-1 dark:bg-zinc-800/80">
          {(['all', 'not_started', 'in_progress', 'completed'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {st === 'all' ? 'All' : STATUS_LABELS[st]}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" strokeWidth={1.75} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chapters..."
            className="input-control w-full rounded-xl py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 dark:text-zinc-100"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Chapter List */}
        <div
          className={`surface-card ${
            selectedChapter ? 'lg:col-span-7' : 'lg:col-span-12'
          }`}
        >
          {filteredChapters.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No chapters match this view
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Add a new chapter above or clear your filters.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
              {filteredChapters.map((ch) => {
                const pct = calculateChapterProgress(ch);
                const secs = timeByChapter.get(ch.id) ?? 0;
                const lastStudied = Math.max(ch.lastStudiedAt ?? 0, lastStudiedByChapter.get(ch.id) ?? 0);
                const isSelected = selectedChapterId === ch.id;
                return (
                  <div
                    key={ch.id}
                    className={`p-4 transition-colors ${
                      isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 flex-1">
                        {editingNameId === ch.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              autoFocus
                              value={editingNameValue}
                              onChange={(e) => setEditingNameValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleSaveRename(ch.id);
                                if (e.key === 'Escape') setEditingNameId(null);
                              }}
                              className="w-full rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-sm text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveRename(ch.id)}
                              className="rounded-lg bg-blue-600 p-1.5 text-white"
                              aria-label="Save chapter name"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingNameId(null)}
                              className="rounded-lg border border-zinc-200 p-1.5 text-zinc-500 dark:border-zinc-700"
                              aria-label="Cancel rename"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openDetails(ch)}
                            className="text-left"
                          >
                            <p className="text-sm font-medium text-zinc-900 hover:text-blue-600 dark:text-zinc-100 dark:hover:text-blue-400">
                              {ch.order}. {ch.name}
                            </p>
                          </button>
                        )}
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                          <span
                            className={`font-semibold ${
                              ch.status === 'completed'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : ch.status === 'in_progress'
                                  ? 'text-blue-700 dark:text-blue-400'
                                  : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            {STATUS_LABELS[ch.status]}
                          </span>
                          {ch.status === 'completed' && ch.completedAt && (
                            <span>· Completed {formatDateLabel(getLocalDateKey(ch.completedAt))}</span>
                          )}
                          <span>· {pct}% checklist</span>
                          <span>· {formatDuration(secs)} spent</span>
                          {lastStudied > 0 && (
                            <span>· Studied {formatDateLabel(getLocalDateKey(lastStudied))}</span>
                          )}
                          {ch.revisionDates.length > 0 && (
                            <span>
                              · {ch.revisionDates.length} revision{ch.revisionDates.length === 1 ? '' : 's'}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {ch.status === 'completed' ? (
                          <button
                            type="button"
                            onClick={() => void handleSetChapterStatus(ch, 'in_progress')}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                            Reopen
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSetChapterStatus(ch, 'completed')}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#159653] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                            Mark Complete
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openDetails(ch)}
                          className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          Notes
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNameId(ch.id);
                            setEditingNameValue(ch.name);
                          }}
                          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                          aria-label={`Rename ${ch.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeleteId === ch.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteChapter(ch.id)}
                              className="rounded-lg bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg px-2 py-1 text-xs text-zinc-500 hover:text-zinc-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(ch.id)}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            aria-label={`Delete ${ch.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 5 Checklist Toggles */}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {(
                        [
                          ['ncertDone', 'NCERT'],
                          ['notesDone', 'Notes'],
                          ['practiceDone', 'Practice'],
                          ['pyqDone', 'PYQ'],
                          ['testDone', 'Test'],
                        ] as const
                      ).map(([field, label]) => {
                        const checked = ch[field];
                        return (
                          <button
                            key={field}
                            type="button"
                            onClick={() => void handleToggleChecklist(ch, field)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              checked
                                ? 'border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'border-zinc-200 bg-transparent text-zinc-500 hover:text-zinc-800 dark:border-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200'
                            }`}
                          >
                            <Check className={`h-3 w-3 ${checked ? 'opacity-100' : 'opacity-25'}`} />
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    {pct === 100 && ch.status !== 'completed' && (
                      <p className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        All 5 checklist items are done — click Mark Complete when you are ready to finalize this chapter.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Chapter Detail & Notes Panel */}
        {selectedChapter && (
          <aside className="surface-card p-5 lg:col-span-5 lg:self-start">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
                  {selectedChapter.name}
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {calculateChapterProgress(selectedChapter)}% complete · {formatDuration(timeByChapter.get(selectedChapter.id) ?? 0)} logged
                  {(() => {
                    const last = Math.max(
                      selectedChapter.lastStudiedAt ?? 0,
                      lastStudiedByChapter.get(selectedChapter.id) ?? 0
                    );
                    return last > 0 ? ` · Last studied ${formatDateLabel(getLocalDateKey(last))}` : '';
                  })()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedChapterId(null)}
                className="btn-press rounded-lg p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                aria-label="Close chapter details"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-5 space-y-2">
              <label htmlFor="ch-status" className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Chapter Status
              </label>
              <select
                id="ch-status"
                value={selectedChapter.status}
                onChange={(e) =>
                  void handleSetChapterStatus(selectedChapter, e.target.value as ChapterStatus)
                }
                className="input-control w-full rounded-xl px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              >
                <option value="not_started">Not started</option>
                <option value="in_progress">In progress</option>
                <option value="completed">Completed</option>
              </select>
              {selectedChapter.status === 'completed' ? (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    {selectedChapter.completedAt
                      ? `Completed ${formatDateLabel(getLocalDateKey(selectedChapter.completedAt))}`
                      : 'Marked completed'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSetChapterStatus(selectedChapter, 'in_progress')}
                    className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    Reopen
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSetChapterStatus(selectedChapter, 'completed')}
                  className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-[#159653] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Mark Chapter Complete
                </button>
              )}
            </div>

            {/* Personal Notes */}
            <div className="mt-5 space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="ch-notes" className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Personal Notes
                </label>
                {noteSavedFlag && (
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Saved locally
                  </span>
                )}
              </div>
              <textarea
                id="ch-notes"
                rows={6}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Formulas, key definitions, tricky questions, NCERT page references..."
                className="input-control w-full rounded-xl px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={() => void handleSaveNotes()}
                className="btn-press rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                Save Notes
              </button>
            </div>

            {/* Revision Dates */}
            <div className="mt-6 border-t border-zinc-200/70 pt-5 dark:border-white/[0.08]">
              <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Revision History</p>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="date"
                  value={newRevisionDate}
                  onChange={(e) => setNewRevisionDate(e.target.value)}
                  className="input-control flex-1 rounded-xl px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => void handleAddRevisionDate(newRevisionDate)}
                  className="btn-press inline-flex items-center gap-1 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <CalendarPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Add
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleScheduleReminder(7)}
                  className="btn-press accent-soft-bg accent-border accent-text inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-90"
                >
                  <CalendarPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Schedule Revision Reminder (+7d)
                </button>
                <button
                  type="button"
                  onClick={() => void handleScheduleReminder(3)}
                  className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  +3d
                </button>
                <button
                  type="button"
                  onClick={() => void handleScheduleReminder(14)}
                  className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  +14d
                </button>
              </div>
              {scheduleFeedback && (
                <p className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {scheduleFeedback}
                </p>
              )}

              {selectedChapter.revisionDates.length === 0 ? (
                <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                  No revision dates recorded yet.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-zinc-200/60 dark:divide-zinc-800">
                  {selectedChapter.revisionDates.map((dt) => (
                    <li key={dt} className="flex items-center justify-between py-1.5 text-xs">
                      <span className="font-mono text-zinc-700 tabular-nums dark:text-zinc-300">
                        {dt} · {formatDateLabel(dt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleRemoveRevisionDate(dt)}
                        className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
                        aria-label={`Remove revision date ${dt}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
