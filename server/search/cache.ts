import type { ResearchBundle, ResearchMode, SearchIntentCategory } from './types.ts';

interface CacheEntry {
  bundle: ResearchBundle;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 80;
const SHORT_TTL_MS = 2 * 60 * 1000; // News, releases, circulars, time-sensitive queries
const STANDARD_TTL_MS = 10 * 60 * 1000; // Docs, encyclopedia, research

const cache = new Map<string, CacheEntry>();

function normalizeKey(params: {
  query: string;
  mode: ResearchMode;
  intent: SearchIntentCategory;
}): string {
  const cleanQ = params.query.toLowerCase().replace(/\s+/g, ' ').trim();
  return `${params.mode}::${params.intent}::${cleanQ}`;
}

export function getCachedResearch(params: {
  query: string;
  mode: ResearchMode;
  intent: SearchIntentCategory;
  timeSensitive: boolean;
  bypassCache?: boolean;
}): ResearchBundle | null {
  if (params.bypassCache) return null;

  // Strictly time-sensitive phrasing ("right now", "today", "just happened") skips cache.
  if (/\b(right now|breaking|today|live score|current price)\b/i.test(params.query)) {
    return null;
  }

  const key = normalizeKey(params);
  const entry = cache.get(key);
  if (!entry) return null;

  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }

  // Refresh LRU order
  cache.delete(key);
  cache.set(key, entry);

  return {
    ...entry.bundle,
    cached: true,
  };
}

export function setCachedResearch(
  params: {
    query: string;
    mode: ResearchMode;
    intent: SearchIntentCategory;
    timeSensitive: boolean;
  },
  bundle: ResearchBundle
): void {
  if (!bundle.performed || bundle.status !== 'ok' || bundle.sources.length === 0) {
    return;
  }

  const ttl =
    params.timeSensitive ||
    params.intent === 'news_events' ||
    params.intent === 'cbse_official' ||
    params.intent === 'software_version'
      ? SHORT_TTL_MS
      : STANDARD_TTL_MS;

  const key = normalizeKey(params);
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }

  cache.set(key, {
    bundle,
    expiresAt: Date.now() + ttl,
  });
}

export function clearResearchCacheForTests(): void {
  cache.clear();
}
