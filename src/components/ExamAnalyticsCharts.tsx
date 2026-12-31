import React, { useMemo } from 'react';
import { BarChart3, CalendarCheck2, CheckCircle2, Layers, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { shiftDateKey } from '../lib/dateUtils';
import type { OverallSyllabusMemory } from '../lib/academicProfile';
import type { ExamPreparationMetrics, UnifiedExamRecord } from '../lib/examIntelligence';
import type { PlannerTask, Subject } from '../types/study';

export interface ExamAnalyticsRow {
  exam: UnifiedExamRecord;
  daysLeft: number;
  status: 'upcoming' | 'today' | 'completed';
  prep: ExamPreparationMetrics;
}

interface ExamAnalyticsChartsProps {
  todayKey: string;
  syllabusMemory: OverallSyllabusMemory;
  examRows: ExamAnalyticsRow[];
  tasks: PlannerTask[];
  subjects: Subject[];
}

export const ExamAnalyticsCharts: React.FC<ExamAnalyticsChartsProps> = React.memo(
  ({ todayKey, syllabusMemory, examRows, tasks }) => {
    const subjectChartData = useMemo(
      () =>
        syllabusMemory.subjects.map((row) => ({
          name: row.subject.shortName,
          fullName: row.subject.name,
          syllabusPct: row.completionPct,
          revisionPct: row.revisionCompletionPct,
          checklistPct: row.checklistAvgPct,
          completedChapters: row.completedChapters,
          totalChapters: row.totalChapters,
        })),
      [syllabusMemory.subjects]
    );

    const examReadinessData = useMemo(
      () =>
        examRows
          .filter((r) => r.status !== 'completed')
          .slice(0, 8)
          .map((r) => ({
            name: r.exam.title.length > 16 ? `${r.exam.title.slice(0, 15)}…` : r.exam.title,
            fullTitle: r.exam.title,
            daysLeft: Math.max(0, r.daysLeft),
            syllabusPct: r.prep.syllabusPct,
            revisionPct: r.prep.revisionPct,
            date: r.exam.date,
          })),
      [examRows]
    );

    const plannerTaskData = useMemo(() => {
      // Aggregate real PlannerTasks across a rolling 14-day window (-6d to +7d)
      const fromKey = shiftDateKey(todayKey, -6);
      const toKey = shiftDateKey(todayKey, 7);
      const days: Array<{
        date: string;
        label: string;
        planned: number;
        completed: number;
        plannedMinutes: number;
        completedMinutes: number;
      }> = [];

      let totalPlanned = 0;
      let totalCompleted = 0;
      let totalPlannedMins = 0;
      let totalCompletedMins = 0;

      for (let i = -6; i <= 7; i++) {
        const dk = shiftDateKey(todayKey, i);
        const dayTasks = tasks.filter((t) => t.date === dk);
        const planned = dayTasks.length;
        const completed = dayTasks.filter((t) => t.completed).length;
        const plannedMinutes = dayTasks.reduce((s, t) => s + (t.plannedMinutes || 0), 0);
        const completedMinutes = dayTasks
          .filter((t) => t.completed)
          .reduce((s, t) => s + (t.plannedMinutes || 0), 0);

        totalPlanned += planned;
        totalCompleted += completed;
        totalPlannedMins += plannedMinutes;
        totalCompletedMins += completedMinutes;

        const dt = new Date(dk + 'T00:00:00');
        days.push({
          date: dk,
          label: dt.toLocaleDateString([], { month: 'short', day: 'numeric' }),
          planned,
          completed,
          plannedMinutes,
          completedMinutes,
        });
      }

      const hasAnyTasks = days.some((d) => d.planned > 0);
      const completionRate =
        totalPlanned > 0 ? Math.round((totalCompleted / totalPlanned) * 100) : null;

      return {
        fromKey,
        toKey,
        days,
        hasAnyTasks,
        totalPlanned,
        totalCompleted,
        totalPlannedMins,
        totalCompletedMins,
        completionRate,
      };
    }, [tasks, todayKey]);

    const tooltipStyle = {
      backgroundColor: 'rgba(13, 16, 23, 0.96)',
      border: '1px solid rgba(255, 255, 255, 0.12)',
      borderRadius: '12px',
      fontSize: '12px',
      color: '#f4f4f5',
    };

    return (
      <section className="space-y-5">
        {/* Section Header + Preparation Summary Progress Bars */}
        <div className="surface-card p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#315EEA]/30 bg-[#315EEA]/12 text-[#315EEA]">
                <BarChart3 className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  Examination Preparation Analytics
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Live telemetry derived strictly from your saved chapters, revisions, exams, and planner tasks
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs tabular-nums">
              <span className="font-medium text-zinc-500 dark:text-zinc-400">
                Overall Readiness:{' '}
                <strong className="font-mono text-[#315EEA]">
                  {syllabusMemory.completionPct}% syllabus
                </strong>
              </span>
              <span aria-hidden="true" className="text-zinc-400">
                ·
              </span>
              <span className="font-medium text-zinc-500 dark:text-zinc-400">
                <strong className="font-mono text-[#8051C9]">
                  {syllabusMemory.revisionCompletionPct}% revised
                </strong>
              </span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="surface-subtle p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-600 dark:text-zinc-300">
                  Syllabus Chapters Completed
                </span>
                <span className="font-mono font-bold text-[#315EEA] tabular-nums">
                  {syllabusMemory.completedChapters}/{syllabusMemory.totalChapters} ({syllabusMemory.completionPct}%)
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="progress-smooth h-full rounded-full bg-[#315EEA]"
                  style={{ width: `${syllabusMemory.completionPct}%` }}
                />
              </div>
            </div>

            <div className="surface-subtle p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-600 dark:text-zinc-300">
                  Chapters Revised (≥1 cycle)
                </span>
                <span className="font-mono font-bold text-[#8051C9] tabular-nums">
                  {syllabusMemory.revisionCompleted}/{syllabusMemory.totalChapters} ({syllabusMemory.revisionCompletionPct}%)
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="progress-smooth h-full rounded-full bg-[#8051C9]"
                  style={{ width: `${syllabusMemory.revisionCompletionPct}%` }}
                />
              </div>
            </div>

            <div className="surface-subtle p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-600 dark:text-zinc-300">
                  Study Checklist Depth
                </span>
                <span className="font-mono font-bold text-[#078C99] tabular-nums">
                  {syllabusMemory.checklistAvgPct}% avg
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="progress-smooth h-full rounded-full bg-[#078C99]"
                  style={{ width: `${syllabusMemory.checklistAvgPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Charts Row 1: Subject Syllabus vs Revision + Days Remaining vs Preparation */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="surface-card p-6 lg:col-span-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#315EEA]" strokeWidth={1.75} />
                <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  Subject-wise Syllabus &amp; Revision Progress
                </h3>
              </div>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                % of chapters
              </span>
            </div>

            {subjectChartData.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
                No subjects configured yet.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={subjectChartData}
                    margin={{ top: 8, right: 8, left: -16, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                      unit="%"
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(value: unknown, name: unknown) => [`${value}%`, String(name)]}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="syllabusPct"
                      name="Syllabus Completed"
                      fill="#315EEA"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="revisionPct"
                      name="Revision Completed"
                      fill="#8051C9"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="surface-card p-6 lg:col-span-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#078C99]" strokeWidth={1.75} />
                <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  Days Remaining vs Preparation Progress
                </h3>
              </div>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                Upcoming exams
              </span>
            </div>

            {examReadinessData.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-center text-xs text-zinc-500 dark:text-zinc-400">
                Add upcoming exams to visualize days remaining against syllabus readiness.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={examReadinessData}
                    margin={{ top: 8, right: 8, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                      unit="%"
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(value: unknown, name: unknown) =>
                        String(name) === 'Days Left' ? [`${value} days`, String(name)] : [`${value}%`, String(name)]
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      yAxisId="left"
                      dataKey="daysLeft"
                      name="Days Left"
                      fill="#078C99"
                      fillOpacity={0.78}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={28}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="syllabusPct"
                      name="Syllabus %"
                      stroke="#315EEA"
                      strokeWidth={2.2}
                      dot={{ r: 4, fill: '#315EEA' }}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="revisionPct"
                      name="Revision %"
                      stroke="#D97716"
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: '#D97716' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        {/* Chart Row 2: Planned vs Completed Preparation Tasks (Study Planner window) */}
        <div className="surface-card p-6">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <CalendarCheck2 className="h-4 w-4 text-[#D97716]" strokeWidth={1.75} />
              <div>
                <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  Planned vs Completed Preparation Tasks (14-Day Window)
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Scheduled Study Planner tasks from {plannerTaskData.fromKey} to {plannerTaskData.toKey}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#159653]" strokeWidth={1.75} />
                <strong className="font-mono">{plannerTaskData.totalCompleted}</strong> /{' '}
                <strong className="font-mono">{plannerTaskData.totalPlanned}</strong> tasks done
              </span>
              {plannerTaskData.completionRate !== null && (
                <>
                  <span aria-hidden="true" className="text-zinc-400">
                    ·
                  </span>
                  <span className="font-mono font-semibold text-[#315EEA]">
                    {plannerTaskData.completionRate}% adherence
                  </span>
                </>
              )}
            </div>
          </div>

          {!plannerTaskData.hasAnyTasks ? (
            <div className="surface-subtle flex flex-col items-center justify-center py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              <CalendarCheck2 className="mb-2 h-6 w-6 text-zinc-400" strokeWidth={1.5} />
              No Study Planner tasks scheduled in this 14-day window yet. Use the Smart Exam Planner above to schedule preparation blocks.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={plannerTaskData.days}
                  margin={{ top: 8, right: 8, left: -18, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value: unknown, name: unknown) => [`${value} tasks`, String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar
                    dataKey="planned"
                    name="Planned Tasks"
                    fill="#315EEA"
                    fillOpacity={0.75}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={20}
                  />
                  <Bar
                    dataKey="completed"
                    name="Completed Tasks"
                    fill="#159653"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={20}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>
    );
  }
);
