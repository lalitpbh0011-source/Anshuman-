import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CalendarRange,
  Check,
  Clock,
  Copy,
  Download,
  Flame,
  LineChart as LineChartIcon,
  Plus,
  RotateCw,
  Target,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePomodoro } from '../context/PomodoroContext';
import { db } from '../db/database';
import {
  createId,
  formatDateLabel,
  formatDuration,
  getLocalDateKey,
  getWeekStartKey,
  shiftDateKey,
} from '../lib/dateUtils';
import { buildPerformanceInsights } from '../lib/planningEngine';
import {
  computeAnalyticsRangeStats,
  getLogicalSessionId,
  mergeSavedAndLiveSessions,
  type AnalyticsRangePreset,
} from '../lib/studyMetrics';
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
  RevisionItem,
  StudySession,
  Subject,
  TestResult,
} from '../types/study';
import { DataTable, type DataTableColumn } from './DataTable';

interface AnalyticsProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  dailyGoals: DailyGoal[];
  testResults: TestResult[];
  tasks: PlannerTask[];
  revisions?: RevisionItem[];
}

export const Analytics: React.FC<AnalyticsProps> = ({
  settings,
  subjects,
  chapters,
  sessions,
  dailyGoals,
  testResults,
  tasks,
  revisions = [],
}) => {
  const { liveStudySessions } = usePomodoro();
  const todayKey = getLocalDateKey();

  const [rangePreset, setRangePreset] = useState<AnalyticsRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState(() => shiftDateKey(todayKey, -13));
  const [customTo, setCustomTo] = useState(() => todayKey);
  const [chartRange, setChartRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');
  const [showTestModal, setShowTestModal] = useState(false);
  const [testDate, setTestDate] = useState(() => getLocalDateKey());
  const [testSubjectId, setTestSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [testChapterId, setTestChapterId] = useState('');
  const [testTitle, setTestTitle] = useState('');
  const [testMarks, setTestMarks] = useState('');
  const [testMax, setTestMax] = useState('80');
  const [testNotes, setTestNotes] = useState('');
  const [copiedReport, setCopiedReport] = useState(false);

  const isDark = settings.theme === 'dark';

  const mergedSessions = useMemo(
    () => mergeSavedAndLiveSessions(sessions, liveStudySessions),
    [sessions, liveStudySessions]
  );

  const rangeStats = useMemo(
    () =>
      computeAnalyticsRangeStats({
        rangePreset,
        customFrom,
        customTo,
        todayKey,
        sessions,
        liveSessions: liveStudySessions,
        subjects,
        chapters,
        tasks,
        revisions,
        dailyGoals,
        defaultDailyTargetMinutes: settings.defaultDailyTargetMinutes,
      }),
    [
      rangePreset,
      customFrom,
      customTo,
      todayKey,
      sessions,
      liveStudySessions,
      subjects,
      chapters,
      tasks,
      revisions,
      dailyGoals,
      settings.defaultDailyTargetMinutes,
    ]
  );

  const cardSurface = 'surface-card overflow-hidden';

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

  const goalMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of dailyGoals) map.set(g.date, g.targetMinutes);
    return map;
  }, [dailyGoals]);

  const insights = useMemo(
    () =>
      buildPerformanceInsights({
        todayKey,
        subjects,
        chapters,
        sessions,
        liveSessions: liveStudySessions,
        tasks,
      }),
    [todayKey, subjects, chapters, sessions, liveStudySessions, tasks]
  );

  const analytics = useMemo(() => {
    const secondsByDate = new Map<string, number>();
    const plannedMinsByDate = new Map<string, number>();
    const secondsBySubject = new Map<string, number>();
    const secondsByChapter = new Map<
      string,
      { name: string; subject?: Subject; subjectName: string; seconds: number; color: string }
    >();

    const cleanSessions = mergedSessions;
    const completedLogicalIds = new Set<string>();
    let totalSeconds = 0;

    for (const t of tasks) {
      plannedMinsByDate.set(t.date, (plannedMinsByDate.get(t.date) ?? 0) + t.plannedMinutes);
    }

    for (const s of cleanSessions) {
      totalSeconds += s.durationSeconds;
      secondsByDate.set(s.date, (secondsByDate.get(s.date) ?? 0) + s.durationSeconds);
      secondsBySubject.set(s.subjectId, (secondsBySubject.get(s.subjectId) ?? 0) + s.durationSeconds);
      if (s.completionStatus === 'completed') completedLogicalIds.add(getLogicalSessionId(s));
      if (s.chapterId && s.chapterName) {
        const subj = subjects.find((x) => x.id === s.subjectId);
        const color = getSubjectColor(subj, s.subjectId);
        const existing = secondsByChapter.get(s.chapterId);
        if (existing) existing.seconds += s.durationSeconds;
        else {
          secondsByChapter.set(s.chapterId, {
            name: s.chapterName,
            subject: subj,
            subjectName: subj?.shortName ?? s.subjectName,
            seconds: s.durationSeconds,
            color,
          });
        }
      }
    }
    const completedSessions = completedLogicalIds.size;

    const activeDayCount = Array.from(secondsByDate.values()).filter((v) => v >= 60).length;
    const avgDailySeconds = activeDayCount > 0 ? Math.round(totalSeconds / activeDayCount) : 0;
    const completedChapters = chapters.filter((c) => c.status === 'completed').length;

    const dailyData = Array.from({ length: 14 }, (_, i) => {
      const dk = shiftDateKey(todayKey, i - 13);
      const secs = secondsByDate.get(dk) ?? 0;
      return {
        label: new Date(dk + 'T00:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }),
        hours: Number((secs / 3600).toFixed(2)),
        goalHours: Number(((goalMap.get(dk) ?? settings.defaultDailyTargetMinutes) / 60).toFixed(2)),
      };
    });

    const plannedVsActualDaily = Array.from({ length: 7 }, (_, i) => {
      const dk = shiftDateKey(todayKey, i - 6);
      const plannedHours = Number(((plannedMinsByDate.get(dk) ?? 0) / 60).toFixed(2));
      const actualHours = Number(((secondsByDate.get(dk) ?? 0) / 3600).toFixed(2));
      return {
        label: new Date(dk + 'T00:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric' }),
        planned: plannedHours,
        actual: actualHours,
      };
    });

    const thisWeekStart = getWeekStartKey(todayKey);
    const weeklyData = Array.from({ length: 8 }, (_, i) => {
      const wkStart = shiftDateKey(thisWeekStart, (i - 7) * 7);
      const wkEnd = shiftDateKey(wkStart, 6);
      let secs = 0;
      for (const [dk, val] of secondsByDate.entries()) {
        if (dk >= wkStart && dk <= wkEnd) secs += val;
      }
      return {
        label: new Date(wkStart + 'T00:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }),
        hours: Number((secs / 3600).toFixed(2)),
      };
    });

    const monthlyData = Array.from({ length: 6 }, (_, i) => {
      const dt = new Date();
      dt.setDate(1);
      dt.setMonth(dt.getMonth() - (5 - i));
      const prefix = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      let secs = 0;
      for (const [dk, val] of secondsByDate.entries()) {
        if (dk.startsWith(prefix)) secs += val;
      }
      return {
        label: dt.toLocaleDateString([], { month: 'short', year: '2-digit' }),
        hours: Number((secs / 3600).toFixed(2)),
      };
    });

    const subjectData = subjects
      .map((subj) => {
        const secs = secondsBySubject.get(subj.id) ?? 0;
        const color = getSubjectColor(subj);
        return {
          subjectId: subj.id,
          subject: subj,
          name: subj.shortName,
          fullName: subj.name,
          seconds: secs,
          hours: Number((secs / 3600).toFixed(2)),
          pct: totalSeconds > 0 ? Math.round((secs / totalSeconds) * 100) : 0,
          color,
        };
      })
      .sort((a, b) => b.seconds - a.seconds);

    const activeSubjectData = subjectData.filter((s) => s.seconds > 0);

    const chapterData = Array.from(secondsByChapter.values())
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 8);

    let goalsMet30 = 0;
    let activeDays30 = 0;
    for (let i = 0; i < 30; i++) {
      const dk = shiftDateKey(todayKey, -i);
      const secs = secondsByDate.get(dk) ?? 0;
      const targetMins = goalMap.get(dk) ?? settings.defaultDailyTargetMinutes;
      if (secs >= 60) activeDays30 += 1;
      if (secs >= targetMins * 60) goalsMet30 += 1;
    }

    const heatmap = Array.from({ length: 70 }, (_, i) => {
      const dk = shiftDateKey(todayKey, i - 69);
      const mins = (secondsByDate.get(dk) ?? 0) / 60;
      let level = 0;
      if (mins >= 180) level = 4;
      else if (mins >= 90) level = 3;
      else if (mins >= 45) level = 2;
      else if (mins >= 1) level = 1;
      return { dateKey: dk, mins: Math.round(mins), level };
    });

    const recentChapterRevs = chapters
      .flatMap((ch) => {
        const subj = subjects.find((s) => s.id === ch.subjectId);
        return ch.revisionDates.map((date) => ({
          key: `${ch.id}_${date}`,
          date,
          chapterName: ch.name,
          subject: subj,
          subjectName: subj?.shortName ?? 'Subject',
        }));
      })
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8);

    return {
      totalSeconds,
      completedSessions,
      avgDailySeconds,
      completedChapters,
      mostStudied: activeSubjectData[0] ?? null,
      dailyData,
      plannedVsActualDaily,
      weeklyData,
      monthlyData,
      subjectData,
      activeSubjectData,
      chapterData,
      goalsMet30,
      activeDays30,
      heatmap,
      revisions: recentChapterRevs,
    };
  }, [mergedSessions, tasks, subjects, chapters, goalMap, todayKey, settings.defaultDailyTargetMinutes]);

  const chapterProgressChartData = useMemo(
    () =>
      insights.subjectInsights.map((row) => ({
        name: row.subject.shortName,
        avgProgress: row.avgProgress,
        completed: row.completedChapters,
        total: row.totalChapters,
        color: getSubjectColor(row.subject),
      })),
    [insights.subjectInsights]
  );

  const sortedTests = useMemo(
    () => [...testResults].sort((a, b) => a.date.localeCompare(b.date)),
    [testResults]
  );

  const testChartData = sortedTests.map((t) => ({
    label: t.title.length > 14 ? `${t.title.slice(0, 14)}…` : t.title,
    percentage: t.maxMarks > 0 ? Number(((t.marksObtained / t.maxMarks) * 100).toFixed(1)) : 0,
  }));

  type SubjectInsightRow = (typeof insights.subjectInsights)[number];

  const subjectInsightColumns = useMemo<DataTableColumn<SubjectInsightRow>[]>(
    () => [
      {
        key: 'subject',
        label: 'Subject',
        sortable: true,
        sortValue: (row) => row.subject.shortName,
        render: (row) => {
          const color = getSubjectColor(row.subject);
          return (
            <div className="flex items-center gap-2.5">
              <SubjectIconTile subject={row.subject} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold" style={{ color }}>
                  {row.subject.shortName}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Code {row.subject.code}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        key: 'last7d',
        label: 'Last 7 Days',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.recent7dSeconds,
        render: (row) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
            {formatDuration(row.recent7dSeconds)}
          </span>
        ),
      },
      {
        key: 'completed',
        label: 'Chapters Done',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.completedChapters,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-zinc-700 dark:text-zinc-300">
            {row.completedChapters}/{row.totalChapters}
          </span>
        ),
      },
      {
        key: 'practice',
        label: 'Practice Done',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.practiceDone,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-zinc-700 dark:text-zinc-300">
            {row.practiceDone}/{row.totalChapters}
          </span>
        ),
      },
      {
        key: 'pyq',
        label: 'PYQs Solved',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.pyqDone,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-zinc-700 dark:text-zinc-300">
            {row.pyqDone}/{row.totalChapters}
          </span>
        ),
      },
      {
        key: 'progress',
        label: 'Avg Progress',
        sortable: true,
        sortValue: (row) => row.avgProgress,
        render: (row) => {
          const color = getSubjectColor(row.subject);
          return (
            <div className="flex min-w-[130px] items-center gap-2.5">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${row.avgProgress}%`, backgroundColor: color }}
                />
              </div>
              <span className="w-9 text-right font-mono text-xs font-semibold tabular-nums" style={{ color }}>
                {row.avgProgress}%
              </span>
            </div>
          );
        },
      },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        sortValue: (row) => (row.neglected ? 'Neglected' : row.avgProgress === 100 ? 'Complete' : 'On Track'),
        render: (row) =>
          row.avgProgress === 100 && row.totalChapters > 0 ? (
            <StatusLabel label="Complete" tone="green" />
          ) : row.neglected ? (
            <StatusLabel label="Needs Focus" tone="amber" />
          ) : (
            <StatusLabel label="Active" tone="blue" />
          ),
      },
    ],
    []
  );

  const handleAddTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const marks = Number(testMarks);
    const max = Number(testMax);
    if (!testTitle.trim() || !Number.isFinite(marks) || !Number.isFinite(max) || max <= 0 || marks < 0) {
      return;
    }
    await db.testResults.add({
      id: createId('test'),
      date: testDate,
      subjectId: testSubjectId,
      chapterId: testChapterId || null,
      title: testTitle.trim(),
      marksObtained: Math.min(marks, max),
      maxMarks: max,
      notes: testNotes.trim(),
      createdAt: Date.now(),
    });
    setShowTestModal(false);
    setTestTitle('');
    setTestMarks('');
    setTestNotes('');
    setTestChapterId('');
  };

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(insights.weeklyReportText);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // clipboard blocked
    }
  };

  const handleDownloadReport = () => {
    const blob = new Blob([insights.weeklyReportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `study-os-weekly-report-${todayKey}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeSeries =
    chartRange === 'daily'
      ? analytics.dailyData
      : chartRange === 'weekly'
        ? analytics.weeklyData
        : analytics.monthlyData;

  const testSubjectChapters = chapters
    .filter((c) => c.subjectId === (testSubjectId || subjects[0]?.id))
    .sort((a, b) => a.order - b.order);

  const heatmapPalette = [
    isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7',
    hexToRgba('#315EEA', 0.25),
    hexToRgba('#315EEA', 0.5),
    hexToRgba('#315EEA', 0.78),
    '#315EEA',
  ];

  const kpiCards = [
    {
      label: 'Total Study Time',
      value: formatDuration(analytics.totalSeconds),
      sub: `${analytics.completedSessions} completed sessions`,
      color: '#315EEA',
      icon: Clock,
    },
    {
      label: 'Avg Daily (Active)',
      value: formatDuration(analytics.avgDailySeconds),
      sub: 'Across days with study time',
      color: '#159653',
      icon: Activity,
    },
    {
      label: 'Most Studied',
      value: analytics.mostStudied ? analytics.mostStudied.name : '—',
      sub: analytics.mostStudied
        ? `${formatDuration(analytics.mostStudied.seconds)} (${analytics.mostStudied.pct}%)`
        : 'No sessions logged yet',
      color: analytics.mostStudied ? analytics.mostStudied.color : '#D97716',
      icon: BookOpen,
    },
    {
      label: 'Chapters Completed',
      value: `${analytics.completedChapters}/${chapters.length}`,
      sub: `${chapters.length > 0 ? Math.round((analytics.completedChapters / chapters.length) * 100) : 0}% syllabus done`,
      color: '#8051C9',
      icon: CalendarCheck,
    },
    {
      label: 'Active Days (30d)',
      value: `${analytics.activeDays30}/30`,
      sub: `${Math.round((analytics.activeDays30 / 30) * 100)}% consistency`,
      color: '#078C99',
      icon: Flame,
    },
    {
      label: 'Goals Met (30d)',
      value: `${analytics.goalsMet30}/30`,
      sub: `Daily target ${settings.defaultDailyTargetMinutes}m`,
      color: '#C13D7C',
      icon: Target,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className={cardSurface}>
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
              Analytics &amp; Performance Insights
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Weekly &amp; monthly trends, subject comparisons, and chapter completion built strictly from your saved records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200"
            >
              {copiedReport ? <Check className="h-3.5 w-3.5 text-[#159653]" strokeWidth={2} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />}
              {copiedReport ? 'Copied Report' : 'Copy Weekly Report'}
            </button>
            <button
              type="button"
              onClick={handleDownloadReport}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#254bd1]"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              Export .txt
            </button>
          </div>
        </div>
        {/* Date Range Filter Bar (7d / 30d / 90d / Custom) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/70 bg-zinc-50/70 px-6 py-3 dark:border-white/[0.07] dark:bg-white/[0.02]">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarRange className="h-4 w-4 text-[#315EEA]" strokeWidth={1.75} />
            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Window:
            </span>
            <div className="inline-flex rounded-xl bg-zinc-200/75 p-1 dark:bg-white/[0.06]">
              {(
                [
                  ['7d', '7 Days'],
                  ['30d', '30 Days'],
                  ['90d', '90 Days'],
                  ['custom', 'Custom'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRangePreset(preset)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    rangePreset === preset
                      ? 'bg-[#315EEA] text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {rangePreset === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="input-control rounded-lg px-2 py-1 text-xs dark:text-zinc-100"
                />
                <span className="text-zinc-400">to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="input-control rounded-lg px-2 py-1 text-xs dark:text-zinc-100"
                />
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="font-mono text-zinc-600 dark:text-zinc-300">
              {rangeStats.fromDate} → {rangeStats.toDate} ({rangeStats.dayCount}d)
            </span>
            <span className="rounded-lg bg-[#315EEA]/15 px-2.5 py-1 font-mono font-semibold text-[#315EEA]">
              {formatDuration(rangeStats.totalSeconds)} in window · {rangeStats.goalMetDays} goal days
            </span>
          </div>
        </div>
      </section>

      {/* Colourful KPI Strip (6 cards) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className={cardSurface}>
              <div className="h-1 w-full" style={{ backgroundColor: card.color }} />
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {card.label}
                  </span>
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: hexToRgba(card.color, 0.14),
                      color: card.color,
                    }}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </span>
                </div>
                <p className="mt-3 truncate font-mono text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
                  {card.value}
                </p>
                <p className="mt-1 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  {card.sub}
                </p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Study Activity Interactive Chart (Bar / Line + Daily / Weekly / Monthly) */}
      <section className={cardSurface}>
        <div className="flex flex-col gap-3 border-b border-zinc-200/70 px-6 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/[0.07]">
          <div>
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Study Time Activity
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {chartRange === 'daily'
                ? 'Last 14 days with daily study goal line'
                : chartRange === 'weekly'
                  ? 'Last 8 weeks total study hours'
                  : 'Last 6 months total study hours'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-zinc-200/75 p-1 dark:bg-white/[0.06]">
              <button
                type="button"
                onClick={() => setChartType('bar')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  chartType === 'bar'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Bar
              </button>
              <button
                type="button"
                onClick={() => setChartType('line')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  chartType === 'line'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <LineChartIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
                Line
              </button>
            </div>
            <div className="inline-flex rounded-xl bg-zinc-200/75 p-1 dark:bg-white/[0.06]">
              {(['daily', 'weekly', 'monthly'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setChartRange(r)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize ${
                    chartRange === r
                      ? 'bg-[#315EEA] text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-6">
          <div className="h-72 w-full">
            {analytics.totalSeconds === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-zinc-500 dark:text-zinc-400">
                No study records saved yet. Charts populate automatically once you log a session.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                {chartType === 'bar' ? (
                  <BarChart data={activeSeries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                    />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} unit="h" />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(49,94,234,0.06)' }}
                      contentStyle={tooltipStyle}
                      formatter={(v) => [`${v} hrs`, 'Study Time']}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {chartRange === 'daily' && (
                      <ReferenceLine
                        y={Number((settings.defaultDailyTargetMinutes / 60).toFixed(2))}
                        stroke="#D97716"
                        strokeDasharray="5 5"
                        label={{ value: 'Daily Goal', position: 'insideTopRight', fill: '#D97716', fontSize: 11 }}
                      />
                    )}
                    <Bar
                      dataKey="hours"
                      name="Study Hours"
                      fill="#315EEA"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={44}
                      isAnimationActive={!settings.reducedMotion}
                    />
                  </BarChart>
                ) : (
                  <LineChart data={activeSeries} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                    />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} unit="h" />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v} hrs`, 'Study Time']} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {chartRange === 'daily' && (
                      <ReferenceLine
                        y={Number((settings.defaultDailyTargetMinutes / 60).toFixed(2))}
                        stroke="#D97716"
                        strokeDasharray="5 5"
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="hours"
                      name="Study Hours"
                      stroke="#315EEA"
                      strokeWidth={3}
                      dot={{ r: 4, fill: '#315EEA' }}
                      activeDot={{ r: 6 }}
                      isAnimationActive={!settings.reducedMotion}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>

      {/* Planned vs Actual Daily Comparison + Neglected Subjects */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`${cardSurface} lg:col-span-7`}>
          <div className="h-1 w-full bg-[#D97716]" />
          <div className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  7-Day Planned vs Actual Study Time
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Compare timetable planned hours against actual recorded sessions
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="rounded-lg bg-zinc-100 px-2.5 py-1 font-mono font-semibold text-zinc-700 dark:bg-white/[0.06] dark:text-zinc-300">
                  Plan {formatDuration(insights.plannedVsActual7d.plannedMinutes * 60)}
                </span>
                <span
                  className="rounded-lg px-2.5 py-1 font-mono font-semibold"
                  style={{ backgroundColor: hexToRgba('#315EEA', 0.14), color: '#315EEA' }}
                >
                  Actual {formatDuration(insights.plannedVsActual7d.actualMinutes * 60)}
                </span>
              </div>
            </div>

            <div className="mt-5 h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.plannedVsActualDaily} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                  />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} unit="h" />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(49,94,234,0.06)' }}
                    contentStyle={tooltipStyle}
                    formatter={(v, name) => [`${v} hrs`, name]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="planned"
                    name="Planned"
                    fill={isDark ? '#64748b' : '#94a3b8'}
                    radius={[6, 6, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={!settings.reducedMotion}
                  />
                  <Bar
                    dataKey="actual"
                    name="Actual"
                    fill="#315EEA"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={!settings.reducedMotion}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className={`${cardSurface} lg:col-span-5`}>
          <div className="h-1 w-full bg-[#159653]" />
          <div className="p-6">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Chapter Progress by Subject
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Average checklist completion across all subjects ({insights.incompleteChapters.length} incomplete)
            </p>
            <div className="mt-4 h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chapterProgressChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 6, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                  />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} unit="%" axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={92}
                    tick={{ fontSize: 11, fill: isDark ? '#d4d4d8' : '#3f3f46' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(21,150,83,0.06)' }}
                    contentStyle={tooltipStyle}
                    formatter={(val) => [`${val}%`, 'Avg Progress']}
                  />
                  <Bar
                    dataKey="avgProgress"
                    name="Completion %"
                    radius={[0, 8, 8, 0]}
                    barSize={20}
                    isAnimationActive={!settings.reducedMotion}
                  >
                    {chapterProgressChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-3 border-t border-zinc-200/70 pt-3 dark:border-white/[0.07]">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <AlertCircle className="h-3.5 w-3.5 text-[#D97716]" strokeWidth={1.75} />
                Neglected Subjects (&lt; 30m in last 7 days)
              </p>
              {insights.neglectedSubjects.length === 0 ? (
                <p className="mt-1.5 text-xs font-medium text-[#159653]">
                  Every subject with remaining chapters received at least 30 minutes this week.
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {insights.neglectedSubjects.map((s) => (
                    <span
                      key={s.subject.id}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold"
                      style={{
                        backgroundColor: hexToRgba(getSubjectColor(s.subject), 0.14),
                        color: getSubjectColor(s.subject),
                      }}
                    >
                      {s.subject.shortName}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Subject Comparison: Donut Chart + Subject Hours Bar Chart */}
      <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <div className={`${cardSurface} lg:col-span-5`}>
          <div className="h-1 w-full bg-[#8051C9]" />
          <div className="p-6">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Subject Share Donut
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Percentage of total logged focus time
            </p>
            {analytics.activeSubjectData.length === 0 ? (
              <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
                No subject time logged yet.
              </p>
            ) : (
              <div className="mt-4">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analytics.activeSubjectData}
                        dataKey="seconds"
                        nameKey="name"
                        innerRadius={60}
                        outerRadius={88}
                        paddingAngle={3}
                        stroke="transparent"
                        isAnimationActive={!settings.reducedMotion}
                      >
                        {analytics.activeSubjectData.map((entry) => (
                          <Cell key={entry.subjectId} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(val) => [formatDuration(Number(val)), 'Active Time']}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {analytics.activeSubjectData.map((item) => (
                    <div
                      key={item.subjectId}
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-xs"
                      style={{
                        backgroundColor: hexToRgba(item.color, 0.1),
                        border: `1px solid ${hexToRgba(item.color, 0.25)}`,
                      }}
                    >
                      <span className="flex items-center gap-2 font-semibold" style={{ color: item.color }}>
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
                        {item.name}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
                        {item.pct}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className={`${cardSurface} lg:col-span-7`}>
          <div className="h-1 w-full bg-[#078C99]" />
          <div className="p-6">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Subject Hours Comparison
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Lifetime study hours per CBSE Class 10 subject
            </p>
            <div className="mt-4 h-72 w-full">
              {analytics.totalSeconds === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-zinc-500 dark:text-zinc-400">
                  Log sessions in Focus Room or Study History to compare subjects.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.subjectData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                    />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} unit="h" />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(7,140,153,0.06)' }}
                      contentStyle={tooltipStyle}
                      formatter={(val) => [`${val} hrs`, 'Total Studied']}
                    />
                    <Bar
                      dataKey="hours"
                      name="Hours"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={52}
                      isAnimationActive={!settings.reducedMotion}
                    >
                      {analytics.subjectData.map((entry) => (
                        <Cell key={entry.subjectId} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Revision Performance & Chapter Completion Trends */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`${cardSurface} lg:col-span-5`}>
          <div className="h-1 w-full bg-[#8051C9]" />
          <div className="p-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  <RotateCw className="h-4 w-4 text-[#8051C9]" strokeWidth={1.75} />
                  Revision Performance
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Spaced repetition execution and overdue health
                </p>
              </div>
              <span className="font-mono text-xl font-bold text-[#8051C9] tabular-nums">
                {rangeStats.revisionPerformance.completionRate}%
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="surface-subtle p-2.5">
                <p className="font-mono text-base font-bold text-[#159653] tabular-nums">
                  {rangeStats.revisionPerformance.completedInRange}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Done ({rangePreset})</p>
              </div>
              <div className="surface-subtle p-2.5">
                <p className="font-mono text-base font-bold text-[#315EEA] tabular-nums">
                  {rangeStats.revisionPerformance.pendingTotal}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Scheduled</p>
              </div>
              <div className="surface-subtle p-2.5">
                <p className="font-mono text-base font-bold text-rose-500 tabular-nums">
                  {rangeStats.revisionPerformance.overdueNow}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Overdue</p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              {rangeStats.revisionPerformance.bySubject.map((sub) => (
                <div key={sub.subjectId}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold" style={{ color: sub.color }}>
                      {sub.name}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      {sub.revisedChaptersPct}% revised · {sub.completedCount} done
                      {sub.overdueCount > 0 ? ` · ${sub.overdueCount} overdue` : ''}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{ width: `${sub.revisedChaptersPct}%`, backgroundColor: sub.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className={`${cardSurface} lg:col-span-7`}>
          <div className="h-1 w-full bg-[#159653]" />
          <div className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  <TrendingUp className="h-4 w-4 text-[#159653]" strokeWidth={1.75} />
                  Chapter Completion Trend
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Cumulative CBSE Class 10 syllabus completion across {rangeStats.fromDate} → {rangeStats.toDate}
                </p>
              </div>
              <span className="rounded-lg bg-[#159653]/15 px-2.5 py-1 font-mono text-xs font-semibold text-[#159653] tabular-nums">
                {analytics.completedChapters}/{chapters.length} Chapters
              </span>
            </div>

            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={rangeStats.chapterCompletionTrend}
                  margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                  />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(val, name) =>
                      name === 'Syllabus %' ? [`${val}%`, name] : [`${val} chapters`, name]
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="completionPct"
                    name="Syllabus %"
                    stroke="#159653"
                    fill="#159653"
                    fillOpacity={0.18}
                    strokeWidth={2.5}
                    isAnimationActive={!settings.reducedMotion}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      {/* Subject Performance & Practice DataTable */}
      <section className={cardSurface}>
        <div className="border-b border-zinc-200/70 px-6 py-4 dark:border-white/[0.07]">
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
            Subject Performance &amp; PYQ Status Table
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Sortable breakdown of study time, chapter completion, practice, and PYQ readiness
          </p>
        </div>
        <div className="p-6">
          <DataTable
            rows={insights.subjectInsights}
            columns={subjectInsightColumns}
            rowKey={(r) => r.subject.id}
            searchPlaceholder="Search subjects..."
            searchFn={(r, q) =>
              `${r.subject.name} ${r.subject.shortName} ${r.subject.code}`.toLowerCase().includes(q)
            }
            initialSortKey="progress"
            initialSortDir="desc"
            defaultPageSize={8}
          />
        </div>
      </section>

      {/* Consistency Heatmap & Top Studied Chapters / Revisions */}
      <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <div className={`${cardSurface} lg:col-span-7`}>
          <div className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  Study Consistency Heatmap
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Last 10 weeks (70 days)</p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                <span>Less</span>
                {heatmapPalette.map((bg, i) => (
                  <span key={i} className="h-3.5 w-3.5 rounded-sm" style={{ backgroundColor: bg }} />
                ))}
                <span>More</span>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-10 gap-1.5 sm:grid-cols-14">
              {analytics.heatmap.map((cell) => (
                <div
                  key={cell.dateKey}
                  title={`${cell.dateKey}: ${cell.mins} min`}
                  className="aspect-square rounded-md transition-transform hover:scale-110"
                  style={{ backgroundColor: heatmapPalette[cell.level] }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className={`${cardSurface} lg:col-span-5`}>
          <div className="p-6">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Top Studied Chapters
            </h2>
            {analytics.chapterData.length === 0 ? (
              <p className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Link chapters during focus sessions to inspect chapter-wise time.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {analytics.chapterData.map((ch) => {
                  const maxSec = analytics.chapterData[0]?.seconds || 1;
                  return (
                    <div key={ch.name}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2">
                          <SubjectIconTile subject={ch.subject} size="sm" />
                          <span className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                            {ch.name}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono font-semibold tabular-nums" style={{ color: ch.color }}>
                          {formatDuration(ch.seconds)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, Math.round((ch.seconds / maxSec) * 100))}%`,
                            backgroundColor: ch.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Test Marks & Recent Revisions */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`${cardSurface} lg:col-span-8`}>
          <div className="h-1 w-full bg-[#C13D7C]" />
          <div className="p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  Test Marks &amp; Performance Trends
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Log unit tests, pre-boards, and sample papers
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTestSubjectId(subjects[0]?.id ?? '');
                  setShowTestModal(true);
                }}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#C13D7C] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Add Test Score
              </button>
            </div>

            {sortedTests.length === 0 ? (
              <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                No test scores recorded yet.
              </p>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-12">
                <div className="h-60 xl:col-span-7">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={testChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                      />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: isDark ? '#a1a1aa' : '#52525b' }} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                      <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${val}%`, 'Score']} />
                      <Line
                        type="monotone"
                        dataKey="percentage"
                        name="Score %"
                        stroke="#C13D7C"
                        strokeWidth={3}
                        dot={{ r: 4, fill: '#C13D7C' }}
                        isAnimationActive={!settings.reducedMotion}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div className="divide-y divide-zinc-200/70 xl:col-span-5 dark:divide-white/[0.06]">
                  {[...sortedTests].reverse().map((t) => {
                    const subj = subjects.find((s) => s.id === t.subjectId);
                    const pct = t.maxMarks > 0 ? Math.round((t.marksObtained / t.maxMarks) * 100) : 0;
                    return (
                      <div key={t.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <SubjectIconTile subject={subj} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">{t.title}</p>
                            <p className="text-zinc-500 dark:text-zinc-400">
                              {subj?.shortName ?? 'Subject'} · {formatDateLabel(t.date)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusLabel
                            label={`${t.marksObtained}/${t.maxMarks} · ${pct}%`}
                            tone={pct >= 80 ? 'green' : pct >= 60 ? 'blue' : 'amber'}
                          />
                          <button
                            type="button"
                            onClick={() => void db.testResults.delete(t.id)}
                            className="btn-press rounded-lg p-1 text-zinc-400 hover:text-red-500"
                            aria-label="Delete test score"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className={`${cardSurface} lg:col-span-4`}>
          <div className="h-1 w-full bg-[#315EEA]" />
          <div className="p-6">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Recent Revisions
            </h2>
            {analytics.revisions.length === 0 ? (
              <p className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No revision dates recorded yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
                {analytics.revisions.map((rev) => (
                  <li key={rev.key} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <SubjectIconTile subject={rev.subject} size="sm" />
                      <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                        {rev.chapterName}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-semibold text-zinc-500 tabular-nums dark:text-zinc-400">
                      {rev.date}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {showTestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAddTest}
            className="surface-card modal-enter w-full max-w-md p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                Record Test Result
              </h3>
              <button type="button" onClick={() => setShowTestModal(false)} className="btn-press rounded-lg p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Title</label>
                <input
                  type="text"
                  required
                  value={testTitle}
                  onChange={(e) => setTestTitle(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Date</label>
                  <input
                    type="date"
                    required
                    value={testDate}
                    onChange={(e) => setTestDate(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Subject</label>
                  <select
                    value={testSubjectId}
                    onChange={(e) => {
                      setTestSubjectId(e.target.value);
                      setTestChapterId('');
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
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Chapter (optional)</label>
                <select
                  value={testChapterId}
                  onChange={(e) => setTestChapterId(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                >
                  <option value="">Full syllabus</option>
                  {testSubjectChapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Marks</label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    required
                    value={testMarks}
                    onChange={(e) => setTestMarks(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 font-mono text-sm tabular-nums dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Max Marks</label>
                  <input
                    type="number"
                    step="0.5"
                    min={1}
                    required
                    value={testMax}
                    onChange={(e) => setTestMax(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 font-mono text-sm tabular-nums dark:text-zinc-100"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Notes</label>
                <textarea
                  rows={2}
                  value={testNotes}
                  onChange={(e) => setTestNotes(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm dark:text-zinc-100"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTestModal(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#254bd1]"
              >
                Save Result
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
