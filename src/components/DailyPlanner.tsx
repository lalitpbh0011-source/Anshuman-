import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { usePomodoro } from '../context/PomodoroContext';
import { db, setDailyTargetMinutes } from '../db/database';
import {
  createId,
  formatDateLabel,
  formatDuration,
  getLocalDateKey,
  getWeekStartKey,
  shiftDateKey,
} from '../lib/dateUtils';
import {
  detectTaskOverlaps,
  expandRecurringTaskDates,
  generateSmartDailySchedule,
  shiftBlockAvoidingOverlaps,
  timeToMinutes,
  type SuggestedBlock,
} from '../lib/planningEngine';
import { mergeSavedAndLiveSessions } from '../lib/studyMetrics';
import {
  getSubjectColor,
  hexToRgba,
  StatusLabel,
  SubjectIconTile,
} from '../lib/subjectTheme';
import type {
  AppSettings,
  Chapter,
  DailyGoal,
  PlannerTask,
  RecurrenceRule,
  RevisionItem,
  StudySession,
  Subject,
  TaskPriority,
} from '../types/study';

interface DailyPlannerProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  tasks: PlannerTask[];
  sessions: StudySession[];
  dailyGoals: DailyGoal[];
  revisions: RevisionItem[];
  onStartFocus?: (subjectId: string, chapterId: string | null) => void;
}

const PRIORITY_TEXT: Record<TaskPriority, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const DailyPlanner: React.FC<DailyPlannerProps> = ({
  settings,
  subjects,
  chapters,
  tasks,
  sessions,
  dailyGoals,
  revisions,
  onStartFocus,
}) => {
  const { liveStudySessions } = usePomodoro();
  const mergedSessions = useMemo(
    () => mergeSavedAndLiveSessions(sessions, liveStudySessions),
    [sessions, liveStudySessions]
  );

  const todayKey = getLocalDateKey();
  const tomorrowKey = shiftDateKey(todayKey, 1);
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [plannerView, setPlannerView] = useState<'day' | 'week' | 'calendar'>('day');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  // Drag & Drop state for week / calendar rescheduling
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  // Add Task state
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [plannedMinutes, setPlannedMinutes] = useState('45');
  const [startTime, setStartTime] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');

  // Context menu & safe delete state
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Smart schedule generator state
  const [showSmartPlanner, setShowSmartPlanner] = useState(false);
  const [availMinutes, setAvailMinutes] = useState('180');
  const [schedStartTime, setSchedStartTime] = useState('16:00');
  const [breakMins, setBreakMins] = useState('10');
  const [priorityOverrides, setPriorityOverrides] = useState<Record<string, TaskPriority>>({});
  const [suggestedBlocks, setSuggestedBlocks] = useState<SuggestedBlock[] | null>(null);
  const [smartFeedback, setSmartFeedback] = useState<string | null>(null);

  // Edit Task modal state
  const [editingTask, setEditingTask] = useState<PlannerTask | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubjectId, setEditSubjectId] = useState('');
  const [editChapterId, setEditChapterId] = useState('');
  const [editPriority, setEditPriority] = useState<TaskPriority>('medium');
  const [editPlanned, setEditPlanned] = useState('45');
  const [editStartTime, setEditStartTime] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const allDateTasks = useMemo(() => {
    return tasks
      .filter((t) => t.date === selectedDate)
      .sort((a, b) => {
        if (a.startTime && b.startTime) return a.startTime.localeCompare(b.startTime);
        if (a.startTime) return -1;
        if (b.startTime) return 1;
        return a.createdAt - b.createdAt;
      });
  }, [tasks, selectedDate]);

  const overlaps = useMemo(() => detectTaskOverlaps(allDateTasks), [allDateTasks]);

  const missedTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.date < todayKey && !t.completed)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [tasks, todayKey]
  );

  const dateTasks = useMemo(() => {
    if (statusFilter === 'pending') return allDateTasks.filter((t) => !t.completed);
    if (statusFilter === 'completed') return allDateTasks.filter((t) => t.completed);
    return allDateTasks;
  }, [allDateTasks, statusFilter]);

  const plannedTotalMins = allDateTasks.reduce((a, t) => a + t.plannedMinutes, 0);
  const actualTotalSeconds = mergedSessions
    .filter((s) => s.date === selectedDate)
    .reduce((a, s) => a + s.durationSeconds, 0);
  const actualTotalMins = Math.round(actualTotalSeconds / 60);

  const effectiveTargetMins =
    dailyGoals.find((g) => g.date === selectedDate)?.targetMinutes ??
    settings.defaultDailyTargetMinutes;

  const upcomingTodayBlocks = useMemo(() => {
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    return tasks
      .filter((t) => t.date === todayKey && !t.completed && Boolean(t.startTime))
      .map((t) => {
        const startM = timeToMinutes(t.startTime!);
        return { task: t, startM, diffM: startM - nowMins };
      })
      .filter((x) => x.diffM >= -30 && x.diffM <= 90)
      .sort((a, b) => a.startM - b.startM);
  }, [tasks, todayKey]);

  const weekDays = useMemo(() => {
    const start = getWeekStartKey(selectedDate);
    return Array.from({ length: 7 }, (_, i) => {
      const dk = shiftDateKey(start, i);
      const dayTasks = tasks.filter((t) => t.date === dk);
      const dayActualSecs = mergedSessions
        .filter((s) => s.date === dk)
        .reduce((a, s) => a + s.durationSeconds, 0);
      return {
        dateKey: dk,
        label: new Date(dk + 'T00:00:00').toLocaleDateString([], { weekday: 'short' }),
        dayNum: Number(dk.slice(8, 10)),
        tasks: dayTasks,
        plannedMins: dayTasks.reduce((a, t) => a + t.plannedMinutes, 0),
        actualSecs: dayActualSecs,
      };
    });
  }, [selectedDate, tasks, mergedSessions]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(calendarMonth.year, calendarMonth.month, 1);
    const startWeekday = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(calendarMonth.year, calendarMonth.month + 1, 0).getDate();

    const cells: Array<{
      dateKey: string | null;
      dayNum?: number;
      tasksCount: number;
      actualSecs: number;
    }> = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ dateKey: null, tasksCount: 0, actualSecs: 0 });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dk = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        dateKey: dk,
        dayNum: d,
        tasksCount: tasks.filter((t) => t.date === dk).length,
        actualSecs: mergedSessions.filter((s) => s.date === dk).reduce((a, s) => a + s.durationSeconds, 0),
      });
    }
    return cells;
  }, [calendarMonth, tasks, mergedSessions]);

  const subjectChapters = chapters
    .filter((c) => c.subjectId === (subjectId || subjects[0]?.id))
    .sort((a, b) => a.order - b.order);

  const editSubjectChapters = chapters
    .filter((c) => c.subjectId === editSubjectId)
    .sort((a, b) => a.order - b.order);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(plannedMinutes);
    if (!title.trim() || !Number.isFinite(mins) || mins < 5) return;

    const targetDates = expandRecurringTaskDates(selectedDate, recurrence);
    const groupId = recurrence !== 'none' ? createId('recgrp') : undefined;
    const now = Date.now();
    const rows: PlannerTask[] = targetDates.map((dk, idx) => ({
      id: createId('task'),
      date: dk,
      dueDate: dueDate && idx === 0 ? dueDate : undefined,
      startTime: startTime || undefined,
      title: title.trim(),
      subjectId: subjectId || subjects[0]?.id || '',
      chapterId: chapterId || null,
      priority,
      plannedMinutes: Math.round(mins),
      recurrence,
      recurrenceGroupId: groupId,
      completed: false,
      completedAt: null,
      createdAt: now + idx,
    }));

    if (rows.length === 1) {
      await db.tasks.add(rows[0]);
    } else {
      await db.tasks.bulkAdd(rows);
    }

    setTitle('');
    setChapterId('');
    setStartTime('');
    setDueDate('');
    setRecurrence('none');
  };

  const handleGenerateSchedule = (overrides: Record<string, TaskPriority> = priorityOverrides) => {
    const blocks = generateSmartDailySchedule({
      todayKey: selectedDate,
      availableMinutes: Math.max(30, Number(availMinutes) || 180),
      startTimeHHMM: schedStartTime || '16:00',
      breakMinutes: Math.max(0, Number(breakMins) || 10),
      subjects,
      chapters,
      tasks,
      revisions,
      priorityOverrides: overrides,
    });
    setSuggestedBlocks(blocks);
    setSmartFeedback(null);
  };

  const handleOverridePriority = (blockId: string, next: TaskPriority) => {
    const nextOverrides = { ...priorityOverrides, [blockId]: next };
    setPriorityOverrides(nextOverrides);
    handleGenerateSchedule(nextOverrides);
  };

  const handleApplySchedule = async () => {
    if (!suggestedBlocks) return;
    const studyBlocks = suggestedBlocks.filter((b) => b.kind === 'study' || b.kind === 'revision');
    if (studyBlocks.length === 0) return;

    const existingTitles = new Set(allDateTasks.map((t) => t.title.toLowerCase()));
    const occupiedTasks: PlannerTask[] = [...allDateTasks];
    let added = 0;
    let updated = 0;
    for (const block of studyBlocks) {
      const existingTask = allDateTasks.find(
        (t) => !t.completed && t.title.toLowerCase() === block.title.toLowerCase()
      );
      if (existingTask) {
        const otherTasks = occupiedTasks.filter((t) => t.id !== existingTask.id);
        const safeStart = shiftBlockAvoidingOverlaps(
          otherTasks,
          block.startTime,
          block.durationMinutes
        );
        await db.tasks.update(existingTask.id, {
          startTime: safeStart,
          plannedMinutes: block.durationMinutes,
          priority: block.priority,
        });
        const idx = occupiedTasks.findIndex((t) => t.id === existingTask.id);
        if (idx >= 0) {
          occupiedTasks[idx] = {
            ...occupiedTasks[idx],
            startTime: safeStart,
            plannedMinutes: block.durationMinutes,
          };
        }
        updated += 1;
      } else if (!existingTitles.has(block.title.toLowerCase())) {
        const safeStart = shiftBlockAvoidingOverlaps(
          occupiedTasks,
          block.startTime,
          block.durationMinutes
        );
        const newRow: PlannerTask = {
          id: createId('task'),
          date: selectedDate,
          startTime: safeStart,
          title: block.title,
          subjectId: block.subjectId || subjects[0]?.id || '',
          chapterId: block.chapterId,
          priority: block.priority,
          plannedMinutes: block.durationMinutes,
          notes: block.reason,
          completed: false,
          completedAt: null,
          createdAt: Date.now(),
        };
        await db.tasks.add(newRow);
        occupiedTasks.push(newRow);
        added += 1;
      }
    }
    setSmartFeedback(
      `Applied schedule to ${formatDateLabel(selectedDate)}: ${added} added, ${updated} timed without overlaps.`
    );
  };

  const handleDropTaskOnDate = async (targetDateKey: string) => {
    if (!dragTaskId) return;
    await db.tasks.update(dragTaskId, { date: targetDateKey });
    setDragTaskId(null);
    setDragOverDate(null);
  };

  const handleRescheduleMissed = async (taskId: string, targetDate: string) => {
    await db.tasks.update(taskId, { date: targetDate });
  };

  const handleApproveAllMissedToday = async () => {
    await Promise.all(missedTasks.map((t) => db.tasks.update(t.id, { date: todayKey })));
    setSelectedDate(todayKey);
  };

  const handleDuplicateTask = async (t: PlannerTask) => {
    await db.tasks.add({
      id: createId('task'),
      date: t.date,
      dueDate: t.dueDate,
      startTime: undefined,
      title: `${t.title} (Copy)`,
      subjectId: t.subjectId,
      chapterId: t.chapterId,
      priority: t.priority,
      plannedMinutes: t.plannedMinutes,
      notes: t.notes,
      completed: false,
      completedAt: null,
      createdAt: Date.now(),
    });
    setOpenMenuTaskId(null);
  };

  const openEditTask = (t: PlannerTask) => {
    setEditingTask(t);
    setEditTitle(t.title);
    setEditSubjectId(t.subjectId);
    setEditChapterId(t.chapterId ?? '');
    setEditPriority(t.priority);
    setEditPlanned(String(t.plannedMinutes));
    setEditStartTime(t.startTime ?? '');
    setEditDate(t.date);
    setEditDueDate(t.dueDate ?? '');
    setEditNotes(t.notes ?? '');
    setOpenMenuTaskId(null);
  };

  const handleSaveEditTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editTitle.trim()) return;
    const mins = Math.max(5, Math.round(Number(editPlanned) || 30));
    await db.tasks.update(editingTask.id, {
      title: editTitle.trim(),
      subjectId: editSubjectId,
      chapterId: editChapterId || null,
      priority: editPriority,
      plannedMinutes: mins,
      startTime: editStartTime || undefined,
      date: editDate || editingTask.date,
      dueDate: editDueDate || undefined,
      notes: editNotes.trim() || undefined,
    });
    setEditingTask(null);
  };

  const toggleTask = async (task: PlannerTask) => {
    const nextCompleted = !task.completed;
    await db.tasks.update(task.id, {
      completed: nextCompleted,
      completedAt: nextCompleted ? Date.now() : null,
    });
  };

  const handleMonthShift = (delta: number) => {
    setCalendarMonth((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const compareBase = Math.max(effectiveTargetMins, plannedTotalMins, actualTotalMins, 1);

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="surface-card overflow-hidden">
        <div
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, #315EEA 0%, #159653 20%, #D97716 40%, #C13D7C 60%, #8051C9 80%, #078C99 100%)',
          }}
        />
        <div className="p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
              Study Planner
            </h1>
            <p className="mt-1 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              {formatDateLabel(selectedDate)} · {allDateTasks.filter((t) => !t.completed).length} pending ·{' '}
              {allDateTasks.filter((t) => t.completed).length} completed
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !showSmartPlanner;
                setShowSmartPlanner(next);
                if (next && !suggestedBlocks) handleGenerateSchedule();
              }}
              className={`btn-press inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showSmartPlanner
                  ? 'accent-border accent-soft-bg accent-text'
                  : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              Smart Schedule
            </button>

            <div className="inline-flex rounded-xl bg-zinc-200/70 p-1 dark:bg-white/[0.06]">
              {(['day', 'week', 'calendar'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setPlannerView(v)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                    plannerView === v
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>

            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="input-control rounded-xl px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
            />
          </div>
        </div>

        {/* Planned vs Actual Summary */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-zinc-200/70 pt-4 sm:grid-cols-3 dark:border-white/[0.07]">
          <div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Planned Duration</p>
            <p className="mt-1 font-mono text-lg font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
              {formatDuration(plannedTotalMins * 60)}
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-zinc-500"
                style={{ width: `${Math.min(100, (plannedTotalMins / compareBase) * 100)}%` }}
              />
            </div>
          </div>
          <div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Actual Recorded</p>
            <p className="accent-text mt-1 font-mono text-lg font-semibold tabular-nums">
              {formatDuration(actualTotalSeconds)}
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
              <div
                className="accent-bg h-full rounded-full"
                style={{ width: `${Math.min(100, (actualTotalMins / compareBase) * 100)}%` }}
              />
            </div>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Daily Target (min)</p>
              <input
                type="number"
                min={15}
                max={960}
                step={15}
                value={effectiveTargetMins}
                onChange={(e) => {
                  const mins = Number(e.target.value);
                  if (Number.isFinite(mins) && mins >= 15) {
                    void setDailyTargetMinutes(selectedDate, mins);
                  }
                }}
                className="input-control mt-1 w-24 rounded-lg px-2.5 py-1 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
              />
            </div>
            <span className="font-mono text-xs font-semibold text-zinc-600 tabular-nums dark:text-zinc-300">
              {plannedTotalMins > 0
                ? `${Math.round((actualTotalMins / plannedTotalMins) * 100)}% vs plan`
                : 'No tasks'}
            </span>
          </div>
        </div>
        </div>
      </section>

      {/* Today Upcoming Study Block Reminder */}
      {upcomingTodayBlocks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#315EEA]/30 bg-[#315EEA]/[0.08] px-4 py-2.5 text-xs text-zinc-800 dark:text-zinc-200">
          <div className="flex items-center gap-2">
            <Bell className="h-3.5 w-3.5 text-[#315EEA]" />
            <span>
              <strong className="font-semibold">
                {upcomingTodayBlocks[0].diffM <= 0 ? 'Happening now:' : `In ${upcomingTodayBlocks[0].diffM}m:`}
              </strong>{' '}
              {upcomingTodayBlocks[0].task.title} ({upcomingTodayBlocks[0].task.startTime} ·{' '}
              {upcomingTodayBlocks[0].task.plannedMinutes}m)
            </span>
          </div>
          {onStartFocus && (
            <button
              type="button"
              onClick={() =>
                onStartFocus(
                  upcomingTodayBlocks[0].task.subjectId,
                  upcomingTodayBlocks[0].task.chapterId
                )
              }
              className="inline-flex items-center gap-1 rounded-lg bg-[#315EEA] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#254bd1]"
            >
              <Play className="h-3 w-3" />
              Start Block
            </button>
          )}
        </div>
      )}

      {/* Overlap Warning Banner */}
      {overlaps.length > 0 && (
        <div className="rounded-xl border border-amber-300/70 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Schedule overlap detected ({overlaps.length}{' '}
              {overlaps.length === 1 ? 'conflict' : 'conflicts'}) on {formatDateLabel(selectedDate)}.
            </span>
          </div>
          <ul className="mt-1.5 space-y-0.5 pl-6 text-[11px] opacity-90">
            {overlaps.slice(0, 3).map((ov) => (
              <li key={`${ov.aId}_${ov.bId}`}>
                &ldquo;{ov.aTitle}&rdquo; and &ldquo;{ov.bTitle}&rdquo; overlap by{' '}
                <span className="font-mono">{ov.overlapMinutes}m</span>.
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Missed Tasks Rescheduler (requires explicit user approval) */}
      {missedTasks.length > 0 && (
        <section className="rounded-2xl border border-rose-300/60 bg-rose-50/70 p-4 backdrop-blur-xl dark:border-rose-500/25 dark:bg-rose-950/25">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                Missed Tasks Awaiting Approval ({missedTasks.length})
              </h2>
              <p className="text-xs text-rose-800/80 dark:text-rose-300/80">
                Incomplete tasks from earlier days are never moved automatically. Choose how to reschedule.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleApproveAllMissedToday()}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 whitespace-nowrap shrink-0"
            >
              Approve All → Today
            </button>
          </div>
          <ul className="mt-3 divide-y divide-rose-200/60 dark:divide-rose-500/15">
            {missedTasks.slice(0, 5).map((task) => {
              const subj = subjects.find((s) => s.id === task.subjectId);
              return (
                <li
                  key={task.id}
                  className="flex flex-col gap-2 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                      {task.title}
                    </p>
                    <p className="text-zinc-600 tabular-nums dark:text-zinc-400">
                      From {task.date} · {subj?.shortName ?? 'Subject'} · {task.plannedMinutes}m
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleRescheduleMissed(task.id, todayKey)}
                      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 font-medium text-zinc-800 hover:bg-zinc-50 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      Move to Today
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRescheduleMissed(task.id, tomorrowKey)}
                      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 font-medium text-zinc-800 hover:bg-zinc-50 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      Tomorrow
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Intelligent Study Schedule Generator */}
      {showSmartPlanner && (
        <section className="surface-card modal-enter p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Intelligent Daily Schedule Builder
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Prioritizes overdue revisions, pending tasks, and in-progress chapters with non-overlapping breaks and rest.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSmartPlanner(false)}
              className="btn-press self-start rounded-lg p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              aria-label="Close smart planner"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="text-[11px] text-zinc-500 dark:text-zinc-400">Available (min)</label>
              <input
                type="number"
                min={30}
                max={720}
                step={15}
                value={availMinutes}
                onChange={(e) => setAvailMinutes(e.target.value)}
                className="input-control mt-1 w-full rounded-xl px-3 py-1.5 font-mono text-xs tabular-nums dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="text-[11px] text-zinc-500 dark:text-zinc-400">Start Time</label>
              <input
                type="time"
                value={schedStartTime}
                onChange={(e) => setSchedStartTime(e.target.value)}
                className="input-control mt-1 w-full rounded-xl px-3 py-1.5 text-xs dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="text-[11px] text-zinc-500 dark:text-zinc-400">Break (min)</label>
              <input
                type="number"
                min={0}
                max={30}
                step={5}
                value={breakMins}
                onChange={(e) => setBreakMins(e.target.value)}
                className="input-control mt-1 w-full rounded-xl px-3 py-1.5 font-mono text-xs tabular-nums dark:text-zinc-100"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => handleGenerateSchedule()}
                className="btn-press accent-bg w-full rounded-xl px-4 py-1.5 text-xs font-medium text-white"
              >
                Generate Plan
              </button>
            </div>
          </div>

          {suggestedBlocks && suggestedBlocks.length > 0 && (
            <div className="mt-4 space-y-2 border-t border-zinc-200/70 pt-4 dark:border-white/[0.07]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Suggested Timeline ({suggestedBlocks.length} blocks · adjust priority before applying)
                </p>
                <button
                  type="button"
                  onClick={() => void handleApplySchedule()}
                  className="accent-bg rounded-lg px-3.5 py-1.5 text-xs font-medium text-white"
                >
                  Apply to {formatDateLabel(selectedDate)}
                </button>
              </div>
              {smartFeedback && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">{smartFeedback}</p>
              )}
              <ul className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                {suggestedBlocks.map((b) => {
                  const isRest = b.kind === 'break' || b.kind === 'rest';
                  return (
                    <li
                      key={b.id}
                      className={`flex flex-col gap-2 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                        isRest ? 'opacity-70' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-24 shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {b.startTime}–{b.endTime}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                            {b.title}
                          </p>
                          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {b.subjectName} · {b.durationMinutes}m · {b.reason}
                          </p>
                        </div>
                      </div>
                      {!isRest && (
                        <select
                          value={b.priority}
                          onChange={(e) =>
                            handleOverridePriority(b.id, e.target.value as TaskPriority)
                          }
                          aria-label={`Priority for ${b.title}`}
                          className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-700 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-300"
                        >
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {suggestedBlocks && suggestedBlocks.length === 0 && (
            <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
              All chapters and pending items look caught up. Add a task below to schedule it.
            </p>
          )}
        </section>
      )}

      {/* Quick Add Task */}
      <form
        onSubmit={handleAddTask}
        className="surface-card p-5"
      >
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New task or timetable block..."
            className="input-control rounded-xl px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 md:col-span-3 dark:text-zinc-100"
          />
          <select
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setChapterId('');
            }}
            className="input-control rounded-xl px-2.5 py-2 text-xs text-zinc-900 md:col-span-2 dark:text-zinc-100"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.shortName}
              </option>
            ))}
          </select>
          <select
            value={chapterId}
            onChange={(e) => setChapterId(e.target.value)}
            className="input-control rounded-xl px-2.5 py-2 text-xs text-zinc-900 md:col-span-2 dark:text-zinc-100"
          >
            <option value="">Any chapter</option>
            {subjectChapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            title="Optional start time"
            className="input-control rounded-xl px-2.5 py-2 text-xs text-zinc-900 md:col-span-1 dark:text-zinc-100"
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            title="Optional due date"
            className="input-control rounded-xl px-2 py-2 text-xs text-zinc-900 md:col-span-2 dark:text-zinc-100"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            className="input-control rounded-xl px-2 py-2 text-xs text-zinc-900 md:col-span-1 dark:text-zinc-100"
          >
            <option value="high">High</option>
            <option value="medium">Med</option>
            <option value="low">Low</option>
          </select>
          <div className="flex gap-1.5 md:col-span-1">
            <input
              type="number"
              min={5}
              max={480}
              step={5}
              value={plannedMinutes}
              onChange={(e) => setPlannedMinutes(e.target.value)}
              title="Planned minutes"
              className="input-control w-full rounded-xl px-2 py-2 font-mono text-xs tabular-nums text-zinc-900 dark:text-zinc-100"
            />
            <button
              type="submit"
              className="btn-press accent-bg inline-flex items-center justify-center rounded-xl px-2.5 text-white shrink-0"
              aria-label="Add task"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/60 pt-2.5 text-xs dark:border-white/[0.06]">
          <div className="flex items-center gap-2">
            <Repeat className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
            <span className="text-zinc-500 dark:text-zinc-400">Repeat:</span>
            <select
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as RecurrenceRule)}
              className="input-control rounded-lg px-2.5 py-1 text-xs text-zinc-800 dark:text-zinc-200"
            >
              <option value="none">One-time ({selectedDate})</option>
              <option value="daily">Daily (next 7 days)</option>
              <option value="weekdays">Weekdays (Mon–Fri, 7 sessions)</option>
              <option value="weekly">Weekly (next 4 weeks)</option>
            </select>
          </div>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Drag tasks onto any date in Week view to reschedule quickly
          </span>
        </div>
      </form>

      {/* DAY VIEW: Timetable & Task List */}
      {plannerView === 'day' && (
        <section className="surface-card">
          <div className="flex items-center justify-between border-b border-zinc-200/70 px-5 py-3 dark:border-white/[0.07]">
            <div className="inline-flex rounded-lg bg-zinc-200/70 p-0.5 dark:bg-white/[0.06]">
              {(['all', 'pending', 'completed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilter(f)}
                  className={`rounded-md px-3 py-1 text-xs font-medium capitalize ${
                    statusFilter === f
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <span className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              {dateTasks.length} shown · ordered by timetable slot
            </span>
          </div>

          {dateTasks.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No tasks scheduled for {formatDateLabel(selectedDate)}.
            </div>
          ) : (
            <ul className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
              {dateTasks.map((task) => {
                const subj = subjects.find((s) => s.id === task.subjectId);
                const subjColor = getSubjectColor(subj, task.subjectId);
                const ch = task.chapterId ? chapters.find((c) => c.id === task.chapterId) : null;
                const isMenuOpen = openMenuTaskId === task.id;
                const isConfirmingDel = confirmDeleteId === task.id;
                return (
                  <li
                    key={task.id}
                    draggable
                    onDragStart={() => setDragTaskId(task.id)}
                    onDragEnd={() => {
                      setDragTaskId(null);
                      setDragOverDate(null);
                    }}
                    className="relative flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-50/90 dark:hover:bg-white/[0.04]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <GripVertical
                        className="h-3.5 w-3.5 shrink-0 cursor-grab text-zinc-300 dark:text-zinc-600"
                        aria-hidden="true"
                      />
                      <button
                        type="button"
                        onClick={() => void toggleTask(task)}
                        aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          task.completed
                            ? 'border-transparent text-white'
                            : 'border-zinc-300 dark:border-white/25'
                        }`}
                        style={task.completed ? { backgroundColor: subjColor } : undefined}
                      >
                        {task.completed && <Check className="h-3.5 w-3.5" />}
                      </button>
                      <SubjectIconTile subject={subj} size="sm" />
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold ${
                            task.completed
                              ? 'line-through text-zinc-400 dark:text-zinc-500'
                              : 'text-zinc-900 dark:text-zinc-100'
                          }`}
                        >
                          {task.startTime && (
                            <span
                              className="mr-2 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                              style={{ backgroundColor: hexToRgba(subjColor, 0.14), color: subjColor }}
                            >
                              {task.startTime}
                            </span>
                          )}
                          {task.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                          <span className="font-semibold" style={{ color: subjColor }}>
                            {subj?.shortName ?? 'Subject'}
                          </span>
                          {ch && <span>· {ch.name}</span>}
                          <StatusLabel
                            label={PRIORITY_TEXT[task.priority]}
                            tone={
                              task.priority === 'high'
                                ? 'rose'
                                : task.priority === 'medium'
                                  ? 'amber'
                                  : 'neutral'
                            }
                          />
                          {task.recurrence && task.recurrence !== 'none' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium capitalize text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                              <Repeat className="h-2.5 w-2.5" />
                              {task.recurrence}
                            </span>
                          )}
                          {task.dueDate && <span className="font-mono text-[11px]">Due {task.dueDate}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2 py-1 font-mono text-xs font-semibold text-zinc-700 tabular-nums dark:bg-white/[0.06] dark:text-zinc-300">
                        <Clock className="h-3 w-3 text-zinc-400" />
                        {task.plannedMinutes}m
                      </span>

                      {isConfirmingDel ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              void db.tasks.delete(task.id);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-zinc-200 px-2 py-1 text-[11px] text-zinc-600 dark:border-white/10 dark:text-zinc-300"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditTask(task)}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                            aria-label="Edit task"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpenMenuTaskId(isMenuOpen ? null : task.id)}
                            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                            aria-label="More task actions"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}

                      {isMenuOpen && (
                        <div className="absolute right-5 top-12 z-20 w-44 rounded-xl border border-zinc-200 bg-white py-1 shadow-xl dark:border-white/10 dark:bg-[#1a1a20]">
                          {onStartFocus && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuTaskId(null);
                                onStartFocus(task.subjectId, task.chapterId);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                            >
                              <Play className="h-3.5 w-3.5" />
                              Start Focus
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              void db.tasks.update(task.id, { date: shiftDateKey(task.date, 1) });
                              setOpenMenuTaskId(null);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                          >
                            <Calendar className="h-3.5 w-3.5" />
                            Move to Next Day
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicateTask(task)}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Duplicate
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuTaskId(null);
                              setConfirmDeleteId(task.id);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* WEEK VIEW */}
      {plannerView === 'week' && (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-7">
          {weekDays.map((day) => {
            const isSelected = day.dateKey === selectedDate;
            const isToday = day.dateKey === todayKey;
            return (
              <div
                key={day.dateKey}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverDate !== day.dateKey) setDragOverDate(day.dateKey);
                }}
                onDragLeave={() => {
                  if (dragOverDate === day.dateKey) setDragOverDate(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleDropTaskOnDate(day.dateKey);
                }}
                onClick={() => {
                  setSelectedDate(day.dateKey);
                  setPlannerView('day');
                }}
                className={`cursor-pointer rounded-2xl border p-4 backdrop-blur-xl transition-colors ${
                  dragOverDate === day.dateKey
                    ? 'border-[#315EEA] bg-[#315EEA]/15 ring-2 ring-[#315EEA]/40'
                    : isSelected
                      ? 'accent-border accent-soft-bg'
                      : 'border-zinc-200/80 bg-white/82 hover:border-zinc-300 dark:border-white/[0.08] dark:bg-[#16161a]/82 dark:hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-500 dark:text-zinc-400">{day.label}</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      isToday ? 'accent-text' : 'text-zinc-900 dark:text-zinc-100'
                    }`}
                  >
                    {day.dayNum}
                  </span>
                </div>
                <p className="mt-2 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {formatDuration(day.actualSecs)} actual
                </p>
                <p className="font-mono text-[11px] text-zinc-400 tabular-nums dark:text-zinc-500">
                  {day.plannedMins}m planned
                </p>
                <div className="mt-3 space-y-1.5">
                  {day.tasks.slice(0, 4).map((t) => {
                    const subj = subjects.find((s) => s.id === t.subjectId);
                    const subjColor = getSubjectColor(subj, t.subjectId);
                    return (
                      <div
                        key={t.id}
                        draggable
                        onClick={(e) => e.stopPropagation()}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          setDragTaskId(t.id);
                        }}
                        onDragEnd={() => {
                          setDragTaskId(null);
                          setDragOverDate(null);
                        }}
                        className={`flex cursor-grab items-center gap-1.5 truncate rounded-lg px-2 py-1 text-[11px] font-medium ${
                          t.completed ? 'line-through opacity-55' : ''
                        }`}
                        style={{
                          backgroundColor: hexToRgba(subjColor, 0.14),
                          color: subjColor,
                        }}
                      >
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: subjColor }} />
                        <span className="truncate">
                          {t.startTime ? `${t.startTime} ` : ''}
                          {t.title}
                        </span>
                      </div>
                    );
                  })}
                  {day.tasks.length > 4 && (
                    <p className="text-[11px] font-medium text-zinc-500">+{day.tasks.length - 4} more</p>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* CALENDAR OVERVIEW */}
      {plannerView === 'calendar' && (
        <section className="surface-card p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-zinc-500" strokeWidth={1.75} />
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {new Date(calendarMonth.year, calendarMonth.month, 1).toLocaleDateString([], {
                  month: 'long',
                  year: 'numeric',
                })}
              </h2>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleMonthShift(-1)}
                className="btn-press rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => handleMonthShift(1)}
                className="btn-press rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
                aria-label="Next month"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-2">
            {calendarCells.map((cell, idx) =>
              !cell.dateKey ? (
                <div key={`empty_${idx}`} className="h-16" />
              ) : (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => {
                    setSelectedDate(cell.dateKey!);
                    setPlannerView('day');
                  }}
                  className={`flex h-16 flex-col items-start justify-between rounded-xl border p-2 text-left transition-colors ${
                    cell.dateKey === selectedDate
                      ? 'accent-border accent-soft-bg'
                      : cell.dateKey === todayKey
                        ? 'border-zinc-400 bg-zinc-50 dark:border-white/30 dark:bg-white/[0.05]'
                        : 'border-zinc-200/70 bg-transparent hover:bg-zinc-50 dark:border-white/[0.06] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="font-mono text-xs font-medium text-zinc-900 tabular-nums dark:text-zinc-100">
                    {cell.dayNum}
                  </span>
                  <div className="w-full space-y-0.5 text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
                    {cell.actualSecs > 0 && (
                      <p className="accent-text font-mono">{formatDuration(cell.actualSecs)}</p>
                    )}
                    {cell.tasksCount > 0 && (
                      <p>
                        {cell.tasksCount} {cell.tasksCount === 1 ? 'task' : 'tasks'}
                      </p>
                    )}
                  </div>
                </button>
              )
            )}
          </div>
        </section>
      )}

      {/* Edit Task Modal */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEditTask}
            className="surface-card modal-enter w-full max-w-md p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
                Edit Task
              </h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="btn-press rounded-lg p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs text-zinc-500 dark:text-zinc-400">Title</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-zinc-500 dark:text-zinc-400">Subject</label>
                  <select
                    value={editSubjectId}
                    onChange={(e) => {
                      setEditSubjectId(e.target.value);
                      setEditChapterId('');
                    }}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-zinc-500 dark:text-zinc-400">Chapter</label>
                  <select
                    value={editChapterId}
                    onChange={(e) => setEditChapterId(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  >
                    <option value="">Any chapter</option>
                    {editSubjectChapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-zinc-500 dark:text-zinc-400">Scheduled</label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-2.5 py-2 text-xs dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-500 dark:text-zinc-400">Start Time</label>
                  <input
                    type="time"
                    value={editStartTime}
                    onChange={(e) => setEditStartTime(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-2.5 py-2 text-xs dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-500 dark:text-zinc-400">Due Date</label>
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-2.5 py-2 text-xs dark:text-zinc-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-zinc-500 dark:text-zinc-400">Priority</label>
                  <select
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-zinc-500 dark:text-zinc-400">Planned (min)</label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    value={editPlanned}
                    onChange={(e) => setEditPlanned(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 font-mono text-sm tabular-nums dark:text-zinc-100"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-zinc-500 dark:text-zinc-400">Notes</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-xs dark:text-zinc-100"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press accent-bg rounded-xl px-4 py-2 text-xs font-medium text-white"
              >
                Save Task
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
