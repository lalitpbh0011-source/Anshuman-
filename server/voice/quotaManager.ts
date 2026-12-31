import crypto from 'crypto';
import type { VoiceErrorCode } from './types.ts';

export type QuotaScope = 'none' | 'rpm' | 'daily';
export type ModelQuotaState = 'ready' | 'rate_limited' | 'daily_exhausted';

export interface ParsedQuotaDetails {
  scope: QuotaScope;
  retryAfterMs: number;
  resetAtMs: number | null;
  limitSummary: string;
}

export interface ModelQuotaSnapshot {
  model: string;
  state: ModelQuotaState;
  scope: QuotaScope;
  retryAfterSeconds: number;
  resetAt: string | null;
  consecutiveFailures: number;
  lastErrorAt: string | null;
}

export interface VoiceQuotaSnapshot {
  state: ModelQuotaState;
  scope: QuotaScope;
  retryAfterSeconds: number;
  resetAt: string | null;
  consecutiveFailures: number;
  explanation: string;
  billingNote: string;
  models: ModelQuotaSnapshot[];
}

interface InternalModelEntry {
  state: ModelQuotaState;
  scope: QuotaScope;
  blockedUntilMs: number;
  consecutiveFailures: number;
  lastErrorAtMs: number | null;
  lastMessage: string;
}

const DEFAULT_RPM_BASE_MS = 2_000;
const DEFAULT_RPM_MAX_MS = 60_000;
const MAX_DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MIN_DAILY_COOLDOWN_MS = 10 * 60 * 1000;
const CIRCUIT_BREAKER_THRESHOLD = 3;
const CIRCUIT_BREAKER_PAUSE_MS = 90_000;

/**
 * Parse human-readable retry durations emitted by Gemini API, e.g.:
 * "Please retry in 23h18m24s", "retry in 42.5s", "retryDelay: 60s", or HTTP Retry-After seconds.
 */
export function parseRetryDurationMs(rawText: string, retryAfterHeaderSec?: number): number | null {
  if (typeof retryAfterHeaderSec === 'number' && Number.isFinite(retryAfterHeaderSec) && retryAfterHeaderSec > 0) {
    return Math.min(MAX_DAILY_COOLDOWN_MS, Math.ceil(retryAfterHeaderSec * 1000));
  }

  const hmsMatch = rawText.match(/retry\s*(?:in|after)\s*(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const hours = Number(hmsMatch[1] ?? 0);
    const mins = Number(hmsMatch[2] ?? 0);
    const secs = Number(hmsMatch[3] ?? 0);
    const totalMs = Math.ceil((hours * 3600 + mins * 60 + secs) * 1000);
    if (totalMs > 0) {
      return Math.min(MAX_DAILY_COOLDOWN_MS, totalMs);
    }
  }

  const retryDelayMatch = rawText.match(/retryDelay["']?\s*:\s*["']?(\d+(?:\.\d+)?)s/i);
  if (retryDelayMatch) {
    const secs = Number(retryDelayMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(MAX_DAILY_COOLDOWN_MS, Math.ceil(secs * 1000));
    }
  }

  return null;
}

/**
 * Distinguish daily quota exhaustion (e.g. "10 requests per day on Free Tier")
 * from temporary per-minute rate limits or transient concurrency throttling.
 */
export function classifyQuotaFailure(
  rawMessage: string,
  consecutiveFailures: number,
  retryAfterHeaderSec?: number
): ParsedQuotaDetails {
  const lower = rawMessage.toLowerCase();
  const parsedDurationMs = parseRetryDurationMs(rawMessage, retryAfterHeaderSec);

  const looksDaily =
    /per\s*day|rpd|daily|perday|free\s*tier|limit:\s*10\s*requests/i.test(rawMessage) ||
    (parsedDurationMs !== null && parsedDurationMs >= MIN_DAILY_COOLDOWN_MS);

  if (looksDaily) {
    // Use provider retry window or fall back to next UTC midnight bounded to [15m, 24h]
    let dailyWaitMs = parsedDurationMs ?? 0;
    if (dailyWaitMs < MIN_DAILY_COOLDOWN_MS) {
      const now = new Date();
      const nextUtcMidnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
        0,
        1,
        0
      );
      dailyWaitMs = Math.max(MIN_DAILY_COOLDOWN_MS, Math.min(MAX_DAILY_COOLDOWN_MS, nextUtcMidnight - now.getTime()));
    }
    return {
      scope: 'daily',
      retryAfterMs: dailyWaitMs,
      resetAtMs: Date.now() + dailyWaitMs,
      limitSummary: 'Daily Gemini voice synthesis quota reached on the current API tier.',
    };
  }

  // Temporary RPM / TPM / concurrency limit: bounded exponential backoff with jitter
  const expMs = Math.min(DEFAULT_RPM_MAX_MS, DEFAULT_RPM_BASE_MS * Math.pow(2, Math.max(0, consecutiveFailures - 1)));
  const jitteredMs = Math.round(expMs * (0.75 + Math.random() * 0.5));
  const circuitPauseMs =
    consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD ? Math.max(jitteredMs, CIRCUIT_BREAKER_PAUSE_MS) : jitteredMs;
  const retryAfterMs = parsedDurationMs ? Math.max(parsedDurationMs, circuitPauseMs) : circuitPauseMs;

  const isConcurrencyOrRpm = lower.includes('rate') || lower.includes('minute') || lower.includes('rpm') || lower.includes('429');
  return {
    scope: 'rpm',
    retryAfterMs,
    resetAtMs: Date.now() + retryAfterMs,
    limitSummary: isConcurrencyOrRpm
      ? 'Gemini voice requests are temporarily rate limited. Waiting briefly before retrying.'
      : 'Voice synthesis is temporarily throttled. Please wait a moment before retrying.',
  };
}

class GeminiVoiceQuotaManager {
  private keyFingerprint: string | null = null;
  private entries = new Map<string, InternalModelEntry>();

  private ensureKeyFingerprint(apiKey: string | undefined): void {
    const trimmed = apiKey?.trim() ?? '';
    const nextFp = trimmed
      ? crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 16)
      : 'missing';
    if (this.keyFingerprint !== null && this.keyFingerprint !== nextFp) {
      // API key changed or upgraded -> clear stale quota locks immediately
      this.entries.clear();
    }
    this.keyFingerprint = nextFp;
  }

  private getOrCreate(model: string): InternalModelEntry {
    let entry = this.entries.get(model);
    if (!entry) {
      entry = {
        state: 'ready',
        scope: 'none',
        blockedUntilMs: 0,
        consecutiveFailures: 0,
        lastErrorAtMs: null,
        lastMessage: '',
      };
      this.entries.set(model, entry);
    }
    return entry;
  }

  private refreshIfExpired(entry: InternalModelEntry, now: number): void {
    if (entry.state !== 'ready' && entry.blockedUntilMs > 0 && now >= entry.blockedUntilMs) {
      entry.state = 'ready';
      entry.scope = 'none';
      entry.blockedUntilMs = 0;
    }
  }

  public canAttemptModel(
    model: string,
    apiKey: string | undefined
  ): { allowed: true } | { allowed: false; code: VoiceErrorCode; retryAfterSeconds: number; scope: QuotaScope; message: string } {
    this.ensureKeyFingerprint(apiKey);
    const now = Date.now();
    const entry = this.getOrCreate(model);
    this.refreshIfExpired(entry, now);

    if (entry.state === 'ready') {
      return { allowed: true };
    }

    const retryAfterSeconds = Math.max(1, Math.ceil((entry.blockedUntilMs - now) / 1000));
    if (entry.state === 'daily_exhausted') {
      return {
        allowed: false,
        code: 'DAILY_QUOTA_EXHAUSTED',
        retryAfterSeconds,
        scope: 'daily',
        message: 'Daily Gemini voice quota is exhausted on the current API tier.',
      };
    }

    return {
      allowed: false,
      code: 'RATE_LIMITED',
      retryAfterSeconds,
      scope: 'rpm',
      message: `Gemini voice is temporarily rate limited. Retry in ${retryAfterSeconds}s.`,
    };
  }

  public recordSuccess(model: string, apiKey: string | undefined): void {
    this.ensureKeyFingerprint(apiKey);
    const entry = this.getOrCreate(model);
    entry.state = 'ready';
    entry.scope = 'none';
    entry.blockedUntilMs = 0;
    entry.consecutiveFailures = 0;
    entry.lastMessage = '';
  }

  public recordQuotaFailure(
    model: string,
    rawMessage: string,
    apiKey: string | undefined,
    retryAfterHeaderSec?: number
  ): ParsedQuotaDetails {
    this.ensureKeyFingerprint(apiKey);
    const entry = this.getOrCreate(model);
    entry.consecutiveFailures += 1;
    entry.lastErrorAtMs = Date.now();

    const classified = classifyQuotaFailure(
      rawMessage,
      entry.consecutiveFailures,
      retryAfterHeaderSec
    );
    entry.state = classified.scope === 'daily' ? 'daily_exhausted' : 'rate_limited';
    entry.scope = classified.scope;
    entry.blockedUntilMs = Date.now() + classified.retryAfterMs;
    entry.lastMessage = classified.limitSummary;
    return classified;
  }

  public recordTransientFailure(model: string, apiKey: string | undefined): void {
    this.ensureKeyFingerprint(apiKey);
    const entry = this.getOrCreate(model);
    entry.consecutiveFailures += 1;
    entry.lastErrorAtMs = Date.now();
    if (entry.consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      entry.state = 'rate_limited';
      entry.scope = 'rpm';
      entry.blockedUntilMs = Date.now() + CIRCUIT_BREAKER_PAUSE_MS;
      entry.lastMessage = 'Voice service hit consecutive errors and paused briefly to avoid retries.';
    }
  }

  /**
   * Allow manual user retry only for temporary rate limits or expired daily windows.
   * Returns false if a daily quota lock is still active.
   */
  public requestManualReset(models: string[], apiKey: string | undefined): {
    resetAllowed: boolean;
    snapshot: VoiceQuotaSnapshot;
  } {
    this.ensureKeyFingerprint(apiKey);
    const now = Date.now();
    let anyDailyLocked = false;
    let resetSomething = false;

    for (const model of models) {
      const entry = this.getOrCreate(model);
      this.refreshIfExpired(entry, now);
      if (entry.state === 'daily_exhausted' && entry.blockedUntilMs > now) {
        anyDailyLocked = true;
      } else if (entry.state === 'rate_limited' || entry.consecutiveFailures > 0) {
        entry.state = 'ready';
        entry.scope = 'none';
        entry.blockedUntilMs = 0;
        entry.consecutiveFailures = 0;
        resetSomething = true;
      }
    }

    return {
      resetAllowed: !anyDailyLocked || resetSomething,
      snapshot: this.getSnapshot(models, apiKey),
    };
  }

  public getSnapshot(models: string[], apiKey: string | undefined): VoiceQuotaSnapshot {
    this.ensureKeyFingerprint(apiKey);
    const now = Date.now();

    const modelSnapshots: ModelQuotaSnapshot[] = models.map((model) => {
      const entry = this.getOrCreate(model);
      this.refreshIfExpired(entry, now);
      const retryAfterSeconds =
        entry.state !== 'ready' && entry.blockedUntilMs > now
          ? Math.max(1, Math.ceil((entry.blockedUntilMs - now) / 1000))
          : 0;
      return {
        model,
        state: entry.state,
        scope: entry.scope,
        retryAfterSeconds,
        resetAt: entry.blockedUntilMs > now ? new Date(entry.blockedUntilMs).toISOString() : null,
        consecutiveFailures: entry.consecutiveFailures,
        lastErrorAt: entry.lastErrorAtMs ? new Date(entry.lastErrorAtMs).toISOString() : null,
      };
    });

    const anyReady = modelSnapshots.some((m) => m.state === 'ready');
    const allDaily = modelSnapshots.length > 0 && modelSnapshots.every((m) => m.state === 'daily_exhausted');
    const minWaitSec = modelSnapshots.reduce((min, m) => {
      if (m.state === 'ready') return 0;
      return min === 0 ? m.retryAfterSeconds : Math.min(min, m.retryAfterSeconds);
    }, 0);
    const maxFailures = modelSnapshots.reduce((max, m) => Math.max(max, m.consecutiveFailures), 0);

    const earliestResetMs = modelSnapshots.reduce<number | null>((earliest, m) => {
      if (!m.resetAt) return earliest;
      const ms = Date.parse(m.resetAt);
      if (Number.isNaN(ms)) return earliest;
      return earliest === null ? ms : Math.min(earliest, ms);
    }, null);

    if (anyReady) {
      return {
        state: 'ready',
        scope: 'none',
        retryAfterSeconds: 0,
        resetAt: null,
        consecutiveFailures: 0,
        explanation: 'Gemini neural voice synthesis is ready.',
        billingNote:
          'Free Tier includes 10 TTS requests/day per model. Add a billing-enabled GEMINI_API_KEY in Secrets for higher daily voice limits.',
        models: modelSnapshots,
      };
    }

    if (allDaily) {
      return {
        state: 'daily_exhausted',
        scope: 'daily',
        retryAfterSeconds: minWaitSec,
        resetAt: earliestResetMs ? new Date(earliestResetMs).toISOString() : null,
        consecutiveFailures: maxFailures,
        explanation:
          'Gemini daily voice quota (Free Tier 10/day) is exhausted. Use a fallback voice or continue in Text-Only Mode.',
        billingNote:
          'To restore Gemini neural voice immediately, configure a billing-enabled GEMINI_API_KEY in AI Studio Secrets (or configure a fallback TTS key in .env).',
        models: modelSnapshots,
      };
    }

    return {
      state: 'rate_limited',
      scope: 'rpm',
      retryAfterSeconds: minWaitSec,
      resetAt: earliestResetMs ? new Date(earliestResetMs).toISOString() : null,
      consecutiveFailures: maxFailures,
      explanation: `Gemini voice hit a temporary per-minute rate limit. Wait ${minWaitSec}s or use a fallback voice.`,
      billingNote:
        'Temporary rate limits clear automatically after cooldown. Avoid rapid replay clicks during busy sessions.',
      models: modelSnapshots,
    };
  }
}

export const geminiVoiceQuotaManager = new GeminiVoiceQuotaManager();
