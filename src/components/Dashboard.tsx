import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  GraduationCap,
  History,
  Pause,
  Play,
  Plus,
  Timer,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePomodoro } from '../context/PomodoroContext';
import { useToast } from '../context/ToastContext';
import { db } from '../db/database';
import {
  calculateChapterProgress,
  formatClockSeconds,
  formatDateLabel,
  formatDuration,
  formatTime,
  getLocalDateKey,
} from '../lib/dateUtils';
import { computeCanonicalStudyStats } from '../lib/studyMetrics';
import {
  getSubjectColor,
  hexToRgba,
  StatusLabel,
  SubjectIconTile,
} from '../lib/subjectTheme';
import {
  type AppSettings,
  type Chapter,
  type ExamEvent,
  type NavRoute,
  type PlannerTask,
  type RevisionItem,
  type StudySession,
  type Subject,
} from '../types/study';
import { DataTable, type DataTableColumn } from './DataTable';
import { EnvironmentControls } from './EnvironmentControls';

interface DashboardProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  tasks: PlannerTask[];
  revisions: RevisionItem[];
  exams: ExamEvent[];
  todayTargetMinutes: number;
  onNavigate: (route: NavRoute, subjectId?: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onQuickAddTask?: () => void;
  audioActive?: boolean;
}

export const Dashboard: React.FC<DashboardProps> = ({
  settings,
  subjects,
  chapters,
  sessions,
  tasks,
  revisions,
  exams,
  todayTargetMinutes,
  onNavigate,
  onUpdateSettings,
  onQuickAddTask,
  audioActive = false,
}) => {
  const {
    timer,
    remainingMs,
    elapsedActiveMs,
    start,
    pause,
    resume,
    selectSubject,
    selectChapter,
    liveStudySessions,
    unsavedActiveSeconds,
  } = usePomodoro();
  const { notify } = useToast();
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [chapterSubjectFilter, setChapterSubjectFilter] = useState('all');

  useEffect(() => {
    setClockNow(new Date());
    const id = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = getLocalDateKey(clockNow);
  const isDark = settings.theme === 'dark';

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const stats = useMemo(
    () =>
      computeCanonicalStudyStats({
        sessions,
        liveSessions: liveStudySessions,
        subjects,
        chapters,
        tasks,
        todayKey,
        todayTargetMinutes,
        weeklyGoalMinutes: settings.weeklyGoalMinutes,
      }),
    [
      sessions,
      liveStudySessions,
      subjects,
      chapters,
      tasks,
      todayKey,
      todayTargetMinutes,
      settings.weeklyGoalMinutes,
    ]
  );

  const recentlyCompletedChapters = useMemo(() => {
    return chapters
      .filter((c) => c.status === 'completed')
      .sort((a, b) => (b.completedAt ?? b.updatedAt ?? 0) - (a.completedAt ?? a.updatedAt ?? 0))
      .slice(0, 3);
  }, [chapters]);

  const totalCompletedChapters = useMemo(
    () => chapters.filter((c) => c.status === 'completed').length,
    [chapters]
  );
  const overallSyllabusPct = chapters.length
    ? Math.round((totalCompletedChapters / chapters.length) * 100)
    : 0;

  const todayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.date === todayKey)
        .sort((a, b) => {
          if (a.startTime && b.startTime) return a.startTime.localeCompare(b.startTime);
          if (a.startTime) return -1;
          if (b.startTime) return 1;
          return a.createdAt - b.createdAt;
        }),
    [tasks, todayKey]
  );

  const pendingChapters = useMemo(() => {
    return chapters
      .filter((c) => c.status !== 'completed')
      .filter((c) => chapterSubjectFilter === 'all' || c.subjectId === chapterSubjectFilter);
  }, [chapters, chapterSubjectFilter]);

  const upcomingRevisions = useMemo(() => {
    return revisions
      .filter((r) => r.status === 'pending')
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
      .slice(0, 6);
  }, [revisions]);

  const overdueRevisionCount = useMemo(
    () => revisions.filter((r) => r.status === 'pending' && r.scheduledDate < todayKey).length,
    [revisions, todayKey]
  );

  const upcomingExams = useMemo(() => {
    const nowStart = new Date(todayKey + 'T00:00:00').getTime();
    return exams
      .filter((ex) => ex.date >= todayKey)
      .map((ex) => ({
        ...ex,
        daysLeft: Math.max(
          0,
          Math.round((new Date(ex.date + 'T00:00:00').getTime() - nowStart) / 86400000)
        ),
      }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 4);
  }, [exams, todayKey]);

  const clockDisplay = useMemo(() => {
    const timeParts = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).formatToParts(clockNow);
    const getPart = (type: Intl.DateTimeFormatPartTypes) =>
      timeParts.find((p) => p.type === type)?.value ?? '';
    const timeText = `${getPart('hour')}:${getPart('minute')}:${getPart('second')}`;
    const dayPeriod = getPart('dayPeriod').toUpperCase();

    const dateParts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).formatToParts(clockNow);
    const getDatePart = (type: Intl.DateTimeFormatPartTypes) =>
      dateParts.find((p) => p.type === type)?.value ?? '';
    const weekday = getDatePart('weekday');
    const fullDate = `${getDatePart('month')} ${getDatePart('day')}, ${getDatePart('year')}`;

    return { timeText, dayPeriod, weekday, fullDate };
  }, [clockNow]);

  const continueCandidate = useMemo(() => {
    if (timer.status === 'running' || timer.status === 'paused') {
      const subj = subjectMap.get(timer.lockedSubjectId) ?? subjects[0];
      const ch = timer.lockedChapterId ? chapters.find((c) => c.id === timer.lockedChapterId) : null;
      return {
        kind: 'timer' as const,
        status: timer.status,
        subject: subj,
        chapter: ch,
        subtitle:
          timer.status === 'running'
            ? 'Active session running — unsaved until completed or saved'
            : 'Session paused — unsaved active time preserved',
        pct: ch ? calculateChapterProgress(ch) : 0,
      };
    }

    if (stats.lastSavedSession) {
      const last = stats.lastSavedSession;
      const subj = subjectMap.get(last.subjectId);
      const ch = last.chapterId ? chapters.find((c) => c.id === last.chapterId) : null;
      if (ch && ch.status !== 'completed') {
        return {
          kind: 'session_chapter' as const,
          subject: subj,
          chapter: ch,
          lastSession: last,
          subtitle: `Last studied ${formatDateLabel(last.date)} · ${formatDuration(last.durationSeconds)} saved`,
          pct: calculateChapterProgress(ch),
        };
      }
      if (subj) {
        const nextIncomplete = chapters
          .filter((c) => c.subjectId === subj.id && c.status !== 'completed')
          .sort((a, b) => {
            if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
            if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
            return a.order - b.order;
          })[0];
        return {
          kind: 'session_subject' as const,
          subject: subj,
          chapter: nextIncomplete ?? null,
          lastSession: last,
          subtitle: `Last saved: ${formatDuration(last.durationSeconds)} on ${formatDateLabel(last.date)}`,
          pct: nextIncomplete ? calculateChapterProgress(nextIncomplete) : 0,
        };
      }
    }

    const inProg = [...chapters]
      .filter((c) => c.status === 'in_progress')
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
    if (inProg) {
      return {
        kind: 'chapter' as const,
        subject: subjectMap.get(inProg.subjectId),
        chapter: inProg,
        subtitle: `In progress · ${calculateChapterProgress(inProg)}% checklist complete`,
        pct: calculateChapterProgress(inProg),
      };
    }

    return null;
  }, [timer.status, timer.lockedSubjectId, timer.lockedChapterId, stats.lastSavedSession, chapters, subjectMap, subjects]);

  const heatmapPalette = [
    isDark ? 'rgba(255,255,255,0.07)' : '#e4e4e7',
    hexToRgba('#315EEA', 0.28),
    hexToRgba('#315EEA', 0.52),
    hexToRgba('#315EEA', 0.78),
    '#315EEA',
  ];

  const handleToggleTask = async (task: PlannerTask) => {
    const nextDone = !task.completed;
    await db.tasks.update(task.id, {
      completed: nextDone,
      completedAt: nextDone ? Date.now() : null,
    });
    notify({
      title: nextDone ? 'Schedule Block Completed' : 'Block Reopened',
      message: task.title,
      tone: nextDone ? 'success' : 'info',
      durationMs: 2800,
    });
  };

  const handleStartTaskFocus = (task: PlannerTask) => {
    if (timer.status === 'idle') {
      selectSubject(task.subjectId);
      selectChapter(task.chapterId);
      start();
      notify({
        title: 'Focus Session Started',
        message: task.title,
        tone: 'info',
        durationMs: 2800,
      });
    }
    onNavigate('focus');
  };

  const tooltipStyle = {
    backgroundColor: isDark ? 'rgba(18, 22, 31, 0.94)' : 'rgba(255, 255, 255, 0.96)',
    borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(228,228,231,0.9)',
    borderRadius: '12px',
    boxShadow: isDark
      ? '0 12px 30px -8px rgba(0,0,0,0.65)'
      : '0 10px 24px -6px rgba(15,23,42,0.12)',
    backdropFilter: 'blur(12px)',
    fontSize: '12px',
    padding: '8px 12px',
    color: isDark ? '#f4f4f5' : '#18181b',
  };

  // Timetable Table Columns
  const timetableColumns: DataTableColumn<PlannerTask>[] = [
    {
      key: 'time',
      label: 'Time Slot',
      sortable: true,
      sortValue: (t) => t.startTime || '99:99',
      render: (t) => (
        <span className="font-mono text-xs font-medium text-zinc-700 tabular-nums dark:text-zinc-300">
          {t.startTime || 'Flexible'}
        </span>
      ),
    },
    {
      key: 'subject',
      label: 'Subject',
      sortable: true,
      sortValue: (t) => subjectMap.get(t.subjectId)?.shortName ?? '',
      render: (t) => {
        const subj = subjectMap.get(t.subjectId);
        const color = getSubjectColor(subj, t.subjectId);
        return (
          <div className="flex items-center gap-2.5">
            <SubjectIconTile subject={subj} fallbackLabel={t.subjectId} size="sm" />
            <span className="text-xs font-semibold whitespace-nowrap" style={{ color }}>
              {subj?.shortName ?? 'General'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'title',
      label: 'Task / Topic',
      sortable: true,
      sortValue: (t) => t.title,
      render: (t) => (
        <div className="flex items-center gap-2.5 min-w-[180px]">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleTask(t);
            }}
            aria-label={t.completed ? `Mark ${t.title} incomplete` : `Mark ${t.title} complete`}
            className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors"
            style={{
              backgroundColor: t.completed ? '#159653' : 'transparent',
              borderColor: t.completed ? '#159653' : isDark ? 'rgba(255,255,255,0.28)' : '#a1a1aa',
            }}
          >
            {t.completed && <Check className="h-3 w-3 text-white" strokeWidth={2.2} />}
          </button>
          <span
            className={`text-sm font-medium ${
              t.completed
                ? 'line-through text-zinc-400 dark:text-zinc-500'
                : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {t.title}
          </span>
        </div>
      ),
    },
    {
      key: 'priority',
      label: 'Priority',
      sortable: true,
      sortValue: (t) => (t.priority === 'high' ? 3 : t.priority === 'medium' ? 2 : 1),
      render: (t) => (
        <StatusLabel
          label={t.priority === 'high' ? 'High' : t.priority === 'medium' ? 'Medium' : 'Low'}
          tone={t.priority === 'high' ? 'rose' : t.priority === 'medium' ? 'amber' : 'blue'}
        />
      ),
    },
    {
      key: 'duration',
      label: 'Duration',
      align: 'right',
      sortable: true,
      sortValue: (t) => t.plannedMinutes,
      render: (t) => (
        <span className="font-mono text-xs font-medium text-zinc-700 tabular-nums dark:text-zinc-300">
          {t.plannedMinutes} min
        </span>
      ),
    },
    {
      key: 'action',
      label: 'Action',
      align: 'right',
      render: (t) =>
        !t.completed ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleStartTaskFocus(t);
            }}
            className="btn-press inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90 whitespace-nowrap"
            style={{ backgroundColor: getSubjectColor(subjectMap.get(t.subjectId), t.subjectId) }}
          >
            <Play className="h-3 w-3" strokeWidth={1.75} />
            Focus
          </button>
        ) : (
          <StatusLabel label="Completed" tone="green" />
        ),
    },
  ];

  // Pending Chapters Table Columns
  const pendingChapterColumns: DataTableColumn<Chapter>[] = [
    {
      key: 'subject',
      label: 'Subject',
      sortable: true,
      sortValue: (c) => subjectMap.get(c.subjectId)?.shortName ?? '',
      render: (c) => {
        const subj = subjectMap.get(c.subjectId);
        const color = getSubjectColor(subj, c.subjectId);
        return (
          <div className="flex items-center gap-2.5">
            <SubjectIconTile subject={subj} fallbackLabel={c.subjectId} size="sm" />
            <span className="text-xs font-semibold whitespace-nowrap" style={{ color }}>
              {subj?.shortName ?? 'Subject'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'chapter',
      label: 'Chapter Name',
      sortable: true,
      sortValue: (c) => c.name,
      render: (c) => (
        <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
          {c.order}. {c.name}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      sortValue: (c) => (c.status === 'in_progress' ? 2 : 1),
      render: (c) => (
        <StatusLabel
          label={c.status === 'in_progress' ? 'In Progress' : 'Not Started'}
          tone={c.status === 'in_progress' ? 'amber' : 'neutral'}
        />
      ),
    },
    {
      key: 'milestones',
      label: 'Checklist',
      align: 'center',
      sortable: true,
      sortValue: (c) =>
        [c.ncertDone, c.notesDone, c.practiceDone, c.pyqDone, c.testDone].filter(Boolean).length,
      render: (c) => {
        const done = [c.ncertDone, c.notesDone, c.practiceDone, c.pyqDone, c.testDone].filter(
          Boolean
        ).length;
        return (
          <span className="font-mono text-xs text-zinc-700 tabular-nums dark:text-zinc-300">
            {done} / 5 tasks
          </span>
        );
      },
    },
    {
      key: 'progress',
      label: 'Progress',
      align: 'right',
      sortable: true,
      sortValue: (c) => calculateChapterProgress(c),
      render: (c) => {
        const pct = calculateChapterProgress(c);
        const color = getSubjectColor(subjectMap.get(c.subjectId), c.subjectId);
        return (
          <div className="ml-auto flex w-28 items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
              <div
                className="h-full rounded-full transition-[width]"
                style={{ width: `${pct}%`, backgroundColor: color }}
              />
            </div>
            <span className="w-8 text-right font-mono text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
              {pct}%
            </span>
          </div>
        );
      },
    },
  ];

  const hasLiveCredit = stats.todayLiveSeconds >= 1 || unsavedActiveSeconds >= 1;
  const kpiCards = [
    {
      label: 'Daily Study Progress',
      value: formatDuration(stats.todaySeconds),
      sub:
        stats.todayLiveSeconds >= 5
          ? `${stats.targetPct}% of ${formatDuration(todayTargetMinutes * 60)} · ${formatDuration(stats.todayLiveSeconds)} live`
          : `${stats.targetPct}% of ${formatDuration(todayTargetMinutes * 60)} goal · ${stats.todaySavedSessionsCount} saved`,
      color: '#315EEA',
      icon: Clock,
      progress: stats.targetPct,
    },
    {
      label: 'Total Study Duration',
      value: `${(stats.lifetimeSeconds / 3600).toFixed(1)} hrs`,
      sub: `${stats.streak} ${stats.streak === 1 ? 'day' : 'days'} streak · ${stats.totalSavedSessionsCount} saved${stats.liveTotalSeconds >= 5 ? ' (+live)' : ''}`,
      color: '#D97716',
      icon: Flame,
      progress: Math.min(100, stats.streak * 10),
    },
    {
      label: 'Weekly Study Duration',
      value: `${(stats.weekSeconds / 3600).toFixed(1)} hrs`,
      sub: `${stats.weeklyPct}% of ${(settings.weeklyGoalMinutes / 60).toFixed(0)}h week goal (Mon–Today)`,
      color: '#078C99',
      icon: TrendingUp,
      progress: stats.weeklyPct,
    },
    {
      label: 'Completed Sessions',
      value: String(stats.totalCompletedSessionsCount),
      sub: `${stats.todayCompletedSessionsCount} done today${stats.totalPartialSessionsCount > 0 ? ` · ${stats.totalPartialSessionsCount} partial` : ''}${stats.liveActiveSessionsCount > 0 ? ' · 1 active' : ''}`,
      color: '#8051C9',
      icon: CheckCircle2,
      progress: Math.min(100, (stats.todaySavedSessionsCount + stats.liveActiveSessionsCount) * 25),
    },
  ];

  type FixedDashboardSection =
    | 'clock'
    | 'kpis'
    | 'continue_schedule'
    | 'subjects_progress'
    | 'subject_distribution'
    | 'planned_heatmap'
    | 'pending_tasks'
    | 'pending_chapters'
    | 'upcoming_revisions'
    | 'recent_activity'
    | 'exam_countdown'
    | 'environment';

  const renderWidget = (id: FixedDashboardSection): React.ReactNode => {
    switch (id) {
      case 'clock': {
        const hasValidGoal = todayTargetMinutes > 0;
        const heroGoalPct = hasValidGoal ? stats.targetPct : 0;
        const heroRadius = 46;
        const heroCircumference = 2 * Math.PI * heroRadius;
        const heroDashOffset = heroCircumference * (1 - heroGoalPct / 100);
        const goalSeconds = hasValidGoal ? todayTargetMinutes * 60 : 0;
        const formatGoalLabel = (secs: number) => {
          const totalMins = Math.max(0, Math.floor(secs / 60));
          const h = Math.floor(totalMins / 60);
          const m = totalMins % 60;
          if (h > 0 && m > 0) return `${h}h ${m}m`;
          if (h > 0) return `${h}h`;
          return `${m}m`;
        };
        const remainingSecs = hasValidGoal ? Math.max(0, goalSeconds - stats.todaySeconds) : 0;
        const remainingText = formatGoalLabel(
          remainingSecs > 0 && remainingSecs < 60 ? 60 : remainingSecs
        );
        const goalText = formatGoalLabel(goalSeconds);

        return (
          <section
            key="clock"
            className="surface-card relative overflow-hidden dark:bg-[#050811]/82"
            style={
              isDark
                ? {
                    borderColor: 'rgba(148, 163, 184, 0.16)',
                    boxShadow:
                      'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 24px 56px -22px rgba(0, 0, 0, 0.85), 0 0 44px -26px rgba(49, 94, 234, 0.45)',
                  }
                : undefined
            }
          >
            {/* Continuous multi-colour spectrum top edge line */}
            <div
              aria-hidden="true"
              className="h-[3px] w-full"
              style={{
                background:
                  'linear-gradient(90deg, #3B82F6 0%, #06B6D4 14%, #10B981 29%, #EAB308 44%, #F97316 58%, #EF4444 71%, #EC4899 83%, #A855F7 92%, #3B82F6 100%)',
                boxShadow: isDark
                  ? '0 2px 18px rgba(59, 130, 246, 0.42), 0 1px 10px rgba(236, 72, 153, 0.22)'
                  : undefined,
              }}
            />

            {/* Soft deep ambient blue illumination behind ring & clock */}
            {isDark && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(36% 90% at 8% 50%, rgba(49, 94, 234, 0.16) 0%, transparent 72%), radial-gradient(34% 70% at 92% 40%, rgba(168, 85, 247, 0.1) 0%, transparent 74%)',
                }}
              />
            )}

            <div className="relative z-10 flex flex-col gap-5 px-5 py-5 sm:px-7 sm:py-6 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
              {/* LEFT + CENTRE: Daily Goal Ring + Date / Large Clock / Remaining Time */}
              <div className="flex min-w-0 flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-6">
                {/* LEFT: Animated Circular Daily Goal Progress Ring */}
                <div
                  className="relative flex h-[112px] w-[112px] shrink-0 items-center justify-center rounded-full bg-zinc-100/90 sm:h-[120px] sm:w-[120px] dark:bg-[#070d1c]/95"
                  style={
                    isDark
                      ? {
                          boxShadow:
                            '0 0 36px -8px rgba(49, 94, 234, 0.5), inset 0 0 24px rgba(6, 182, 212, 0.1)',
                        }
                      : undefined
                  }
                  role="img"
                  aria-label={`Daily goal progress: ${heroGoalPct}%`}
                >
                  <svg
                    viewBox="0 0 112 112"
                    className="h-full w-full -rotate-90 overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="heroDailyGoalGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#3B82F6" />
                        <stop offset="100%" stopColor="#22D3EE" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="56"
                      cy="56"
                      r={heroRadius}
                      fill="none"
                      stroke={isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.1)'}
                      strokeWidth="7.5"
                    />
                    {heroGoalPct > 0 && (
                      <circle
                        cx="56"
                        cy="56"
                        r={heroRadius}
                        fill="none"
                        stroke="url(#heroDailyGoalGrad)"
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={heroCircumference}
                        strokeDashoffset={heroDashOffset}
                        opacity={isDark ? 0.34 : 0.18}
                        style={{ filter: 'blur(4px)' }}
                        className="ring-smooth"
                      />
                    )}
                    <circle
                      cx="56"
                      cy="56"
                      r={heroRadius}
                      fill="none"
                      stroke="url(#heroDailyGoalGrad)"
                      strokeWidth="7.5"
                      strokeLinecap="round"
                      strokeDasharray={heroCircumference}
                      strokeDashoffset={heroDashOffset}
                      className="ring-smooth"
                    />
                  </svg>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-2xl font-bold leading-none text-zinc-900 tabular-nums sm:text-[26px] dark:text-white">
                      {heroGoalPct}%
                    </span>
                    <span className="mt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
                      DAILY GOAL
                    </span>
                  </div>
                </div>

                {/* CENTRE: Date/Academic Info + Very Large Live Digital Clock + Remaining Time */}
                <div className="min-w-0 text-center sm:text-left">
                  <p className="text-xs font-medium text-zinc-500 sm:text-[13px] dark:text-zinc-300/90">
                    {clockDisplay.weekday}, {clockDisplay.fullDate}
                    <span aria-hidden="true" className="mx-1.5 text-zinc-300 dark:text-zinc-600">
                      ·
                    </span>
                    <span className="text-zinc-600 dark:text-zinc-300">
                      {settings.academicYearLabel || 'CBSE Class 10 · 2026–27'}
                    </span>
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-0.5 sm:justify-start">
                    <span
                      aria-live="off"
                      className="font-mono text-4xl font-bold leading-none tracking-[0.03em] text-zinc-900 tabular-nums sm:text-[46px] 2xl:text-[56px] dark:text-white"
                      style={
                        isDark
                          ? { textShadow: '0 0 28px rgba(34, 211, 238, 0.18)' }
                          : undefined
                      }
                    >
                      {clockDisplay.timeText}
                    </span>
                    <span className="font-mono text-lg font-bold leading-none tracking-widest text-[#0284C7] sm:text-xl 2xl:text-2xl dark:text-cyan-400">
                      {clockDisplay.dayPeriod}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-zinc-500 tabular-nums sm:text-[13px] dark:text-zinc-400">
                    {!hasValidGoal ? (
                      'Set a daily study goal in Settings to track remaining time.'
                    ) : remainingSecs === 0 ? (
                      <span className="font-medium text-emerald-600 dark:text-emerald-400">
                        Daily goal of {goalText} reached! Excellent consistency today.
                      </span>
                    ) : (
                      <>
                        <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                          {remainingText}
                        </span>{' '}
                        remaining to reach your {goalText} daily goal.
                      </>
                    )}
                  </p>
                </div>
              </div>

              {/* RIGHT: Four Premium Action Buttons in Horizontal Arrangement */}
              <div className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4 xl:flex xl:w-auto xl:shrink-0 xl:flex-nowrap xl:items-center">
                {timer.status === 'running' ? (
                  <button
                    type="button"
                    onClick={pause}
                    className="btn-press inline-flex h-[44px] items-center justify-center gap-2 rounded-xl bg-[#D97716] px-4 text-[13px] font-semibold text-white shadow-[0_10px_24px_-10px_rgba(217,119,22,0.58)] transition-colors hover:bg-[#B45309] focus-visible:ring-2 focus-visible:ring-amber-400 whitespace-nowrap"
                  >
                    <Pause className="h-4 w-4 shrink-0" strokeWidth={2} />
                    Pause Timer
                  </button>
                ) : timer.status === 'paused' ? (
                  <button
                    type="button"
                    onClick={resume}
                    className="btn-press inline-flex h-[44px] items-center justify-center gap-2 rounded-xl bg-[#315EEA] px-4 text-[13px] font-semibold text-white shadow-[0_10px_26px_-10px_rgba(49,94,234,0.72)] transition-colors hover:bg-[#244BD1] focus-visible:ring-2 focus-visible:ring-blue-400 whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 shrink-0" strokeWidth={2} />
                    Resume Study
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      start();
                      onNavigate('focus');
                    }}
                    className="btn-press inline-flex h-[44px] items-center justify-center gap-2 rounded-xl bg-[#315EEA] px-4 text-[13px] font-semibold text-white shadow-[0_10px_26px_-10px_rgba(49,94,234,0.72)] transition-colors hover:bg-[#244BD1] focus-visible:ring-2 focus-visible:ring-blue-400 whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 shrink-0" strokeWidth={2} />
                    Start Focus Session
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => (onQuickAddTask ? onQuickAddTask() : onNavigate('planner'))}
                  className="btn-press inline-flex h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/12 px-3.5 text-[13px] font-semibold text-emerald-700 backdrop-blur-sm transition-colors hover:border-emerald-400/70 hover:bg-emerald-500/20 focus-visible:ring-2 focus-visible:ring-emerald-400 dark:bg-[#08261a]/75 dark:text-emerald-300 dark:hover:bg-[#0c3826]/85 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={2} />
                  Add Task
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('revisions')}
                  className="btn-press inline-flex h-[44px] items-center justify-center gap-2 rounded-xl border border-amber-500/45 bg-amber-500/12 px-3.5 text-[13px] font-semibold text-amber-800 backdrop-blur-sm transition-colors hover:border-amber-400/70 hover:bg-amber-500/20 focus-visible:ring-2 focus-visible:ring-amber-400 dark:bg-[#261a08]/75 dark:text-amber-300 dark:hover:bg-[#36250c]/85 whitespace-nowrap"
                >
                  <CalendarClock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.9} />
                  Revisions
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('analytics')}
                  className="btn-press inline-flex h-[44px] items-center justify-center gap-2 rounded-xl border border-violet-500/45 bg-violet-500/12 px-3.5 text-[13px] font-semibold text-violet-700 backdrop-blur-sm transition-colors hover:border-violet-400/70 hover:bg-violet-500/20 focus-visible:ring-2 focus-visible:ring-violet-400 dark:bg-[#1c102e]/75 dark:text-violet-300 dark:hover:bg-[#281842]/85 whitespace-nowrap"
                >
                  <BarChart3 className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" strokeWidth={1.9} />
                  Analytics
                </button>
              </div>
            </div>
          </section>
        );
      }

      case 'kpis':
        return (
          <section key="kpis" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpiCards.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  className="surface-card card-interactive relative overflow-hidden"
                  style={{
                    borderColor: isDark ? hexToRgba(card.color, 0.24) : undefined,
                    boxShadow: isDark
                      ? `inset 0 1px 0 rgba(255,255,255,0.08), 0 18px 40px -20px rgba(0,0,0,0.75), 0 0 32px -20px ${hexToRgba(card.color, 0.6)}`
                      : undefined,
                  }}
                >
                  <div
                    className="h-1 w-full"
                    style={{
                      background: `linear-gradient(90deg, ${card.color} 0%, ${hexToRgba(card.color, 0.65)} 100%)`,
                      boxShadow: isDark ? `0 2px 14px ${hexToRgba(card.color, 0.55)}` : undefined,
                    }}
                  />
                  {isDark && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background: `radial-gradient(65% 65% at 92% 10%, ${hexToRgba(card.color, 0.14)} 0%, transparent 72%)`,
                      }}
                    />
                  )}
                  <div className="relative z-10 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-300/80">
                          {card.label}
                        </p>
                        <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-zinc-900 tabular-nums dark:text-white">
                          {card.value}
                        </p>
                      </div>
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                        style={{
                          backgroundColor: hexToRgba(card.color, isDark ? 0.18 : 0.12),
                          borderColor: hexToRgba(card.color, 0.34),
                          color: card.color,
                          boxShadow: isDark ? `0 0 18px -6px ${hexToRgba(card.color, 0.65)}` : undefined,
                        }}
                      >
                        <Icon className="h-5 w-5" strokeWidth={1.75} />
                      </span>
                    </div>
                    <div className="mt-4">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.1]">
                        <div
                          className="progress-smooth h-full rounded-full"
                          style={{
                            width: `${Math.max(card.progress > 0 ? 3 : 0, card.progress)}%`,
                            backgroundColor: card.color,
                            boxShadow: isDark ? `0 0 10px ${hexToRgba(card.color, 0.6)}` : undefined,
                          }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                        {card.sub}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        );

      case 'continue_schedule':
        return (
          <section key="continue_schedule" className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* Continue Where You Left Off */}
        <div
          className="surface-card relative flex flex-col overflow-hidden lg:col-span-5"
          style={
            isDark
              ? {
                  borderColor: hexToRgba('#315EEA', 0.24),
                  boxShadow:
                    'inset 0 1px 0 rgba(255,255,255,0.08), 0 18px 42px -20px rgba(0,0,0,0.75), 0 0 36px -24px rgba(49,94,234,0.55)',
                }
              : undefined
          }
        >
          <div
            className="h-1 w-full bg-[#315EEA]"
            style={isDark ? { boxShadow: '0 2px 14px rgba(49,94,234,0.55)' } : undefined}
          />
          {isDark && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(65% 55% at 12% 0%, rgba(49,94,234,0.12) 0%, transparent 72%)',
              }}
            />
          )}
          <div className="relative z-10 flex flex-1 flex-col justify-between p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-zinc-900 dark:text-white">
                  <BookOpen className="h-4.5 w-4.5 text-[#315EEA]" strokeWidth={1.75} />
                  Continue Where You Left Off
                </h2>
                {continueCandidate?.kind === 'timer' && (
                  <StatusLabel
                    label={continueCandidate.status === 'running' ? 'Active' : 'Paused'}
                    tone={continueCandidate.status === 'running' ? 'blue' : 'amber'}
                  />
                )}
              </div>

              {!continueCandidate ? (
                <div className="mt-5 flex flex-col items-start gap-2 rounded-xl border border-dashed border-zinc-300/80 p-4 dark:border-white/[0.12]">
                  <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                    Ready for your first study block
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Start a Focus Room session or mark a chapter In Progress to resume instantly from here.
                  </p>
                </div>
              ) : (
                <div
                  className="mt-4 rounded-xl border p-4"
                  style={{
                    borderColor: hexToRgba(getSubjectColor(continueCandidate.subject), 0.28),
                    backgroundColor: hexToRgba(getSubjectColor(continueCandidate.subject), isDark ? 0.1 : 0.055),
                  }}
                >
                  <div className="flex items-start gap-3">
                    <SubjectIconTile subject={continueCandidate.subject} size="md" />
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: getSubjectColor(continueCandidate.subject) }}
                      >
                        {continueCandidate.subject?.shortName ?? 'Subject'}
                      </p>
                      <p className="mt-0.5 truncate font-display text-base font-bold text-zinc-900 dark:text-white">
                        {continueCandidate.chapter?.name ?? `${continueCandidate.subject?.shortName ?? 'Study'} Practice`}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                        {continueCandidate.subtitle}
                      </p>
                    </div>
                  </div>
                  {continueCandidate.chapter && (
                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span>Chapter checklist progress</span>
                        <span className="font-mono font-bold tabular-nums" style={{ color: getSubjectColor(continueCandidate.subject) }}>
                          {continueCandidate.pct}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/10">
                        <div
                          className="progress-smooth h-full rounded-full"
                          style={{
                            width: `${continueCandidate.pct}%`,
                            backgroundColor: getSubjectColor(continueCandidate.subject),
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {continueCandidate?.kind === 'timer' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (continueCandidate.status === 'paused') resume();
                    onNavigate('focus');
                  }}
                  className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#244BD1]"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {continueCandidate.status === 'paused' ? 'Resume Timer' : 'Open Focus Room'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (continueCandidate?.subject) {
                      selectSubject(continueCandidate.subject.id);
                      selectChapter(continueCandidate.chapter?.id ?? null);
                    }
                    onNavigate('focus');
                  }}
                  className="btn-press inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: continueCandidate?.subject
                      ? getSubjectColor(continueCandidate.subject)
                      : '#315EEA',
                  }}
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {continueCandidate ? 'Continue Studying' : 'Start Focus Session'}
                </button>
              )}
              {continueCandidate?.subject && (
                <button
                  type="button"
                  onClick={() => onNavigate('subjects', continueCandidate.subject!.id)}
                  className="btn-press rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200"
                >
                  Open Chapters
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Today's Schedule Panel */}
        <div
          className="surface-card relative flex flex-col overflow-hidden lg:col-span-7"
          style={
            isDark
              ? {
                  borderColor: hexToRgba('#159653', 0.24),
                  boxShadow:
                    'inset 0 1px 0 rgba(255,255,255,0.08), 0 18px 42px -20px rgba(0,0,0,0.75), 0 0 36px -24px rgba(21,150,83,0.5)',
                }
              : undefined
          }
        >
          <div
            className="h-1 w-full bg-[#159653]"
            style={isDark ? { boxShadow: '0 2px 14px rgba(21,150,83,0.55)' } : undefined}
          />
          {isDark && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(60% 55% at 88% 0%, rgba(21,150,83,0.12) 0%, transparent 72%)',
              }}
            />
          )}
          <div className="relative z-10 flex flex-1 flex-col p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-zinc-900 dark:text-white">
                  <CalendarCheck className="h-4.5 w-4.5 text-[#159653]" strokeWidth={1.75} />
                  Today&apos;s Schedule
                </h2>
                <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {todayTasks.filter((t) => t.completed).length}/{todayTasks.length} completed ·{' '}
                  {formatDuration(todayTasks.reduce((a, t) => a + t.plannedMinutes, 0) * 60)} planned today
                </p>
              </div>
              <div className="flex items-center gap-2">
                {onQuickAddTask && (
                  <button
                    type="button"
                    onClick={onQuickAddTask}
                    className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#159653] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:opacity-90"
                  >
                    <Plus className="h-3 w-3" strokeWidth={1.75} />
                    Add Block
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('planner')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#159653] hover:underline whitespace-nowrap"
                >
                  Planner
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {todayTasks.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300/80 py-8 text-center dark:border-white/[0.12]">
                <CalendarCheck className="h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                <p className="mt-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  No blocks scheduled for today yet
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Add a study block or open the planner to organize your day.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {todayTasks.slice(0, 5).map((task) => {
                  const subj = subjectMap.get(task.subjectId);
                  const color = getSubjectColor(subj, task.subjectId);
                  const isNext = !task.completed && todayTasks.find((x) => !x.completed)?.id === task.id;
                  return (
                    <li
                      key={task.id}
                      className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors hover:bg-zinc-50/80 dark:hover:bg-white/[0.03]"
                      style={{
                        borderColor: isNext
                          ? hexToRgba(color, 0.55)
                          : isDark
                            ? 'rgba(255,255,255,0.07)'
                            : 'rgba(228,228,231,0.9)',
                        backgroundColor: isNext ? hexToRgba(color, isDark ? 0.08 : 0.04) : undefined,
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="h-7 w-1 shrink-0 rounded-full"
                          style={{ backgroundColor: task.completed ? '#159653' : color }}
                        />
                        <button
                          type="button"
                          onClick={() => void handleToggleTask(task)}
                          aria-label={task.completed ? `Reopen ${task.title}` : `Complete ${task.title}`}
                          className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors"
                          style={{
                            backgroundColor: task.completed ? '#159653' : 'transparent',
                            borderColor: task.completed ? '#159653' : isDark ? 'rgba(255,255,255,0.28)' : '#a1a1aa',
                          }}
                        >
                          {task.completed && <Check className="h-3 w-3 text-white" strokeWidth={2.2} />}
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-semibold text-zinc-500 tabular-nums dark:text-zinc-400">
                              {task.startTime || 'Flex'}
                            </span>
                            {isNext && <StatusLabel label="Next Up" tone="blue" />}
                          </div>
                          <p
                            className={`truncate text-xs font-semibold ${
                              task.completed
                                ? 'line-through text-zinc-400 dark:text-zinc-500'
                                : 'text-zinc-900 dark:text-zinc-100'
                            }`}
                          >
                            {task.title}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[11px] font-medium text-zinc-500 tabular-nums dark:text-zinc-400">
                          {task.plannedMinutes}m
                        </span>
                        {!task.completed && (
                          <button
                            type="button"
                            onClick={() => handleStartTaskFocus(task)}
                            aria-label={`Focus on ${task.title}`}
                            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-white transition-opacity hover:opacity-90"
                            style={{ backgroundColor: color }}
                          >
                            <Play className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
                {todayTasks.length > 5 && (
                  <li className="pt-1 text-right">
                    <button
                      type="button"
                      onClick={() => onNavigate('planner')}
                      className="text-[11px] font-semibold text-[#159653] hover:underline"
                    >
                      +{todayTasks.length - 5} more in full timetable →
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
        </section>
        );

      case 'subjects_progress':
        return (
          <section
            key="subjects_progress"
            className="surface-card relative overflow-hidden"
          >
            <div
              className="h-px w-full"
              style={{
                background:
                  'linear-gradient(90deg, rgba(49,94,234,0.85) 0%, rgba(6,182,212,0.6) 45%, rgba(128,81,201,0.4) 80%, transparent 100%)',
              }}
            />
            {isDark && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(50% 45% at 6% 0%, rgba(49,94,234,0.11) 0%, transparent 72%), radial-gradient(40% 45% at 94% 0%, rgba(6,182,212,0.08) 0%, transparent 72%)',
                }}
              />
            )}
            <div className="relative z-10 p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                  Subject-Wise Progress
                </h2>
                <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {totalCompletedChapters}/{chapters.length} chapters completed ({overallSyllabusPct}%) · real-time study tracking across CBSE Class 10
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('subjects')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#315EEA] hover:underline whitespace-nowrap"
              >
                Manage All Subjects
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stats.subjectSummaries.map((card) => (
            <button
              key={card.subject.id}
              type="button"
              onClick={() => onNavigate('subjects', card.subject.id)}
              className="card-interactive group overflow-hidden rounded-xl border text-left backdrop-blur-sm"
              style={{
                borderColor: hexToRgba(card.color, isDark ? 0.3 : 0.26),
                background: isDark
                  ? `linear-gradient(180deg, ${hexToRgba(card.color, 0.13)} 0%, rgba(8, 12, 22, 0.52) 100%)`
                  : hexToRgba(card.color, 0.055),
                boxShadow: isDark
                  ? `inset 0 1px 0 rgba(255,255,255,0.08), 0 12px 28px -18px rgba(0,0,0,0.8)`
                  : undefined,
              }}
            >
              <div
                className="h-1 w-full"
                style={{
                  backgroundColor: card.color,
                  boxShadow: isDark ? `0 2px 12px ${hexToRgba(card.color, 0.55)}` : undefined,
                }}
              />
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <SubjectIconTile subject={card.subject} size="md" />
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-bold text-zinc-900 dark:text-white">
                        {card.subject.shortName}
                      </p>
                      <p className="text-xs text-zinc-600 tabular-nums dark:text-zinc-300">
                        Code {card.subject.code} · {formatDuration(card.totalSeconds)}
                      </p>
                    </div>
                  </div>
                  <span
                    className="font-mono text-xl font-bold tabular-nums"
                    style={{ color: card.color }}
                  >
                    {card.avgPct}%
                  </span>
                </div>

                <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/10">
                  <div
                    className="progress-smooth h-full rounded-full"
                    style={{
                      width: `${card.avgPct}%`,
                      backgroundColor: card.color,
                      boxShadow: isDark ? `0 0 10px ${hexToRgba(card.color, 0.55)}` : undefined,
                    }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-xs text-zinc-600 tabular-nums dark:text-zinc-300">
                  <span>
                    {card.completedCount}/{card.chapterCount} done · {card.inProgressCount} active
                  </span>
                  <span className="font-semibold group-hover:underline" style={{ color: card.color }}>
                    Open →
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>

        {recentlyCompletedChapters.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-200/70 pt-3 text-xs dark:border-white/[0.07]">
            <span className="font-semibold text-zinc-500 dark:text-zinc-400">
              Recently completed:
            </span>
            {recentlyCompletedChapters.map((ch) => {
              const subj = subjectMap.get(ch.subjectId);
              const color = getSubjectColor(subj, ch.subjectId);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onNavigate('subjects', ch.subjectId)}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium hover:opacity-90"
                  style={{
                    borderColor: hexToRgba(color, 0.35),
                    backgroundColor: hexToRgba(color, 0.08),
                    color: isDark ? '#e4e4e7' : '#27272a',
                  }}
                >
                  <CheckCircle2 className="h-3 w-3 shrink-0" style={{ color }} />
                  <span className="truncate max-w-[180px]">{ch.name}</span>
                </button>
              );
            })}
          </div>
        )}
            </div>
          </section>
        );

      case 'subject_distribution':
        return (
          <section key="subject_distribution" className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
          <div className="surface-card relative flex flex-col overflow-hidden p-6 lg:col-span-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px"
              style={{
                background: 'linear-gradient(90deg, rgba(49,94,234,0.85), rgba(7,140,153,0.45), transparent)',
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                  Weekly Study Analytics
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Actual daily study hours over the last 7 days vs daily target
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#315EEA] hover:underline whitespace-nowrap"
              >
                Full Analytics
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-5 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.weekTrend} margin={{ top: 10, right: 12, left: -14, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    unit="h"
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(49,94,234,0.06)' }}
                    contentStyle={tooltipStyle}
                    formatter={(val) => [`${val} hrs`, 'Recorded Study']}
                  />
                  <ReferenceLine
                    y={Number((todayTargetMinutes / 60).toFixed(2))}
                    stroke="#D97716"
                    strokeDasharray="5 5"
                    label={{
                      value: `Goal ${(todayTargetMinutes / 60).toFixed(1)}h`,
                      position: 'insideTopRight',
                      fill: '#D97716',
                      fontSize: 11,
                    }}
                  />
                  <Bar
                    dataKey="hours"
                    radius={[8, 8, 0, 0]}
                    maxBarSize={48}
                    isAnimationActive={!settings.reducedMotion}
                  >
                    {stats.weekTrend.map((entry) => (
                      <Cell key={entry.date} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-zinc-600 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#315EEA]" />
                Today
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#078C99]" />
                Previous Days
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-[#D97716]" />
                Daily Goal ({(todayTargetMinutes / 60).toFixed(1)}h)
              </span>
            </div>
          </div>

          <div className="surface-card relative flex flex-col overflow-hidden p-6 lg:col-span-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px"
              style={{
                background: 'linear-gradient(90deg, rgba(7,140,153,0.85), rgba(128,81,201,0.5), transparent)',
              }}
            />
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
              Subject Time Share
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Distribution of all saved focus time
            </p>

            {stats.donutData.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
                <Timer className="h-10 w-10 text-zinc-300 dark:text-zinc-600" strokeWidth={1.75} />
                <p className="mt-3 text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  No study sessions recorded yet
                </p>
                <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
                  Complete a Focus Room session or log study hours to populate this chart with real data.
                </p>
              </div>
            ) : (
              <div className="mt-3 flex flex-1 flex-col justify-between">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.donutData}
                        dataKey="seconds"
                        nameKey="name"
                        innerRadius={58}
                        outerRadius={90}
                        paddingAngle={3}
                        stroke="transparent"
                        isAnimationActive={!settings.reducedMotion}
                      >
                        {stats.donutData.map((entry) => (
                          <Cell key={entry.subjectId} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(val) => [formatDuration(Number(val)), 'Study Time']}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {stats.donutData.map((item) => (
                    <div
                      key={item.subjectId}
                      className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs"
                      style={{ backgroundColor: hexToRgba(item.color, 0.1) }}
                    >
                      <span className="flex items-center gap-2 font-medium text-zinc-800 dark:text-zinc-200 truncate">
                        <span
                          className="h-2.5 w-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: item.color }}>
                        {item.pct}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
        );

      case 'planned_heatmap':
        return (
          <section key="planned_heatmap" className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <div className="surface-card relative flex flex-col overflow-hidden p-6 lg:col-span-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px"
            style={{
              background: 'linear-gradient(90deg, rgba(49,94,234,0.8), rgba(56,189,248,0.4), transparent)',
            }}
          />
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                Planned vs Actual Study Duration
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Last 7 days timetable plan compared against saved study sessions
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <span className="rounded-lg bg-zinc-100 px-2.5 py-1 font-mono font-semibold text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-300">
                Plan {formatDuration(stats.plannedTotal7dMinutes * 60)}
              </span>
              <span
                className="rounded-lg px-2.5 py-1 font-mono font-semibold"
                style={{ backgroundColor: hexToRgba('#315EEA', 0.14), color: '#315EEA' }}
              >
                Actual {formatDuration(stats.actualTotal7dMinutes * 60)}
              </span>
              {stats.plannedTotal7dMinutes > 0 && (
                <StatusLabel
                  label={`${stats.adherence7dPct}% met`}
                  tone={stats.adherence7dPct >= 85 ? 'green' : stats.adherence7dPct >= 50 ? 'amber' : 'rose'}
                />
              )}
            </div>
          </div>

          <div className="mt-4 h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={stats.plannedVsActual7d}
                margin={{ top: 10, right: 12, left: -14, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  unit="h"
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(49,94,234,0.06)' }}
                  contentStyle={tooltipStyle}
                  formatter={(value, name) => [`${value} hrs`, String(name)]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                <Bar
                  dataKey="plannedHours"
                  name="Planned Hours"
                  fill={isDark ? '#64748b' : '#94a3b8'}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                  isAnimationActive={!settings.reducedMotion}
                />
                <Bar
                  dataKey="actualHours"
                  name="Actual Saved"
                  fill="#315EEA"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                  isAnimationActive={!settings.reducedMotion}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Small Weekly Study Activity Heatmap (4 weeks Mon–Sun) */}
        <div className="surface-card relative flex flex-col justify-between overflow-hidden p-6 lg:col-span-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px"
            style={{
              background: 'linear-gradient(90deg, rgba(21,150,83,0.8), rgba(49,94,234,0.45), transparent)',
            }}
          />
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                  Weekly Activity Heatmap
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  4-week consistency grid (Mon–Sun)
                </p>
              </div>
              <div className="flex items-center gap-1 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                <span>Less</span>
                {heatmapPalette.map((bg, i) => (
                  <span key={i} className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: bg }} />
                ))}
                <span>More</span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-7 gap-1.5 text-center">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <span key={d} className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  {d}
                </span>
              ))}
              {stats.miniHeatmap28d.map((cell) => {
                const isFuture = cell.dateKey > todayKey;
                return (
                  <div
                    key={cell.dateKey}
                    title={
                      isFuture
                        ? `${cell.dateKey}: upcoming`
                        : `${cell.dateKey}: ${formatDuration(cell.seconds)} (${cell.minutes}m)`
                    }
                    className={`flex aspect-square items-center justify-center rounded-lg font-mono text-[11px] font-medium tabular-nums transition-transform hover:scale-105 ${
                      cell.isToday ? 'ring-2 ring-[#315EEA] ring-offset-1 dark:ring-offset-[#101319]' : ''
                    } ${isFuture ? 'opacity-25' : ''}`}
                    style={{
                      backgroundColor: isFuture
                        ? isDark
                          ? 'rgba(255,255,255,0.04)'
                          : '#f4f4f5'
                        : heatmapPalette[cell.level],
                      color:
                        !isFuture && cell.level >= 3
                          ? '#ffffff'
                          : isDark
                            ? '#cbd5e1'
                            : '#52525b',
                    }}
                  >
                    {cell.dayNum}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-3 text-xs text-zinc-600 tabular-nums dark:border-white/[0.07] dark:text-zinc-400">
            <span>
              Streak: <strong className="text-[#159653]">{stats.streak}d</strong>
            </span>
            <span>
              Rolling 7d: <strong className="text-[#315EEA]">{formatDuration(stats.rolling7dSeconds)}</strong>
            </span>
            <span>
              Active days:{' '}
              <strong className="text-zinc-900 dark:text-zinc-100">
                {stats.miniHeatmap28d.filter((c) => c.dateKey <= todayKey && c.seconds >= 60).length}/28
              </strong>
            </span>
          </div>
        </div>
        </section>
        );

      case 'pending_tasks':
        return (
          <section
            key="pending_tasks"
            className="surface-card relative overflow-hidden p-6"
          >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px"
            style={{
              background: 'linear-gradient(90deg, rgba(49,94,234,0.85), rgba(34,211,238,0.4), transparent)',
            }}
          />
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-900 dark:text-white">
                <CalendarCheck className="h-5 w-5 text-[#315EEA]" strokeWidth={1.75} />
                Today&apos;s Timetable
              </h2>
              <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                {todayTasks.filter((t) => !t.completed).length} pending ·{' '}
                {todayTasks.filter((t) => t.completed).length} completed · sortable and searchable
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onQuickAddTask && (
                <button
                  type="button"
                  onClick={onQuickAddTask}
                  className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#315EEA] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#244BD1]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Add Block
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('planner')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#315EEA] hover:underline whitespace-nowrap"
              >
                Open Planner
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <DataTable
            rows={todayTasks}
            columns={timetableColumns}
            rowKey={(t) => t.id}
            searchPlaceholder="Search today's timetable..."
            searchFn={(t, q) => {
              const subj = subjectMap.get(t.subjectId)?.name ?? '';
              return `${t.title} ${subj} ${t.priority} ${t.startTime ?? ''}`.toLowerCase().includes(q);
            }}
            initialSortKey="time"
            initialSortDir="asc"
            defaultPageSize={8}
            emptyTitle="No timetable blocks scheduled for today"
            emptyDescription="Add a quick task or open the Study Planner to build a non-overlapping schedule."
            emptyAction={
              <button
                type="button"
                onClick={() => onNavigate('planner')}
                className="btn-press rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#244BD1]"
              >
                Build Today&apos;s Plan
              </button>
            }
          />
        </section>
        );

      case 'pending_chapters':
        return (
          <section
            key="pending_chapters"
            className="surface-card relative overflow-hidden p-6"
          >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
          style={{
            background: 'linear-gradient(90deg, rgba(21,150,83,0.85), rgba(7,140,153,0.4), transparent)',
          }}
        />
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
              Pending Chapters
            </h2>
            <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              {chapters.filter((c) => c.status !== 'completed').length} incomplete chapters across all subjects
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('subjects')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#159653] hover:underline whitespace-nowrap"
          >
            Open Chapter Manager
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <DataTable
          rows={pendingChapters}
          columns={pendingChapterColumns}
          rowKey={(c) => c.id}
          searchPlaceholder="Search pending chapters..."
          searchFn={(c, q) => {
            const subj = subjectMap.get(c.subjectId)?.name ?? '';
            return `${c.name} ${subj} ${c.status}`.toLowerCase().includes(q);
          }}
          filters={
            <select
              value={chapterSubjectFilter}
              onChange={(e) => setChapterSubjectFilter(e.target.value)}
              aria-label="Filter pending chapters by subject"
              className="input-control rounded-xl px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200"
            >
              <option value="all">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName}
                </option>
              ))}
            </select>
          }
          initialSortKey="progress"
          initialSortDir="desc"
          defaultPageSize={8}
          onRowClick={(c) => onNavigate('subjects', c.subjectId)}
          emptyTitle="All chapters completed"
          emptyDescription="Every chapter in this filter is marked completed."
        />
        </section>
        );

      case 'upcoming_revisions':
        return (
          <div
            key="upcoming_revisions"
            className="surface-card relative flex flex-col overflow-hidden p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px"
              style={{
                background: 'linear-gradient(90deg, rgba(217,119,22,0.88), rgba(245,158,11,0.35), transparent)',
              }}
            />
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-900 dark:text-white">
                  <CalendarClock className="h-5 w-5 text-[#D97716]" strokeWidth={1.75} />
                  Upcoming Revisions
                </h2>
                <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {overdueRevisionCount > 0 ? `${overdueRevisionCount} overdue · ` : ''}
                  {upcomingRevisions.length} scheduled
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('revisions')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97716] hover:underline whitespace-nowrap"
              >
                Revision Centre
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            {upcomingRevisions.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No revision reminders scheduled yet.
              </div>
            ) : (
              <ul className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
                {upcomingRevisions.map((rev) => {
                  const subj = subjectMap.get(rev.subjectId);
                  const ch = chapters.find((c) => c.id === rev.chapterId);
                  const isOverdue = rev.scheduledDate < todayKey;
                  return (
                    <li key={rev.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <SubjectIconTile subject={subj} fallbackLabel={rev.subjectId} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            {ch?.name ?? 'Chapter'}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            {subj?.shortName ?? 'Subject'} · every {rev.intervalDays}d
                          </p>
                        </div>
                      </div>
                      <StatusLabel
                        label={isOverdue ? `Overdue · ${rev.scheduledDate}` : formatDateLabel(rev.scheduledDate)}
                        tone={isOverdue ? 'rose' : 'amber'}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );

      case 'recent_activity':
        return (
          <div
            key="recent_activity"
            className="surface-card relative flex flex-col overflow-hidden p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px"
              style={{
                background: 'linear-gradient(90deg, rgba(128,81,201,0.88), rgba(168,85,247,0.35), transparent)',
              }}
            />
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-900 dark:text-white">
                  <History className="h-5 w-5 text-[#8051C9]" strokeWidth={1.75} />
                  Recent Study Activity
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Latest saved study sessions
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#8051C9] hover:underline whitespace-nowrap"
              >
                Full History
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            {stats.recentSessions.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Start a session in the Focus Room to see your study log here.
              </div>
            ) : (
              <ul className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
                {stats.recentSessions.map((sess) => {
                  const subj = subjectMap.get(sess.subjectId);
                  const color = getSubjectColor(subj, sess.subjectId);
                  return (
                    <li key={sess.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <SubjectIconTile subject={subj} fallbackLabel={sess.subjectId} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            {subj?.shortName ?? sess.subjectName}
                            {sess.chapterName ? ` · ${sess.chapterName}` : ''}
                          </p>
                          <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                            {formatDateLabel(sess.date)} · {formatTime(sess.endTimestamp, settings.clockFormat)} ·{' '}
                            {sess.sessionType}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className="font-mono text-sm font-bold tabular-nums"
                          style={{ color }}
                        >
                          {formatDuration(sess.durationSeconds)}
                        </span>
                        <StatusLabel
                          label={
                            sess.completionStatus === 'completed'
                              ? 'Completed'
                              : sess.completionStatus === 'partial'
                                ? 'Saved'
                                : 'Interrupted'
                          }
                          tone={
                            sess.completionStatus === 'completed'
                              ? 'green'
                              : sess.completionStatus === 'partial'
                                ? 'amber'
                                : 'rose'
                          }
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );

      case 'exam_countdown':
        return (
          <section
            key="exam_countdown"
            className="surface-card relative overflow-hidden p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px"
              style={{
                background: 'linear-gradient(90deg, rgba(193,61,124,0.88), rgba(168,85,247,0.45), transparent)',
              }}
            />
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-900 dark:text-white">
                <GraduationCap className="h-5 w-5 text-[#C13D7C]" strokeWidth={1.75} />
                Exam Countdown
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('exams')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#C13D7C] hover:underline whitespace-nowrap"
              >
                Manage Exams
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
            {upcomingExams.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                No upcoming exams scheduled yet. Add unit tests, pre-boards, or CBSE board dates to track countdowns.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {upcomingExams.map((ex) => {
                  const subj = ex.subjectId ? subjectMap.get(ex.subjectId) : undefined;
                  const color = ex.daysLeft <= 7 ? '#DC2626' : getSubjectColor(subj, ex.subjectId ?? 'pink');
                  return (
                    <div
                      key={ex.id}
                      className="card-interactive overflow-hidden rounded-xl border backdrop-blur-sm"
                      style={{
                        borderColor: hexToRgba(color, isDark ? 0.3 : 0.26),
                        background: isDark
                          ? `linear-gradient(180deg, ${hexToRgba(color, 0.14)} 0%, rgba(8, 12, 22, 0.54) 100%)`
                          : hexToRgba(color, 0.06),
                        boxShadow: isDark
                          ? `inset 0 1px 0 rgba(255,255,255,0.08), 0 12px 28px -18px rgba(0,0,0,0.8)`
                          : undefined,
                      }}
                    >
                      <div
                        className="h-1 w-full"
                        style={{
                          backgroundColor: color,
                          boxShadow: isDark ? `0 2px 12px ${hexToRgba(color, 0.55)}` : undefined,
                        }}
                      />
                      <div className="p-4">
                        <p className="truncate text-sm font-bold text-zinc-900 dark:text-white">
                          {ex.title}
                        </p>
                        <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                          {subj?.shortName ?? 'General'} · {ex.date}
                        </p>
                        <p className="mt-2 font-mono text-2xl font-bold tabular-nums" style={{ color }}>
                          {ex.daysLeft === 0 ? 'Today' : `${ex.daysLeft}d left`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );

      case 'environment':
        return (
          <EnvironmentControls
            key="environment"
            compact
            settings={audioActive ? settings : { ...settings, environmentSoundEnabled: false }}
            onUpdateSettings={onUpdateSettings}
            onOpenSettings={() => onNavigate('settings')}
          />
        );
    }
  };

  return (
    <div className="space-y-6">
      {hasLiveCredit && (
        <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          <StatusLabel
            label={`Live Session Active · +${formatDuration(unsavedActiveSeconds)}`}
            tone="blue"
          />
        </div>
      )}

      {renderWidget('clock')}
      {renderWidget('kpis')}
      {renderWidget('continue_schedule')}
      {renderWidget('subjects_progress')}
      {renderWidget('subject_distribution')}
      {renderWidget('planned_heatmap')}
      {renderWidget('pending_tasks')}
      {renderWidget('pending_chapters')}
      <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
        {renderWidget('upcoming_revisions')}
        {renderWidget('recent_activity')}
      </section>
      {renderWidget('exam_countdown')}
      {renderWidget('environment')}
    </div>
  );
};
