import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Flame,
  GraduationCap,
  Pencil,
  ShieldCheck,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import { computeExamCountdown } from '../lib/academicProfile';
import { getLocalDateKey } from '../lib/dateUtils';
import {
  computeElapsedTimelinePct,
  EXAM_CATEGORIES,
  formatTargetLocalDateTime,
  getExamCategoryMeta,
  getExamLiveStatus,
  getExamUrgency,
  type UnifiedExamRecord,
} from '../lib/examIntelligence';
import { hexToRgba } from '../lib/subjectTheme';
import type { ExamCategory } from '../types/study';

interface LiveCountdownClockProps {
  date: string;
  time: string;
  originTimestamp: number;
  urgencyColorOverride?: string;
}

const LiveCountdownClock: React.FC<LiveCountdownClockProps> = ({
  date,
  time,
  originTimestamp,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    const onVisible = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const todayKey = getLocalDateKey(nowMs);
  const snapshot = useMemo(
    () => computeExamCountdown(date, time, nowMs),
    [date, time, nowMs]
  );
  const status = getExamLiveStatus(snapshot, date, todayKey);
  const urgency = getExamUrgency(snapshot, status);
  const elapsed = useMemo(
    () => computeElapsedTimelinePct({ snapshot, originTimestamp, nowMs }),
    [snapshot, originTimestamp, nowMs]
  );

  // SVG Ring geometry
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(100, Math.max(0, elapsed.pct)) / 100);

  const UrgencyIcon =
    urgency.level === 'completed'
      ? CheckCircle2
      : urgency.level === 'critical'
        ? Flame
        : urgency.level === 'today'
          ? Zap
          : urgency.level === 'intensive'
            ? AlertTriangle
            : urgency.level === 'momentum'
              ? Target
              : Compass;

  const statusText =
    status === 'completed' ? 'Completed' : status === 'today' ? 'Today' : 'Upcoming';

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
      {/* Left: Circular Progress Ring + Status & Urgency */}
      <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
        <div className="relative flex h-40 w-40 shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 156 156"
            className="h-full w-full -rotate-90"
            aria-label={`Exam timeline elapsed ${elapsed.pct}%`}
          >
            <defs>
              <linearGradient id="examHeroRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#078C99" />
                <stop offset="50%" stopColor="#315EEA" />
                <stop offset="100%" stopColor="#8051C9" />
              </linearGradient>
            </defs>
            <circle
              cx="78"
              cy="78"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="9"
              className="text-zinc-200/75 dark:text-white/[0.08]"
            />
            <circle
              cx="78"
              cy="78"
              r={radius}
              fill="none"
              stroke="url(#examHeroRingGrad)"
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="ring-smooth"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-2xl font-bold tracking-tight text-zinc-900 tabular-nums dark:text-zinc-50">
              {elapsed.pct}%
            </span>
            <span className="mt-0.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Time Elapsed
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span
              className="inline-flex items-center gap-1.5 font-semibold"
              style={{ color: urgency.color }}
            >
              <UrgencyIcon className="h-4 w-4" strokeWidth={1.9} />
              {urgency.phaseLabel}
            </span>
            <span aria-hidden="true" className="text-zinc-400">
              ·
            </span>
            <span className="font-semibold text-zinc-700 dark:text-zinc-200">{statusText}</span>
          </div>

          <p className="max-w-md text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {urgency.description}
          </p>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
            <span>Prep horizon tracked: {elapsed.windowDays} days</span>
            {snapshot.valid && status !== 'completed' && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {snapshot.days === 0 && snapshot.hours === 0
                    ? '< 1 hour remaining'
                    : `${(snapshot.days * 24 + snapshot.hours).toLocaleString()} hours remaining`}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right: Large Animated Tabular Countdown Digits */}
      {snapshot.valid && status !== 'completed' ? (
        <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5 shrink-0">
          {(
            [
              { label: 'Days', value: String(snapshot.days), accent: '#315EEA' },
              { label: 'Hours', value: String(snapshot.hours).padStart(2, '0'), accent: '#8051C9' },
              { label: 'Minutes', value: String(snapshot.minutes).padStart(2, '0'), accent: '#078C99' },
              { label: 'Seconds', value: String(snapshot.seconds).padStart(2, '0'), accent: '#D97716' },
            ] as const
          ).map((unit) => (
            <div
              key={unit.label}
              className="relative overflow-hidden rounded-2xl border border-zinc-200/85 bg-white/95 px-3 py-3.5 text-center shadow-xs sm:min-w-[88px] sm:px-4 sm:py-4 dark:border-white/[0.09] dark:bg-[#0B0E14]/90"
              style={{
                boxShadow: `0 12px 26px -18px ${hexToRgba(unit.accent, 0.55)}`,
              }}
            >
              <div
                className="mx-auto mb-2 h-0.5 w-8 rounded-full"
                style={{ backgroundColor: unit.accent }}
              />
              <p
                className="font-mono text-2xl font-bold tracking-tight tabular-nums sm:text-4xl"
                style={{ color: unit.accent }}
              >
                {unit.value}
              </p>
              <p className="mt-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {unit.label}
              </p>
            </div>
          ))}
        </div>
      ) : snapshot.valid && status === 'completed' ? (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-4 text-xs text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-5 w-5 shrink-0 text-[#159653]" strokeWidth={1.75} />
          <div>
            <p className="font-display text-sm font-bold">Examination Completed</p>
            <p className="mt-0.5 opacity-85">
              Edit schedule or select another target exam to resume live countdown.
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-600 dark:text-amber-300">
          Set a valid local examination date to start the live countdown.
        </div>
      )}
    </div>
  );
};

interface LiveCompactCountdownProps {
  date: string;
  time?: string;
}

/** Lightweight per-card live ticker so only urgent cards tick seconds independently */
export const LiveCompactCountdown: React.FC<LiveCompactCountdownProps> = React.memo(
  ({ date, time = '09:00' }) => {
    const [nowMs, setNowMs] = useState(() => Date.now());

    const initialSnap = computeExamCountdown(date, time, nowMs);
    const initialStatus = getExamLiveStatus(initialSnap, date, getLocalDateKey(nowMs));
    const needsSecondsTick = initialStatus !== 'completed' && initialSnap.valid && initialSnap.days <= 3;

    useEffect(() => {
      setNowMs(Date.now());
      const intervalMs = needsSecondsTick ? 1000 : 30000;
      const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
      const onVisible = () => {
        if (!document.hidden) setNowMs(Date.now());
      };
      document.addEventListener('visibilitychange', onVisible);
      return () => {
        window.clearInterval(id);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }, [date, time, needsSecondsTick]);

    const todayKey = getLocalDateKey(nowMs);
    const snap = computeExamCountdown(date, time, nowMs);
    const status = getExamLiveStatus(snap, date, todayKey);
    const urgency = getExamUrgency(snap, status);

    if (!snap.valid) return <span className="font-mono text-xs text-zinc-400">Invalid date</span>;
    if (status === 'completed') {
      const daysAgo = Math.max(
        1,
        Math.round((nowMs - snap.targetTimestamp) / 86400000)
      );
      return (
        <span className="font-mono text-xs font-semibold text-zinc-500 tabular-nums dark:text-zinc-400">
          Completed {daysAgo}d ago
        </span>
      );
    }
    if (status === 'today') {
      return (
        <span className="font-mono text-sm font-bold text-[#D97716] tabular-nums">
          Today · {String(snap.hours).padStart(2, '0')}:{String(snap.minutes).padStart(2, '0')}:
          {String(snap.seconds).padStart(2, '0')}
        </span>
      );
    }
    if (snap.days <= 3) {
      return (
        <span
          className="font-mono text-sm font-bold tabular-nums"
          style={{ color: urgency.color }}
        >
          {snap.days}d {String(snap.hours).padStart(2, '0')}h {String(snap.minutes).padStart(2, '0')}m{' '}
          {String(snap.seconds).padStart(2, '0')}s
        </span>
      );
    }

    return (
      <span
        className="font-mono text-base font-bold tabular-nums"
        style={{ color: urgency.color }}
      >
        {snap.days}d {String(snap.hours).padStart(2, '0')}h
      </span>
    );
  }
);

interface ExamHeroCountdownProps {
  primaryExam: UnifiedExamRecord;
  allExams: UnifiedExamRecord[];
  overallSyllabusPct: number;
  overallRevisionPct: number;
  onSelectPrimaryExam: (examId: string) => Promise<void>;
  onSavePrimarySchedule: (patch: {
    title: string;
    category: ExamCategory;
    date: string;
    time: string;
  }) => Promise<void>;
  onOpenAddExam: () => void;
}

export const ExamHeroCountdown: React.FC<ExamHeroCountdownProps> = ({
  primaryExam,
  allExams,
  overallSyllabusPct,
  overallRevisionPct,
  onSelectPrimaryExam,
  onSavePrimarySchedule,
  onOpenAddExam,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(primaryExam.title);
  const [draftCategory, setDraftCategory] = useState<ExamCategory>(primaryExam.category);
  const [draftDate, setDraftDate] = useState(primaryExam.date);
  const [draftTime, setDraftTime] = useState(primaryExam.time || '10:30');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEditing(false);
    setErrorMsg(null);
  }, [primaryExam.id]);

  const categoryMeta = getExamCategoryMeta(primaryExam.category);
  const formatted = formatTargetLocalDateTime(primaryExam.date, primaryExam.time);

  const startEdit = () => {
    setDraftTitle(primaryExam.title);
    setDraftCategory(primaryExam.category);
    setDraftDate(primaryExam.date);
    setDraftTime(primaryExam.time || '10:30');
    setErrorMsg(null);
    setEditing(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!draftTitle.trim()) {
      setErrorMsg('Please enter an examination title.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draftDate)) {
      setErrorMsg('Please choose a valid examination date.');
      return;
    }
    const safeTime = /^\d{2}:\d{2}$/.test(draftTime) ? draftTime : '10:30';
    setSaving(true);
    try {
      await onSavePrimarySchedule({
        title: draftTitle.trim(),
        category: draftCategory,
        date: draftDate,
        time: safeTime,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="surface-card relative overflow-hidden"
      style={{
        backgroundImage:
          'radial-gradient(circle at 12% 18%, rgba(49, 94, 234, 0.12), transparent 44%), radial-gradient(circle at 88% 12%, rgba(128, 81, 201, 0.11), transparent 42%), radial-gradient(circle at 75% 90%, rgba(7, 140, 153, 0.08), transparent 45%)',
      }}
    >
      {/* Top command-centre spectrum bar */}
      <div
        className="h-1 w-full"
        style={{
          background:
            'linear-gradient(90deg, #315EEA 0%, #8051C9 36%, #078C99 72%, #D97716 100%)',
        }}
      />

      <div className="space-y-6 p-6 sm:p-7">
        {/* Header Bar */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: hexToRgba(categoryMeta.color, 0.14),
                borderColor: hexToRgba(categoryMeta.color, 0.32),
                color: categoryMeta.color,
              }}
            >
              <GraduationCap className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="font-semibold" style={{ color: categoryMeta.color }}>
                  {categoryMeta.label}
                </span>
                <span aria-hidden="true">·</span>
                <span>Primary Examination Target</span>
              </div>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
                {primaryExam.title}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600 tabular-nums dark:text-zinc-300">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 text-[#315EEA]" strokeWidth={1.75} />
                  {formatted.dateText} ({primaryExam.date})
                </span>
                <span aria-hidden="true" className="text-zinc-400">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[#078C99]" strokeWidth={1.75} />
                  {formatted.timeText} ({formatted.timezoneName})
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {allExams.length > 1 && (
              <select
                value={primaryExam.id}
                onChange={(e) => void onSelectPrimaryExam(e.target.value)}
                aria-label="Select primary examination"
                className="input-control max-w-[230px] px-3 py-2 text-xs font-medium"
              >
                {allExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    Primary: {ex.title}
                  </option>
                ))}
              </select>
            )}
            {!editing && (
              <button
                type="button"
                onClick={startEdit}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white/80 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-white whitespace-nowrap dark:border-white/12 dark:bg-white/[0.06] dark:text-zinc-200 dark:hover:bg-white/[0.12]"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                Edit Date &amp; Time
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAddExam}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              Add Examination
            </button>
          </div>
        </div>

        {/* Inline Edit Primary Schedule Form */}
        {editing ? (
          <form onSubmit={handleSubmit} className="surface-subtle space-y-3.5 p-5">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-5">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Examination Title *
                </label>
                <input
                  type="text"
                  required
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="input-control mt-1 w-full px-3.5 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-3">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Category
                </label>
                <select
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value as ExamCategory)}
                  disabled={primaryExam.source === 'profile'}
                  className="input-control mt-1 w-full px-3 py-2 text-xs disabled:opacity-70"
                >
                  {EXAM_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Exam Date *
                </label>
                <input
                  type="date"
                  required
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  className="input-control mt-1 w-full px-3 py-2 text-xs"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Local Start Time *
                </label>
                <input
                  type="time"
                  required
                  value={draftTime}
                  onChange={(e) => setDraftTime(e.target.value)}
                  className="input-control mt-1 w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-rose-500">{errorMsg}</p>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={saving}
                className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#244BD1]"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={2} />
                {saving ? 'Saving...' : 'Save & Recalculate'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setErrorMsg(null);
                }}
                className="btn-press inline-flex items-center gap-1 rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                Cancel
              </button>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                All syllabus chapters, study sessions, and exam history remain preserved.
              </span>
            </div>
          </form>
        ) : (
          <LiveCountdownClock
            date={primaryExam.date}
            time={primaryExam.time || '10:30'}
            originTimestamp={primaryExam.createdAt}
          />
        )}

        {/* Quick Grounded Readiness Footer */}
        <div className="grid grid-cols-2 gap-3 border-t border-zinc-200/70 pt-4 sm:grid-cols-4 dark:border-white/[0.07]">
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Syllabus Completed</p>
            <p className="mt-0.5 font-mono text-base font-bold text-[#315EEA] tabular-nums">
              {overallSyllabusPct}%
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Chapters Revised</p>
            <p className="mt-0.5 font-mono text-base font-bold text-[#8051C9] tabular-nums">
              {overallRevisionPct}%
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Total Exams Tracked</p>
            <p className="mt-0.5 font-mono text-base font-bold text-[#078C99] tabular-nums">
              {allExams.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Target Reference</p>
            <p className="mt-0.5 truncate font-mono text-sm font-bold text-zinc-800 tabular-nums dark:text-zinc-100">
              {primaryExam.targetMarks !== undefined && primaryExam.maxMarks
                ? `${primaryExam.targetMarks}/${primaryExam.maxMarks} marks`
                : 'Full Syllabus'}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
