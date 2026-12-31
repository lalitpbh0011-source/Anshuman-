import React, { useMemo } from 'react';
import { Award, CheckCircle2, Flame, Sparkles, Target, Trophy } from 'lucide-react';
import { usePomodoro } from '../context/PomodoroContext';
import {
  calculateStudyStreak,
  formatDateLabel,
  formatDuration,
  getLocalDateKey,
  getWeekStartKey,
} from '../lib/dateUtils';
import { getLogicalSessionId, mergeSavedAndLiveSessions } from '../lib/studyMetrics';
import type {
  AppSettings,
  Chapter,
  RevisionItem,
  StudentProfile,
  StudySession,
  Subject,
  TestResult,
} from '../types/study';

interface GoalsAchievementsProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  revisions: RevisionItem[];
  testResults: TestResult[];
  todayTargetMinutes: number;
  profile?: StudentProfile;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

interface BadgeDef {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressText: string;
}

export const GoalsAchievements: React.FC<GoalsAchievementsProps> = ({
  settings,
  subjects,
  chapters,
  sessions,
  revisions,
  testResults,
  todayTargetMinutes,
  profile,
  onUpdateSettings,
}) => {
  const { liveStudySessions } = usePomodoro();
  const mergedSessions = useMemo(
    () => mergeSavedAndLiveSessions(sessions, liveStudySessions),
    [sessions, liveStudySessions]
  );

  const todayKey = getLocalDateKey();
  const weekStartKey = getWeekStartKey(todayKey);
  const monthPrefix = todayKey.slice(0, 7);

  const metrics = useMemo(() => {
    let todaySec = 0;
    let weekSec = 0;
    let monthSec = 0;
    const completedFocusIds = new Set<string>();
    const subjectsStudied = new Set<string>();
    const uniqueSessionIds = new Set<string>();

    for (const s of mergedSessions) {
      subjectsStudied.add(s.subjectId);
      uniqueSessionIds.add(getLogicalSessionId(s));
      if (s.date === todayKey) todaySec += s.durationSeconds;
      if (s.date >= weekStartKey && s.date <= todayKey) weekSec += s.durationSeconds;
      if (s.date.startsWith(monthPrefix)) monthSec += s.durationSeconds;
      if (s.sessionType === 'focus' && s.completionStatus === 'completed') {
        completedFocusIds.add(getLogicalSessionId(s));
      }
    }

    const streak = calculateStudyStreak(mergedSessions, todayKey);
    const completedChapters = chapters.filter((c) => c.status === 'completed').length;
    const totalChapters = chapters.length;
    const completedRevisions =
      revisions.filter((r) => r.status === 'completed').length +
      chapters.reduce((a, c) => a + c.revisionDates.length, 0);

    const dailyPct = Math.min(100, Math.round((todaySec / Math.max(60, todayTargetMinutes * 60)) * 100));
    const weeklyPct = Math.min(100, Math.round((weekSec / Math.max(60, settings.weeklyGoalMinutes * 60)) * 100));
    const monthlyPct = Math.min(100, Math.round((monthSec / Math.max(60, settings.monthlyGoalMinutes * 60)) * 100));

    const completedFocusSessions = completedFocusIds.size;
    // Balanced XP earned strictly from real study activity (zero fabricated bonuses)
    const xp =
      completedFocusSessions * 10 +
      completedChapters * 25 +
      completedRevisions * 10 +
      streak * 5;
    const level = Math.floor(xp / 100) + 1;
    const levelProgressPct = xp % 100;

    return {
      todaySec,
      weekSec,
      monthSec,
      streak,
      totalSessionsCount: uniqueSessionIds.size,
      completedChapters,
      totalChapters,
      completedFocusSessions,
      completedRevisions,
      subjectsStudiedCount: subjectsStudied.size,
      dailyPct,
      weeklyPct,
      monthlyPct,
      xp,
      level,
      levelProgressPct,
    };
  }, [
    mergedSessions,
    chapters,
    revisions,
    todayKey,
    weekStartKey,
    monthPrefix,
    todayTargetMinutes,
    settings.weeklyGoalMinutes,
    settings.monthlyGoalMinutes,
  ]);

  // Healthy, encouraging badges — zero promotion of unhealthy study marathons
  const badges: BadgeDef[] = useMemo(
    () => [
      {
        id: 'first_session',
        title: 'First Step',
        description: 'Complete and save your first study session.',
        unlocked: metrics.totalSessionsCount >= 1,
        progressText: `${Math.min(1, metrics.totalSessionsCount)} / 1 session`,
      },
      {
        id: 'pomodoro_rhythms',
        title: 'Steady Rhythm',
        description: 'Complete 5 timed Pomodoro focus sessions with breaks.',
        unlocked: metrics.completedFocusSessions >= 5,
        progressText: `${Math.min(5, metrics.completedFocusSessions)} / 5 focus sessions`,
      },
      {
        id: 'streak_3',
        title: '3-Day Consistency',
        description: 'Study thoughtfully on 3 consecutive days.',
        unlocked: metrics.streak >= 3,
        progressText: `${Math.min(3, metrics.streak)} / 3 days`,
      },
      {
        id: 'streak_7',
        title: 'Weekly Habit',
        description: 'Maintain a balanced 7-day study streak.',
        unlocked: metrics.streak >= 7,
        progressText: `${Math.min(7, metrics.streak)} / 7 days`,
      },
      {
        id: 'balanced_learner',
        title: 'Balanced Scholar',
        description: 'Spend real study time across at least 4 different subjects.',
        unlocked: metrics.subjectsStudiedCount >= 4,
        progressText: `${Math.min(4, metrics.subjectsStudiedCount)} / 4 subjects`,
      },
      {
        id: 'first_chapter',
        title: 'Chapter Milestone',
        description: 'Mark your first syllabus chapter as completed.',
        unlocked: metrics.completedChapters >= 1,
        progressText: `${Math.min(1, metrics.completedChapters)} / 1 chapter`,
      },
      {
        id: 'five_chapters',
        title: 'Syllabus Builder',
        description: 'Complete 5 full chapters across your CBSE Class 10 subjects.',
        unlocked: metrics.completedChapters >= 5,
        progressText: `${Math.min(5, metrics.completedChapters)} / 5 chapters`,
      },
      {
        id: 'revision_keeper',
        title: 'Revision Keeper',
        description: 'Log at least 3 chapter revisions for long-term memory.',
        unlocked: metrics.completedRevisions >= 3,
        progressText: `${Math.min(3, metrics.completedRevisions)} / 3 revisions`,
      },
      {
        id: 'test_tracker',
        title: 'Reflective Learner',
        description: 'Record a unit test or practice paper in Analytics.',
        unlocked: testResults.length >= 1,
        progressText: `${Math.min(1, testResults.length)} / 1 test`,
      },
    ],
    [metrics, testResults.length]
  );

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="surface-card p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
              Goals &amp; Achievements
            </h1>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Sustainable targets built around consistency, balanced subjects, and steady syllabus completion.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-600 tabular-nums dark:text-zinc-300 shrink-0">
            <Flame className="h-4 w-4 text-amber-500" strokeWidth={1.75} />
            <span>{metrics.streak}-day streak</span>
            <span aria-hidden="true" className="text-zinc-400">·</span>
            <span>{unlockedCount}/{badges.length} badges earned</span>
          </div>
        </div>
      </section>

      {/* Optional Calm Milestone Celebration */}
      {settings.celebrationsEnabled !== false && metrics.dailyPct >= 100 && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#159653]/35 bg-[#159653]/12 px-5 py-3 text-xs text-[#159653] dark:text-emerald-300">
          <div className="flex items-center gap-2 font-medium">
            <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>
              Daily target reached today ({formatDuration(metrics.todaySec)}). Consistent, sustainable progress!
            </span>
          </div>
          <span className="font-mono font-bold">Level {metrics.level}</span>
        </div>
      )}

      {/* Board Exam Target & Balanced XP Level */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="surface-card p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              <Target className="h-4 w-4 text-[#315EEA]" strokeWidth={1.75} />
              Board Exam Target
            </span>
            <span className="font-mono text-sm font-bold text-[#315EEA]">
              {profile?.targetPercentage ?? 95}% Goal
            </span>
          </div>
          <p className="mt-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            {profile?.examName ?? 'CBSE Class 10 Board Examinations 2027'}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {profile?.examDate ? `Exam date: ${formatDateLabel(profile.examDate)}` : 'Set exam date in Academic Profile'} ·{' '}
            {metrics.completedChapters}/{metrics.totalChapters} chapters completed
          </p>
        </div>

        <div className="surface-card p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              <Trophy className="h-4 w-4 text-[#D97716]" strokeWidth={1.75} />
              Balanced Study Level &amp; XP
            </span>
            <span className="font-mono text-sm font-bold text-[#D97716] tabular-nums">
              Level {metrics.level} · {metrics.xp} XP
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-[#D97716] transition-[width] duration-300"
              style={{ width: `${metrics.levelProgressPct}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
            10 XP / focus session · 25 XP / completed chapter · 10 XP / revision · 5 XP / streak day
          </p>
        </div>
      </section>

      {/* Daily / Weekly / Monthly Goals */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {[
          {
            label: 'Daily Goal',
            currentText: formatDuration(metrics.todaySec),
            targetMinutes: settings.defaultDailyTargetMinutes,
            pct: metrics.dailyPct,
            step: 15,
            onSave: (mins: number) => void onUpdateSettings({ defaultDailyTargetMinutes: mins }),
          },
          {
            label: 'Weekly Goal',
            currentText: `${(metrics.weekSec / 3600).toFixed(1)}h`,
            targetMinutes: settings.weeklyGoalMinutes,
            pct: metrics.weeklyPct,
            step: 60,
            onSave: (mins: number) => void onUpdateSettings({ weeklyGoalMinutes: mins }),
          },
          {
            label: 'Monthly Goal',
            currentText: `${(metrics.monthSec / 3600).toFixed(1)}h`,
            targetMinutes: settings.monthlyGoalMinutes,
            pct: metrics.monthlyPct,
            step: 120,
            onSave: (mins: number) => void onUpdateSettings({ monthlyGoalMinutes: mins }),
          },
        ].map((goal) => (
          <div
            key={goal.label}
            className="surface-card p-5"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                <Target className="h-3.5 w-3.5" strokeWidth={1.75} />
                {goal.label}
              </span>
              <span className="font-mono text-xs font-medium text-zinc-800 tabular-nums dark:text-zinc-200">
                {goal.pct}%
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums dark:text-zinc-50">
              {goal.currentText}
            </p>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
              <div
                className="accent-bg h-full rounded-full transition-[width] duration-300"
                style={{ width: `${goal.pct}%` }}
              />
            </div>
            <div className="mt-4 flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Target (hours)</span>
              <input
                type="number"
                min={0.5}
                max={300}
                step={goal.step / 60}
                value={Number((goal.targetMinutes / 60).toFixed(1))}
                onChange={(e) => {
                  const hrs = Number(e.target.value);
                  if (Number.isFinite(hrs) && hrs >= 0.5) {
                    goal.onSave(Math.round(hrs * 60));
                  }
                }}
                className="input-control w-20 rounded-lg px-2.5 py-1 text-right font-mono text-xs tabular-nums"
              />
            </div>
          </div>
        ))}
      </section>

      {/* Chapter Completion Milestones */}
      <section className="surface-card p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
              Chapter Completion Milestones
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              {metrics.completedChapters} of {metrics.totalChapters} total chapters completed
            </p>
          </div>
          <span className="font-mono text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
            {metrics.totalChapters > 0
              ? `${Math.round((metrics.completedChapters / metrics.totalChapters) * 100)}%`
              : '0%'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {subjects.map((subj) => {
            const chs = chapters.filter((c) => c.subjectId === subj.id);
            const done = chs.filter((c) => c.status === 'completed').length;
            const pct = chs.length > 0 ? Math.round((done / chs.length) * 100) : 0;
            return (
              <div
                key={subj.id}
                className="surface-subtle p-3.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">{subj.shortName}</span>
                  <span className="font-mono text-zinc-500 tabular-nums dark:text-zinc-400">
                    {done}/{chs.length} · {pct}%
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{ width: `${pct}%`, backgroundColor: subj.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Achievement Badges */}
      <section className="surface-card p-6">
        <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Achievement Badges
        </h2>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          Celebrating steady habits and balance—never unhealthy overworking.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {badges.map((badge) => (
            <div
              key={badge.id}
              className={`rounded-xl border p-4 transition-colors ${
                badge.unlocked
                  ? 'accent-border accent-soft-bg'
                  : 'surface-subtle opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  {badge.unlocked ? (
                    <CheckCircle2 className="accent-text h-4 w-4 shrink-0" strokeWidth={1.75} />
                  ) : (
                    <Award className="h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500" strokeWidth={1.75} />
                  )}
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {badge.title}
                  </h3>
                </div>
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 shrink-0">
                  {badge.unlocked ? 'Earned' : 'Locked'}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                {badge.description}
              </p>
              <p className="mt-2.5 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {badge.progressText}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
