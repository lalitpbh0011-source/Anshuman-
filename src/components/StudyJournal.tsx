import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookMarked,
  BookOpen,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Flame,
  Lightbulb,
  Moon,
  PenLine,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Wind,
  Zap,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db } from '../db/database';
import { formatDateLabel, formatDuration, formatFullDate, getLocalDateKey } from '../lib/dateUtils';
import type { JournalEntry, JournalMood, StudySession } from '../types/study';

interface StudyJournalProps {
  journals: JournalEntry[];
  sessions?: StudySession[];
}

const MOODS: Array<{
  id: JournalMood;
  label: string;
  color: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'focused', label: 'Focused', color: '#315EEA', icon: Target },
  { id: 'calm', label: 'Calm', color: '#078C99', icon: Wind },
  { id: 'energized', label: 'Energized', color: '#159653', icon: Zap },
  { id: 'tired', label: 'Tired', color: '#D97716', icon: Moon },
  { id: 'stressed', label: 'Stressed', color: '#C13D7C', icon: Flame },
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const StudyJournal: React.FC<StudyJournalProps> = ({ journals, sessions = [] }) => {
  const { notify } = useToast();
  const todayKey = getLocalDateKey();

  const [selectedDate, setSelectedDate] = useState(() => todayKey);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  // Form fields (never auto-fabricated)
  const [mood, setMood] = useState<JournalMood>('focused');
  const [energy, setEnergy] = useState(4);
  const [topicsStudied, setTopicsStudied] = useState('');
  const [todaysLearning, setTodaysLearning] = useState('');
  const [wins, setWins] = useState('');
  const [achievements, setAchievements] = useState('');
  const [challenges, setChallenges] = useState('');
  const [whatToImprove, setWhatToImprove] = useState('');
  const [tomorrowFocus, setTomorrowFocus] = useState('');
  const [freeNotes, setFreeNotes] = useState('');

  // History search & delete confirm
  const [historySearch, setHistorySearch] = useState('');
  const [moodFilter, setMoodFilter] = useState<'all' | JournalMood>('all');
  const [confirmDeleteDate, setConfirmDeleteDate] = useState<string | null>(null);

  const entryMap = useMemo(() => new Map(journals.map((j) => [j.date, j])), [journals]);
  const existingEntry = entryMap.get(selectedDate);

  // Sync form when date changes
  useEffect(() => {
    const existing = entryMap.get(selectedDate);
    if (existing) {
      setMood(existing.mood);
      setEnergy(existing.energy);
      setTopicsStudied(existing.topicsStudied ?? '');
      setTodaysLearning(existing.todaysLearning ?? '');
      setWins(existing.wins ?? '');
      setAchievements(existing.achievements ?? '');
      setChallenges(existing.challenges ?? '');
      setWhatToImprove(existing.whatToImprove ?? '');
      setTomorrowFocus(existing.tomorrowFocus ?? '');
      setFreeNotes(existing.freeNotes ?? '');
    } else {
      setMood('focused');
      setEnergy(4);
      setTopicsStudied('');
      setTodaysLearning('');
      setWins('');
      setAchievements('');
      setChallenges('');
      setWhatToImprove('');
      setTomorrowFocus('');
      setFreeNotes('');
    }
    setConfirmDeleteDate(null);
  }, [selectedDate, entryMap]);

  // Factual study time logged on selected date (read-only context, never modifies journal text)
  const loggedSecondsOnSelectedDate = useMemo(
    () =>
      sessions
        .filter((s) => s.date === selectedDate)
        .reduce((acc, s) => acc + s.durationSeconds, 0),
    [sessions, selectedDate]
  );

  const stats = useMemo(() => {
    const monthPrefix = `${todayKey.slice(0, 7)}`;
    const thisMonthCount = journals.filter((j) => j.date.startsWith(monthPrefix)).length;
    const avgEnergy =
      journals.length > 0
        ? (journals.reduce((s, j) => s + (j.energy || 0), 0) / journals.length).toFixed(1)
        : '—';
    return {
      total: journals.length,
      thisMonthCount,
      avgEnergy,
    };
  }, [journals, todayKey]);

  const calendarDays = useMemo(() => {
    const { year, month } = calendarMonth;
    const first = new Date(year, month, 1);
    const totalDays = new Date(year, month + 1, 0).getDate();
    // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
    const startOffset = (first.getDay() + 6) % 7;

    const cells: Array<{ dateKey: string; day: number } | null> = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ dateKey: `${year}-${mm}-${dd}`, day: d });
    }
    return cells;
  }, [calendarMonth]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return [...journals]
      .filter((entry) => {
        if (moodFilter !== 'all' && entry.mood !== moodFilter) return false;
        if (q) {
          const hay = `${entry.date} ${entry.topicsStudied ?? ''} ${entry.todaysLearning ?? ''} ${entry.wins} ${entry.achievements ?? ''} ${entry.challenges} ${entry.whatToImprove ?? ''} ${entry.tomorrowFocus} ${entry.freeNotes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [journals, historySearch, moodFilter]);

  const handleSelectDate = (dateKey: string) => {
    setSelectedDate(dateKey);
    const [y, m] = dateKey.split('-').map(Number);
    if (Number.isFinite(y) && Number.isFinite(m)) {
      setCalendarMonth({ year: y, month: m - 1 });
    }
  };

  const shiftCalendarMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    try {
      await db.journals.put({
        date: selectedDate,
        mood,
        energy,
        topicsStudied: topicsStudied.trim(),
        todaysLearning: todaysLearning.trim(),
        wins: wins.trim(),
        achievements: achievements.trim(),
        challenges: challenges.trim(),
        whatToImprove: whatToImprove.trim(),
        tomorrowFocus: tomorrowFocus.trim(),
        freeNotes: freeNotes.trim(),
        createdAt: existingEntry?.createdAt ?? now,
        updatedAt: now,
      });
      notify({
        title: existingEntry ? 'Journal entry updated' : 'Journal entry saved',
        message: formatDateLabel(selectedDate),
        tone: 'success',
      });
    } catch {
      notify({
        title: 'Save failed',
        message: 'Could not save journal entry locally.',
        tone: 'error',
      });
    }
  };

  const handleDeleteEntry = async (dateKey: string) => {
    await db.journals.delete(dateKey);
    setConfirmDeleteDate(null);
    notify({
      title: 'Journal entry deleted',
      message: formatDateLabel(dateKey),
      tone: 'info',
    });
  };

  const monthLabel = new Date(calendarMonth.year, calendarMonth.month, 1).toLocaleDateString([], {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="surface-card overflow-hidden">
        <div
          className="h-1 w-full"
          style={{
            background: 'linear-gradient(90deg, #C13D7C 0%, #8051C9 50%, #315EEA 100%)',
          }}
        />
        <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: 'rgba(193, 61, 124, 0.12)',
                borderColor: 'rgba(193, 61, 124, 0.28)',
                color: '#C13D7C',
              }}
            >
              <BookMarked className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
                Daily Journal
              </h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                Record what you studied, key learnings, challenges, improvements, and priorities for tomorrow with calendar history.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) handleSelectDate(e.target.value);
              }}
              className="input-control px-3 py-2 text-xs"
              aria-label="Select journal date"
            />
            {selectedDate !== todayKey && (
              <button
                type="button"
                onClick={() => handleSelectDate(todayKey)}
                className="btn-press accent-bg rounded-xl px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
              >
                Go to Today
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-zinc-200/60 border-t border-zinc-200/70 dark:divide-white/[0.06] dark:border-white/[0.07]">
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Journal Entries</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-zinc-900 tabular-nums dark:text-zinc-50">
              {stats.total}
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">This Month</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-[#C13D7C] tabular-nums">
              {stats.thisMonthCount}
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Avg Energy</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-[#159653] tabular-nums">
              {stats.avgEnergy}
              {stats.avgEnergy !== '—' && <span className="text-xs font-normal text-zinc-400"> / 5</span>}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Spacious Journal Editor */}
        <form
          onSubmit={handleSave}
          className="surface-card space-y-5 p-6 lg:col-span-7 xl:col-span-8"
        >
          {/* Date & Timestamps Bar */}
          <div className="flex flex-col gap-3 border-b border-zinc-200/70 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/[0.07]">
            <div>
              <p className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                {formatFullDate(selectedDate)}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>{formatDateLabel(selectedDate)}</span>
                {loggedSecondsOnSelectedDate > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-medium text-[#315EEA] tabular-nums">
                      {formatDuration(loggedSecondsOnSelectedDate)} studied on this date
                    </span>
                  </>
                )}
                {existingEntry ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3 w-3" strokeWidth={1.75} />
                      Updated{' '}
                      {new Date(existingEntry.updatedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>New entry</span>
                  </>
                )}
              </div>
            </div>

            {existingEntry && (
              confirmDeleteDate === selectedDate ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDeleteEntry(selectedDate)}
                    className="btn-press rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteDate(null)}
                    className="btn-press px-2.5 py-1.5 text-xs text-zinc-500"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteDate(selectedDate)}
                  className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-500 hover:border-red-400/50 hover:text-red-500 dark:border-white/10 dark:text-zinc-400"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Delete Entry
                </button>
              )
            )}
          </div>

          {/* Mood & Energy */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Study Mood</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {MOODS.map((m) => {
                  const Icon = m.icon;
                  const active = mood === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMood(m.id)}
                      className={`btn-press inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-transparent text-white shadow-xs'
                          : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.05]'
                      }`}
                      style={active ? { backgroundColor: m.color } : undefined}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Energy Level <span className="font-mono tabular-nums">({energy}/5)</span>
              </p>
              <div className="mt-2 flex gap-1.5">
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setEnergy(lvl)}
                    className={`btn-press h-8 w-8 rounded-xl border font-mono text-xs font-bold tabular-nums ${
                      energy === lvl
                        ? 'accent-bg border-transparent text-white'
                        : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Spacious Reflection Sections */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <BookOpen className="h-3.5 w-3.5 text-[#315EEA]" strokeWidth={1.75} />
                Topics Studied
              </label>
              <textarea
                rows={3}
                value={topicsStudied}
                onChange={(e) => setTopicsStudied(e.target.value)}
                placeholder="Chapters, exercises, and topics covered today..."
                className="input-control w-full px-3.5 py-2.5 text-sm leading-relaxed"
              />
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <Lightbulb className="h-3.5 w-3.5 text-[#078C99]" strokeWidth={1.75} />
                Today&apos;s Learning &amp; What I Learned
              </label>
              <textarea
                rows={3}
                value={todaysLearning}
                onChange={(e) => setTodaysLearning(e.target.value)}
                placeholder="Key concepts that clicked, formulas mastered, or new insights..."
                className="input-control w-full px-3.5 py-2.5 text-sm leading-relaxed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <Award className="h-3.5 w-3.5 text-[#159653]" strokeWidth={1.75} />
                Daily Achievements &amp; Wins
              </label>
              <textarea
                rows={3}
                value={achievements || wins}
                onChange={(e) => {
                  setAchievements(e.target.value);
                  setWins(e.target.value);
                }}
                placeholder="Targets completed, mock paper milestones, or study discipline kept..."
                className="input-control w-full px-3.5 py-2.5 text-sm leading-relaxed"
              />
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <ShieldAlert className="h-3.5 w-3.5 text-rose-500" strokeWidth={1.75} />
                Difficulties Encountered
              </label>
              <textarea
                rows={3}
                value={challenges}
                onChange={(e) => setChallenges(e.target.value)}
                placeholder="Tricky questions, weak topics, distractions, or unresolved doubts..."
                className="input-control w-full px-3.5 py-2.5 text-sm leading-relaxed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <TrendingUp className="h-3.5 w-3.5 text-amber-500" strokeWidth={1.75} />
                What I Should Improve
              </label>
              <textarea
                rows={2}
                value={whatToImprove}
                onChange={(e) => setWhatToImprove(e.target.value)}
                placeholder="Speed, accuracy, revision habits, or focus routines to refine..."
                className="input-control w-full px-3.5 py-2.5 text-sm leading-relaxed"
              />
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <Compass className="h-3.5 w-3.5 text-[#8051C9]" strokeWidth={1.75} />
                Tomorrow&apos;s Priorities
              </label>
              <textarea
                rows={2}
                value={tomorrowFocus}
                onChange={(e) => setTomorrowFocus(e.target.value)}
                placeholder="Top 1–3 focus goals for your next study day..."
                className="input-control w-full px-3.5 py-2.5 text-sm leading-relaxed"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <PenLine className="h-3.5 w-3.5 text-[#C13D7C]" strokeWidth={1.75} />
              Personal Reflections
            </label>
            <textarea
              rows={4}
              value={freeNotes}
              onChange={(e) => setFreeNotes(e.target.value)}
              placeholder="Write freely about your mindset, confidence, and anything else from today..."
              className="input-control w-full px-4 py-3 text-sm leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-between border-t border-zinc-200/70 pt-4 dark:border-white/[0.07]">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Stored privately in your local journal archive.
            </p>
            <button
              type="submit"
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold text-white"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              {existingEntry ? 'Update Journal Entry' : 'Save Journal Entry'}
            </button>
          </div>
        </form>

        {/* Right Column: Monthly Calendar + Searchable Journal History */}
        <aside className="space-y-5 lg:col-span-5 xl:col-span-4">
          {/* Monthly Calendar View */}
          <section className="surface-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarIcon className="h-4 w-4 text-[#C13D7C]" strokeWidth={1.75} />
                <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  {monthLabel}
                </h2>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(-1)}
                  className="btn-press rounded-lg border border-zinc-200 p-1 text-zinc-500 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.06]"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(1)}
                  className="btn-press rounded-lg border border-zinc-200 p-1 text-zinc-500 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.06]"
                  aria-label="Next month"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-zinc-400">
              {WEEKDAYS.map((w) => (
                <span key={w} className="py-1">
                  {w}
                </span>
              ))}
            </div>

            <div className="mt-1 grid grid-cols-7 gap-1">
              {calendarDays.map((cell, idx) => {
                if (!cell) return <div key={`empty_${idx}`} className="h-9" />;
                const entry = entryMap.get(cell.dateKey);
                const moodColor = entry
                  ? MOODS.find((m) => m.id === entry.mood)?.color ?? '#315EEA'
                  : null;
                const isSelected = cell.dateKey === selectedDate;
                const isToday = cell.dateKey === todayKey;
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleSelectDate(cell.dateKey)}
                    className={`btn-press relative flex h-9 flex-col items-center justify-center rounded-lg font-mono text-xs tabular-nums transition-colors ${
                      isSelected
                        ? 'accent-bg font-bold text-white'
                        : isToday
                          ? 'border border-[var(--accent)] font-semibold text-[var(--accent)]'
                          : entry
                            ? 'bg-zinc-100/90 font-semibold text-zinc-900 hover:bg-zinc-200/80 dark:bg-white/[0.07] dark:text-zinc-100 dark:hover:bg-white/[0.12]'
                            : 'text-zinc-500 hover:bg-zinc-100/60 dark:text-zinc-400 dark:hover:bg-white/[0.04]'
                    }`}
                    title={entry ? `${cell.dateKey} · ${entry.mood}` : cell.dateKey}
                  >
                    <span>{cell.day}</span>
                    {moodColor && (
                      <span
                        className="mt-0.5 h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: isSelected ? '#ffffff' : moodColor }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Searchable Journal History */}
          <section className="surface-card space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                Journal History
              </h2>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {filteredHistory.length} saved
              </span>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search entries..."
                  className="input-control w-full py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={moodFilter}
                onChange={(e) => setMoodFilter(e.target.value as 'all' | JournalMood)}
                className="input-control px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Moods</option>
                {MOODS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                <BookMarked className="mx-auto mb-2 h-6 w-6 text-zinc-300 dark:text-zinc-600" strokeWidth={1.75} />
                {journals.length === 0
                  ? 'No journal entries saved yet.'
                  : 'No entries match your search.'}
              </div>
            ) : (
              <ul className="max-h-[420px] space-y-2.5 overflow-y-auto pr-0.5">
                {filteredHistory.map((entry) => {
                  const moodMeta = MOODS.find((m) => m.id === entry.mood) ?? MOODS[0];
                  const MoodIcon = moodMeta.icon;
                  const excerpt =
                    entry.topicsStudied ||
                    entry.todaysLearning ||
                    entry.achievements ||
                    entry.wins ||
                    entry.tomorrowFocus ||
                    entry.freeNotes;

                  return (
                    <li key={entry.date}>
                      <div
                        className={`rounded-xl border p-3 transition-colors ${
                          entry.date === selectedDate
                            ? 'accent-border accent-soft-bg'
                            : 'border-zinc-200/70 hover:bg-zinc-50 dark:border-white/[0.07] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectDate(entry.date)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="font-mono text-xs font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                              {entry.date} · {formatDateLabel(entry.date)}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span
                                className="inline-flex items-center gap-1 font-semibold"
                                style={{ color: moodMeta.color }}
                              >
                                <MoodIcon className="h-3 w-3" strokeWidth={1.75} />
                                {moodMeta.label}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">Energy {entry.energy}/5</span>
                            </div>
                          </button>

                          {confirmDeleteDate === entry.date ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteEntry(entry.date)}
                                className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDate(null)}
                                className="px-1 text-[10px] text-zinc-400"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDate(entry.date)}
                              className="rounded p-1 text-zinc-400 hover:text-red-500"
                              aria-label={`Delete entry ${entry.date}`}
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                          )}
                        </div>

                        {excerpt && (
                          <button
                            type="button"
                            onClick={() => handleSelectDate(entry.date)}
                            className="mt-1.5 block w-full truncate text-left text-[11px] text-zinc-600 dark:text-zinc-300"
                          >
                            {excerpt}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};
