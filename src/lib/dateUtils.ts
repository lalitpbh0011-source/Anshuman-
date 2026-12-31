import type { StudySession } from '../types/study';

/** Returns local calendar date in YYYY-MM-DD format */
export function getLocalDateKey(input: Date | number = new Date()): string {
  const d = typeof input === 'number' ? new Date(input) : input;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Shifts a YYYY-MM-DD date string by delta days in local time */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateKey(dt);
}

/** Start of local day in epoch ms */
export function getStartOfLocalDay(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/** Formats duration in seconds to human readable form (e.g. "2h 15m", "42m", "0m") */
export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${mins}m`;
}

/** Formats duration in seconds to precise HH:MM:SS or MM:SS */
export function formatClockSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Formats epoch ms to readable time */
export function formatTime(ts: number, format: '12h' | '24h' = '12h'): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: format === '12h',
  });
}

/** Formats YYYY-MM-DD into a friendly label like "Today", "Yesterday", or "Mon, Dec 29" */
export function formatDateLabel(dateKey: string): string {
  const today = getLocalDateKey();
  const yesterday = shiftDateKey(today, -1);
  if (dateKey === today) return 'Today';
  if (dateKey === yesterday) return 'Yesterday';
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/** Formats YYYY-MM-DD into full display date */
export function formatFullDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** Returns YYYY-MM-DD for the Monday starting the week of dateKey */
export function getWeekStartKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diff);
  return getLocalDateKey(dt);
}

/**
 * Splits active study intervals across local midnight boundaries so that a
 * focus session running from 23:50 to 00:15 records 10m on day 1 and 15m on day 2.
 */
export function splitIntervalsByLocalDate(
  intervals: Array<{ start: number; end: number }>
): Array<{ date: string; startTimestamp: number; endTimestamp: number; durationSeconds: number }> {
  const byDate = new Map<
    string,
    { startTimestamp: number; endTimestamp: number; durationMs: number }
  >();

  for (const interval of intervals) {
    let cursor = interval.start;
    const end = interval.end;
    if (!Number.isFinite(cursor) || !Number.isFinite(end) || end <= cursor) continue;

    while (cursor < end) {
      const dateKey = getLocalDateKey(cursor);
      const nextMidnight = getStartOfLocalDay(shiftDateKey(dateKey, 1));
      const sliceEnd = Math.min(end, nextMidnight);
      const sliceMs = sliceEnd - cursor;

      const existing = byDate.get(dateKey);
      if (!existing) {
        byDate.set(dateKey, {
          startTimestamp: cursor,
          endTimestamp: sliceEnd,
          durationMs: sliceMs,
        });
      } else {
        existing.startTimestamp = Math.min(existing.startTimestamp, cursor);
        existing.endTimestamp = Math.max(existing.endTimestamp, sliceEnd);
        existing.durationMs += sliceMs;
      }

      cursor = sliceEnd;
    }
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, info]) => ({
      date,
      startTimestamp: info.startTimestamp,
      endTimestamp: info.endTimestamp,
      durationSeconds: Math.round(info.durationMs / 1000),
    }))
    .filter((item) => item.durationSeconds > 0);
}

/**
 * Computes consecutive study streak ending today (or yesterday if nothing logged today yet).
 * Requires at least 60 seconds of real study on a day to count.
 */
export function calculateStudyStreak(sessions: StudySession[], todayKey: string = getLocalDateKey()): number {
  const secondsByDate = new Map<string, number>();
  for (const s of sessions) {
    secondsByDate.set(s.date, (secondsByDate.get(s.date) ?? 0) + s.durationSeconds);
  }

  const hasStudied = (dateKey: string) => (secondsByDate.get(dateKey) ?? 0) >= 60;

  let cursor = todayKey;
  if (!hasStudied(cursor)) {
    cursor = shiftDateKey(todayKey, -1);
    if (!hasStudied(cursor)) return 0;
  }

  let streak = 0;
  while (hasStudied(cursor)) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
    if (streak > 3650) break;
  }
  return streak;
}

/** Chapter completion percentage based on 5 study milestones */
export function calculateChapterProgress(ch: {
  ncertDone: boolean;
  notesDone: boolean;
  practiceDone: boolean;
  pyqDone: boolean;
  testDone: boolean;
}): number {
  let done = 0;
  if (ch.ncertDone) done += 1;
  if (ch.notesDone) done += 1;
  if (ch.practiceDone) done += 1;
  if (ch.pyqDone) done += 1;
  if (ch.testDone) done += 1;
  return Math.round((done / 5) * 100);
}

/** Generates a safe unique ID */
export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Escapes CSV fields safely (mitigates formula injection as well) */
export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}
