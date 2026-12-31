import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { usePomodoro } from '../context/PomodoroContext';
import { db } from '../db/database';
import { calculateChapterProgress, createId, formatDuration } from '../lib/dateUtils';
import { mergeSavedAndLiveSessions } from '../lib/studyMetrics';
import {
  getSubjectColor,
  hexToRgba,
  StatusLabel,
  SUBJECT_COLOR_OPTIONS,
  SubjectIconTile,
} from '../lib/subjectTheme';
import type { Chapter, StudySession, Subject } from '../types/study';
import { ChapterManager } from './ChapterManager';

interface SubjectManagerProps {
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  initialSubjectId?: string | null;
  onClearInitialSubject?: () => void;
}

export const SubjectManager: React.FC<SubjectManagerProps> = ({
  subjects,
  chapters,
  sessions,
  initialSubjectId,
  onClearInitialSubject,
}) => {
  const [activeSubjectId, setActiveSubjectId] = useState<string | null>(initialSubjectId ?? null);

  // Add Subject modal
  const [showAdd, setShowAdd] = useState(false);
  const [addName, setAddName] = useState('');
  const [addCode, setAddCode] = useState('');
  const [addShort, setAddShort] = useState('');
  const [addColor, setAddColor] = useState(SUBJECT_COLOR_OPTIONS[0].hex);
  const [addDesc, setAddDesc] = useState('');

  // Edit Subject modal
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editShort, setEditShort] = useState('');
  const [editColor, setEditColor] = useState(SUBJECT_COLOR_OPTIONS[0].hex);
  const [editDescription, setEditDescription] = useState('');

  // Delete Subject confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const { liveStudySessions } = usePomodoro();
  const effectiveSubjectId = initialSubjectId ?? activeSubjectId;
  const activeSubject = subjects.find((s) => s.id === effectiveSubjectId) ?? null;

  const subjectStats = useMemo(() => {
    const cleanSessions = mergeSavedAndLiveSessions(sessions, liveStudySessions);
    return subjects.map((subj) => {
      const chs = chapters.filter((c) => c.subjectId === subj.id);
      const completedCount = chs.filter((c) => c.status === 'completed').length;
      const inProgressCount = chs.filter((c) => c.status === 'in_progress').length;
      const avgPct =
        chs.length === 0
          ? 0
          : Math.round(chs.reduce((acc, c) => acc + calculateChapterProgress(c), 0) / chs.length);
      const totalSeconds = cleanSessions
        .filter((s) => s.subjectId === subj.id)
        .reduce((acc, s) => acc + s.durationSeconds, 0);
      return {
        subject: subj,
        color: getSubjectColor(subj),
        chapterCount: chs.length,
        completedCount,
        inProgressCount,
        avgPct,
        totalSeconds,
      };
    });
  }, [subjects, chapters, sessions, liveStudySessions]);

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addName.trim()) return;
    const maxOrder = subjects.reduce((m, s) => Math.max(m, s.order), 0);
    await db.subjects.add({
      id: createId('subj'),
      name: addName.trim(),
      code: addCode.trim() || 'CUSTOM',
      shortName: addShort.trim() || addName.trim().slice(0, 14),
      color: addColor,
      description: addDesc.trim() || 'Custom editable subject for CBSE 2026–27.',
      order: maxOrder + 1,
    });
    setShowAdd(false);
    setAddName('');
    setAddCode('');
    setAddShort('');
    setAddDesc('');
  };

  const handleOpenEdit = (subj: Subject, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingSubjectId(subj.id);
    setEditName(subj.name);
    setEditCode(subj.code);
    setEditShort(subj.shortName);
    setEditColor(getSubjectColor(subj));
    setEditDescription(subj.description);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubjectId || !editName.trim()) return;
    await db.subjects.update(editingSubjectId, {
      name: editName.trim(),
      code: editCode.trim(),
      shortName: editShort.trim() || editName.trim().slice(0, 14),
      color: editColor,
      description: editDescription.trim(),
    });
    setEditingSubjectId(null);
  };

  const handleDeleteSubject = async (id: string) => {
    await db.transaction('rw', [db.subjects, db.chapters, db.revisions], async () => {
      await db.subjects.delete(id);
      await db.chapters.where('subjectId').equals(id).delete();
      await db.revisions.where('subjectId').equals(id).delete();
    });
    setConfirmDeleteId(null);
  };

  if (activeSubject) {
    return (
      <ChapterManager
        subject={activeSubject}
        chapters={chapters}
        sessions={sessions}
        onBack={() => {
          setActiveSubjectId(null);
          onClearInitialSubject?.();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="surface-card overflow-hidden">
        <div
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, #315EEA 0%, #159653 20%, #D97716 40%, #C13D7C 60%, #8051C9 80%, #078C99 100%)',
          }}
        />
        <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
              Subjects &amp; Chapters
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
              Colour-coded CBSE Class 10 subjects with chapter completion, NCERT, notes, practice, PYQs, and revisions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#254bd1] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Add Subject
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {subjectStats.map(
          ({ subject, color, chapterCount, completedCount, inProgressCount, avgPct, totalSeconds }) => (
            <div
              key={subject.id}
              role="button"
              tabIndex={0}
              onClick={() => setActiveSubjectId(subject.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveSubjectId(subject.id);
                }
              }}
              className="surface-card card-interactive group flex cursor-pointer flex-col overflow-hidden text-left"
            >
              <div className="h-1.5 w-full" style={{ backgroundColor: color }} />
              <div
                className="flex flex-1 flex-col justify-between p-5"
                style={{ backgroundColor: hexToRgba(color, 0.04) }}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <SubjectIconTile subject={subject} size="lg" />
                      <div>
                        <span
                          className="font-mono text-[11px] font-semibold uppercase tracking-wide"
                          style={{ color }}
                        >
                          Code {subject.code}
                        </span>
                        <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                          {subject.name}
                        </h2>
                      </div>
                    </div>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={(e) => handleOpenEdit(subject, e)}
                        className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-800 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
                        aria-label={`Edit ${subject.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                      {confirmDeleteId === subject.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteSubject(subject.id)}
                            className="btn-press rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1 text-[11px] text-zinc-500"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(subject.id)}
                          className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/40"
                          aria-label={`Delete ${subject.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {subject.description}
                  </p>
                </div>

                <div className="mt-5">
                  <div className="flex items-end justify-between">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusLabel
                        label={`${completedCount}/${chapterCount} done`}
                        tone={completedCount === chapterCount && chapterCount > 0 ? 'green' : 'neutral'}
                      />
                      {inProgressCount > 0 && (
                        <StatusLabel label={`${inProgressCount} active`} tone="blue" />
                      )}
                    </div>
                    <span
                      className="font-mono text-2xl font-bold tabular-nums"
                      style={{ color }}
                    >
                      {avgPct}%
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{ width: `${avgPct}%`, backgroundColor: color }}
                    />
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                      {formatDuration(totalSeconds)} studied
                    </span>
                    <span
                      className="inline-flex items-center gap-1 font-semibold transition-transform group-hover:translate-x-0.5"
                      style={{ color }}
                    >
                      Open Chapters
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )
        )}
      </div>

      {/* Add Subject Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAddSubject}
            className="surface-card modal-enter w-full max-w-md p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Add Subject
              </h3>
              <button type="button" onClick={() => setShowAdd(false)} className="btn-press rounded-lg p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Subject Name</label>
                <input
                  type="text"
                  required
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="e.g. Sanskrit / Computer Applications"
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Short Name</label>
                  <input
                    type="text"
                    value={addShort}
                    onChange={(e) => setAddShort(e.target.value)}
                    placeholder="e.g. Sanskrit"
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Code</label>
                  <input
                    type="text"
                    value={addCode}
                    onChange={(e) => setAddCode(e.target.value)}
                    placeholder="e.g. 122"
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Colour</label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {SUBJECT_COLOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.hex}
                      type="button"
                      title={opt.label}
                      onClick={() => setAddColor(opt.hex)}
                      className={`h-7 w-7 rounded-full transition-transform ${
                        addColor === opt.hex ? 'scale-110 ring-2 ring-[#315EEA] ring-offset-2 dark:ring-offset-[#161922]' : ''
                      }`}
                      style={{ backgroundColor: opt.hex }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Description</label>
                <textarea
                  rows={2}
                  value={addDesc}
                  onChange={(e) => setAddDesc(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button type="submit" className="btn-press rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#254bd1]">
                Add Subject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Subject Modal */}
      {editingSubjectId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEdit}
            className="surface-card modal-enter w-full max-w-md p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Edit Subject
              </h3>
              <button type="button" onClick={() => setEditingSubjectId(null)} className="btn-press rounded-lg p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Short Name</label>
                  <input
                    type="text"
                    value={editShort}
                    onChange={(e) => setEditShort(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Code</label>
                  <input
                    type="text"
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Colour</label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {SUBJECT_COLOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.hex}
                      type="button"
                      title={opt.label}
                      onClick={() => setEditColor(opt.hex)}
                      className={`h-7 w-7 rounded-full transition-transform ${
                        editColor === opt.hex ? 'scale-110 ring-2 ring-[#315EEA] ring-offset-2 dark:ring-offset-[#161922]' : ''
                      }`}
                      style={{ backgroundColor: opt.hex }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Description</label>
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSubjectId(null)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button type="submit" className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#254bd1]">
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
