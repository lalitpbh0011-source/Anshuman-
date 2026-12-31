import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Award, Clock, Coffee, History, Search, Target } from 'lucide-react';
import {
  formatDateLabel,
  formatDuration,
  formatTime,
  getLocalDateKey,
} from '../../lib/dateUtils';
import {
  countUniqueSessions,
  dedupeSessions,
  getLogicalSessionId,
  mergeSavedAndLiveSessions,
  type LiveStudySessionSlice,
} from '../../lib/studyMetrics';
import { getSubjectColor, StatusLabel, SubjectIconTile } from '../../lib/subjectTheme';
import type {
  AppSettings,
  BreakSession,
  StudySession,
  Subject,
} from '../../types/study';

interface ConcentrationAnalyticsProps {
  settings: AppSettings;
  subjects: Subject[];
  sessions: StudySession[];
  liveStudySessions: LiveStudySessionSlice[];
  breakSessions: BreakSession[];
  todayKey: string;
  todayTargetMinutes: number;
  onStartSessionClick: () => void;
}

function getDateKeyOffset(baseKey: string, daysDelta: number): string {
  const [y, m, d] = baseKey.split('-').map(Number);
  const dt = new Date(y, (m ?? 1) - 1, (d ?? 1) + daysDelta);
  return getLocalDateKey(dt);
}

function shortDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m ?? 1) - 1, d ?? 1);
  return dt.toLocaleDateString(undefined, { weekday: 'short' });
}

function shortDateNum(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${d}/${m}`;
}

interface GoalRingProps {
  label: string;
  currentSeconds: number;
  goalMinutes: number;
  accentHex: string;
}

const GoalRing: React.FC<GoalRingProps> = ({
  label,
  currentSeconds,
  goalMinutes,
  accentHex,
}) => {
  const goalSeconds = Math.max(60, goalMinutes * 60);
  const pct = Math.min(100, Math.round((currentSeconds / goalSeconds) * 100));
  const radius = 38;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - pct / 100);

  return (
    <div className="flex items-center gap-4">
      <div className="relative flex h-[92px] w-[92px] shrink-0 items-center justify-center">
        <svg viewBox="0 0 92 92" className="h-full w-full" aria-label={`${label} ${pct}%`}>
          <circle
            cx="46"
            cy="46"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            className="text-zinc-200/80 dark:text-white/[0.08]"
          />
          <circle
            cx="46"
            cy="46"
            r={radius}
            fill="none"
            stroke={accentHex}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            transform="rotate(-90 46 46)"
            className="ring-smooth"
          />
        </svg>
        <span className="font-mono absolute text-base font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
          {pct}%
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">{label}</p>
        <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums" style={{ color: accentHex }}>
          {formatDuration(currentSeconds)}
        </p>
        <p className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
          Target {formatDuration(goalSeconds)}
        </p>
      </div>
    </div>
  );
};

export const ConcentrationAnalytics: React.FC<ConcentrationAnalyticsProps> = ({
  settings,
  subjects,
  sessions,
  liveStudySessions,
  breakSessions,
  todayKey,
  todayTargetMinutes,
  onStartSessionClick,
}) => {
  const [historyQuery, setHistoryQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');

  const isDark = settings.theme === 'dark';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(24,24,27,0.08)';
  const tickColor = isDark ? '#94a3b8' : '#52525b';

  const analytics = useMemo(() => {
    const clean = dedupeSessions(sessions);
    const merged = mergeSavedAndLiveSessions(clean, liveStudySessions);

    const byDate = new Map<string, number>();
    const bySubject = new Map<string, number>();
    let totalFocusSeconds = 0;

    for (const s of merged) {
      totalFocusSeconds += s.durationSeconds;
      byDate.set(s.date, (byDate.get(s.date) ?? 0) + s.durationSeconds);
      bySubject.set(s.subjectId, (bySubject.get(s.subjectId) ?? 0) + s.durationSeconds);
    }

    const daily7 = Array.from({ length: 7 }, (_, idx) => {
      const date = getDateKeyOffset(todayKey, idx - 6);
      const secs = byDate.get(date) ?? 0;
      return {
        date,
        label: shortDayLabel(date),
        minutes: Number((secs / 60).toFixed(1)),
        seconds: secs,
        isToday: date === todayKey,
      };
    });

    const trend14 = Array.from({ length: 14 }, (_, idx) => {
      const date = getDateKeyOffset(todayKey, idx - 13);
      const secs = byDate.get(date) ?? 0;
      return {
        date,
        label: shortDateNum(date),
        minutes: Number((secs / 60).toFixed(1)),
      };
    });

    const todaySeconds = byDate.get(todayKey) ?? 0;
    const weekSeconds = daily7.reduce((acc, d) => acc + d.seconds, 0);
    const completedCount = countUniqueSessions(clean, { status: 'completed' });
    const savedCount = countUniqueSessions(clean);
    const avgSessionSeconds = savedCount > 0 ? Math.round(totalFocusSeconds / savedCount) : 0;

    const subjectRows = subjects
      .map((subj) => {
        const secs = bySubject.get(subj.id) ?? 0;
        return {
          subject: subj,
          seconds: secs,
          color: getSubjectColor(subj),
          pct: totalFocusSeconds > 0 ? Math.round((secs / totalFocusSeconds) * 100) : 0,
        };
      })
      .filter((r) => r.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds);

    // Group midnight-split sessions into logical rows
    const grouped = new Map<string, StudySession & { totalDuration: number; totalPaused: number }>();
    for (const s of clean) {
      const key = getLogicalSessionId(s);
      const prev = grouped.get(key);
      if (!prev) {
        grouped.set(key, {
          ...s,
          totalDuration: s.durationSeconds,
          totalPaused: s.pausedDurationSeconds ?? 0,
        });
      } else {
        prev.totalDuration += s.durationSeconds;
        prev.totalPaused += s.pausedDurationSeconds ?? 0;
        if (s.endTimestamp > prev.endTimestamp) {
          prev.endTimestamp = s.endTimestamp;
          prev.completionStatus = s.completionStatus;
          if (s.notes) prev.notes = s.notes;
        }
        if (s.startTimestamp < prev.startTimestamp) {
          prev.startTimestamp = s.startTimestamp;
        }
      }
    }

    const history = Array.from(grouped.values()).sort((a, b) => b.endTimestamp - a.endTimestamp);
    const todayBreakSeconds = breakSessions
      .filter((b) => b.date === todayKey)
      .reduce((acc, b) => acc + b.durationSeconds, 0);

    return {
      totalFocusSeconds,
      todaySeconds,
      weekSeconds,
      completedCount,
      savedCount,
      avgSessionSeconds,
      daily7,
      trend14,
      subjectRows,
      history,
      todayBreakSeconds,
      recentBreaks: [...breakSessions].sort((a, b) => b.endTimestamp - a.endTimestamp).slice(0, 6),
    };
  }, [sessions, liveStudySessions, subjects, breakSessions, todayKey]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return analytics.history.filter((row) => {
      if (subjectFilter !== 'all' && row.subjectId !== subjectFilter) return false;
      if (!q) return true;
      return (
        row.subjectName.toLowerCase().includes(q) ||
        row.chapterName.toLowerCase().includes(q) ||
        (row.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [analytics.history, historyQuery, subjectFilter]);

  const hasData = analytics.totalFocusSeconds > 0 || analytics.history.length > 0;

  return (
    <div className="studio-stage-enter space-y-6">
      {/* Real Metric Overview Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>This Week</span>
            <Clock className="h-3.5 w-3.5 text-cyan-500" strokeWidth={1.75} />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
            {formatDuration(analytics.weekSeconds)}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
            Rolling 7-day recorded focus
          </p>
        </div>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Completed Sessions</span>
            <Award className="h-3.5 w-3.5 text-emerald-500" strokeWidth={1.75} />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
            {analytics.completedCount}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
            {analytics.savedCount} total saved sessions
          </p>
        </div>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Average Block</span>
            <Target className="h-3.5 w-3.5 text-blue-500" strokeWidth={1.75} />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
            {formatDuration(analytics.avgSessionSeconds)}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            Excludes paused time
          </p>
        </div>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Breaks Today</span>
            <Coffee className="h-3.5 w-3.5 text-teal-500" strokeWidth={1.75} />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-teal-600 tabular-nums dark:text-teal-400">
            {formatDuration(analytics.todayBreakSeconds)}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            Tracked separately from study
          </p>
        </div>
      </div>

      {/* Study Goal Progress Rings */}
      <section className="surface-card p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Study Goal Progress
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Calculated directly from verified sessions and live study slices
          </p>
        </div>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <GoalRing
            label="Daily Concentration Goal"
            currentSeconds={analytics.todaySeconds}
            goalMinutes={todayTargetMinutes}
            accentHex="#22D3EE"
          />
          <GoalRing
            label="Weekly Concentration Goal"
            currentSeconds={analytics.weekSeconds}
            goalMinutes={settings.weeklyGoalMinutes}
            accentHex="#6366F1"
          />
        </div>
      </section>

      {!hasData ? (
        <section className="surface-card px-6 py-12 text-center">
          <p className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
            No concentration data recorded yet
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            Complete or save a study session in the Studio tab to populate daily charts, weekly trends,
            and subject breakdowns with real stored data.
          </p>
          <button
            type="button"
            onClick={onStartSessionClick}
            className="btn-press mt-5 inline-flex items-center gap-2 rounded-xl bg-[#315EEA] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#244BD1]"
          >
            Open Studio Timer
          </button>
        </section>
      ) : (
        <>
          {/* Charts Grid: Daily 7-Day Focus & 14-Day Weekly Trend */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="surface-card p-5 sm:p-6 xl:col-span-6">
              <div className="mb-4 flex items-baseline justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Daily Focus Time (7 Days)
                </h2>
                <span className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  Minutes · Target {todayTargetMinutes}m
                </span>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.daily7} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(24,24,27,0.04)' }}
                      contentStyle={{
                        backgroundColor: isDark ? '#0b101b' : '#ffffff',
                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#e4e4e7'}`,
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [`${Number(val ?? 0)} min`, 'Focus']}
                    />
                    <ReferenceLine
                      y={todayTargetMinutes}
                      stroke="#22D3EE"
                      strokeDasharray="4 4"
                      strokeOpacity={0.7}
                    />
                    <Bar dataKey="minutes" radius={[6, 6, 2, 2]} maxBarSize={38}>
                      {analytics.daily7.map((entry) => (
                        <Cell
                          key={entry.date}
                          fill={entry.isToday ? '#22D3EE' : '#3B82F6'}
                          fillOpacity={entry.isToday ? 0.95 : 0.72}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="surface-card p-5 sm:p-6 xl:col-span-6">
              <div className="mb-4 flex items-baseline justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Concentration Trend (14 Days)
                </h2>
                <span className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  Active study minutes
                </span>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.trend14} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="studioTrendFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#6366F1" stopOpacity={0.34} />
                        <stop offset="100%" stopColor="#6366F1" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: tickColor, fontSize: 10.5 }}
                      axisLine={false}
                      tickLine={false}
                      interval={1}
                    />
                    <YAxis
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#0b101b' : '#ffffff',
                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#e4e4e7'}`,
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [`${Number(val ?? 0)} min`, 'Focus']}
                    />
                    <Area
                      type="monotone"
                      dataKey="minutes"
                      stroke="#6366F1"
                      strokeWidth={2.2}
                      fill="url(#studioTrendFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Subject-wise Breakdown */}
          {analytics.subjectRows.length > 0 && (
            <section className="surface-card p-5 sm:p-6">
              <div className="mb-4 flex items-baseline justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Subject-wise Study Duration
                </h2>
                <span className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  Total {formatDuration(analytics.totalFocusSeconds)}
                </span>
              </div>
              <div className="space-y-3">
                {analytics.subjectRows.map((row) => (
                  <div key={row.subject.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <SubjectIconTile subject={row.subject} size="sm" />
                        <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                          {row.subject.shortName}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatDuration(row.seconds)}
                        </span>
                        <span className="w-9 text-right text-zinc-500 dark:text-zinc-400">
                          {row.pct}%
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200/75 dark:bg-white/[0.07]">
                      <div
                        className="progress-smooth h-full rounded-full"
                        style={{ width: `${Math.max(2, row.pct)}%`, backgroundColor: row.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* Searchable Session History & Break Log */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="surface-card overflow-hidden xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/70 px-5 py-4 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
              <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Session History
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search notes or chapter…"
                  aria-label="Search concentration session history"
                  className="input-control w-44 py-1.5 pr-2.5 pl-8 text-xs sm:w-52"
                />
              </div>
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                aria-label="Filter history by subject"
                className="input-control px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Subjects</option>
                {subjects.map((subj) => (
                  <option key={subj.id} value={subj.id}>
                    {subj.shortName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {analytics.history.length === 0
                ? 'No saved focus sessions yet.'
                : 'No sessions match your current filter.'}
            </div>
          ) : (
            <ul className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
              {filteredHistory.slice(0, 20).map((s) => {
                const subj = subjects.find((x) => x.id === s.subjectId);
                return (
                  <li
                    key={s.id}
                    className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <SubjectIconTile subject={subj} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {subj?.shortName ?? s.subjectName}
                          {s.chapterName ? (
                            <span className="font-normal text-zinc-500 dark:text-zinc-400">
                              {' · '}
                              {s.chapterName}
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {formatDateLabel(s.date)} · {formatTime(s.startTimestamp, settings.clockFormat)}–
                          {formatTime(s.endTimestamp, settings.clockFormat)} ·{' '}
                          <span className="capitalize">{s.sessionType}</span>
                          {s.totalPaused >= 5 ? ` · ${formatDuration(s.totalPaused)} paused` : ''}
                        </p>
                        {s.notes && (
                          <p className="mt-0.5 truncate text-[11px] text-zinc-600 dark:text-zinc-300">
                            {s.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
                        {formatDuration(s.totalDuration)}
                      </span>
                      <StatusLabel
                        label={
                          s.completionStatus === 'completed'
                            ? 'Completed'
                            : s.completionStatus === 'partial'
                              ? 'Saved'
                              : 'Interrupted'
                        }
                        tone={
                          s.completionStatus === 'completed'
                            ? 'green'
                            : s.completionStatus === 'partial'
                              ? 'blue'
                              : 'amber'
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="surface-card overflow-hidden xl:col-span-4">
          <div className="flex items-center justify-between border-b border-zinc-200/70 px-5 py-4 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Coffee className="h-4 w-4 text-teal-500" strokeWidth={1.75} />
              <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Break Log
              </h2>
            </div>
            <span className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              {analytics.recentBreaks.length} recent
            </span>
          </div>
          <div className="px-5 py-4">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Breaks are recorded separately so study hours and goal rings stay accurate.
            </p>
            {analytics.recentBreaks.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No completed breaks recorded yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                {analytics.recentBreaks.map((brk) => (
                  <li key={brk.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-medium text-zinc-800 dark:text-zinc-200">
                        {brk.phase === 'long_break' ? 'Long Break' : 'Short Break'}
                      </p>
                      <p className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        {formatDateLabel(brk.date)} · {formatTime(brk.startTimestamp, settings.clockFormat)}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-teal-600 tabular-nums dark:text-teal-400">
                      {formatDuration(brk.durationSeconds)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
