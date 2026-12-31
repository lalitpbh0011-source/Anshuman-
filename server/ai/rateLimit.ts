export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

interface ClientBucket {
  timestamps: number[];
  activeStreams: number;
}

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 20;
const MAX_CONCURRENT_STREAMS_PER_IP = 3;
const MAX_TRACKED_CLIENTS = 1_000;

const buckets = new Map<string, ClientBucket>();

function pruneStale(now: number) {
  if (buckets.size < MAX_TRACKED_CLIENTS) return;
  for (const [key, bucket] of buckets) {
    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < WINDOW_MS);
    if (bucket.timestamps.length === 0 && bucket.activeStreams === 0) {
      buckets.delete(key);
    }
  }
}

export function extractClientKey(reqIp: string | undefined, forwardedFor: string | undefined): string {
  const firstForwarded =
    typeof forwardedFor === 'string' ? forwardedFor.split(',')[0]?.trim() : '';
  const candidate = firstForwarded || reqIp || 'local';
  return candidate.slice(0, 64);
}

export function acquireChatSlot(clientKey: string): RateLimitDecision & { release: () => void } {
  const now = Date.now();
  pruneStale(now);

  let bucket = buckets.get(clientKey);
  if (!bucket) {
    bucket = { timestamps: [], activeStreams: 0 };
    buckets.set(clientKey, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < WINDOW_MS);

  if (bucket.activeStreams >= MAX_CONCURRENT_STREAMS_PER_IP) {
    return {
      allowed: false,
      retryAfterSeconds: 3,
      release: () => {},
    };
  }

  if (bucket.timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000));
    return {
      allowed: false,
      retryAfterSeconds,
      release: () => {},
    };
  }

  bucket.timestamps.push(now);
  bucket.activeStreams += 1;

  let released = false;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    release: () => {
      if (released) return;
      released = true;
      const current = buckets.get(clientKey);
      if (current && current.activeStreams > 0) {
        current.activeStreams -= 1;
      }
    },
  };
}

/**
 * Operational logging without recording private message contents, prompts, or secrets.
 */
export function logPodEvent(meta: {
  outcome: 'ok' | 'aborted' | 'error' | 'rate_limited' | 'invalid';
  status: number;
  durationMs: number;
  model: string;
  lang?: string;
  turns?: number;
  outputChars?: number;
  errorCode?: string;
}): void {
  const parts = [
    `[pod-chat]`,
    `outcome=${meta.outcome}`,
    `status=${meta.status}`,
    `ms=${meta.durationMs}`,
    `model=${meta.model}`,
  ];
  if (meta.lang) parts.push(`lang=${meta.lang}`);
  if (meta.turns !== undefined) parts.push(`turns=${meta.turns}`);
  if (meta.outputChars !== undefined) parts.push(`outChars=${meta.outputChars}`);
  if (meta.errorCode) parts.push(`code=${meta.errorCode}`);
  console.log(parts.join(' '));
}

const VOICE_WINDOW_MS = 60_000;
const VOICE_MAX_REQUESTS_PER_WINDOW = 60;
const VOICE_MAX_CONCURRENT_PER_IP = 4;
const voiceBuckets = new Map<string, ClientBucket>();

export function acquireVoiceSlot(clientKey: string): RateLimitDecision & { release: () => void } {
  const now = Date.now();
  if (voiceBuckets.size >= MAX_TRACKED_CLIENTS) {
    for (const [key, b] of voiceBuckets) {
      b.timestamps = b.timestamps.filter((ts) => now - ts < VOICE_WINDOW_MS);
      if (b.timestamps.length === 0 && b.activeStreams === 0) {
        voiceBuckets.delete(key);
      }
    }
  }

  let bucket = voiceBuckets.get(clientKey);
  if (!bucket) {
    bucket = { timestamps: [], activeStreams: 0 };
    voiceBuckets.set(clientKey, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < VOICE_WINDOW_MS);

  if (bucket.activeStreams >= VOICE_MAX_CONCURRENT_PER_IP) {
    return { allowed: false, retryAfterSeconds: 2, release: () => {} };
  }

  if (bucket.timestamps.length >= VOICE_MAX_REQUESTS_PER_WINDOW) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((VOICE_WINDOW_MS - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSeconds, release: () => {} };
  }

  bucket.timestamps.push(now);
  bucket.activeStreams += 1;

  let released = false;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    release: () => {
      if (released) return;
      released = true;
      const current = voiceBuckets.get(clientKey);
      if (current && current.activeStreams > 0) {
        current.activeStreams -= 1;
      }
    },
  };
}

export function logVoiceEvent(meta: {
  kind: 'tts' | 'stt';
  outcome: 'ok' | 'aborted' | 'error' | 'rate_limited' | 'invalid';
  status: number;
  durationMs: number;
  model: string;
  cached?: boolean;
  bytes?: number;
  errorCode?: string;
}): void {
  const parts = [
    `[pod-${meta.kind}]`,
    `outcome=${meta.outcome}`,
    `status=${meta.status}`,
    `ms=${meta.durationMs}`,
    `model=${meta.model}`,
  ];
  if (meta.cached !== undefined) parts.push(`cached=${meta.cached}`);
  if (meta.bytes !== undefined) parts.push(`bytes=${meta.bytes}`);
  if (meta.errorCode) parts.push(`code=${meta.errorCode}`);
  console.log(parts.join(' '));
}
