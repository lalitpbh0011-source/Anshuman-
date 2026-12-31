import dns from 'dns/promises';
import net from 'net';

const ALLOWED_SCHEMES = new Set(['http:', 'https:']);

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
]);

export function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateOrReservedIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('::ffff:')) {
    const v4 = lower.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIPv4(v4);
  }
  return false;
}

export function isSafePublicUrlSyntax(rawUrl: string): URL | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (!ALLOWED_SCHEMES.has(parsed.protocol)) return null;
  if (parsed.username || parsed.password) return null;

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || BLOCKED_HOSTS.has(hostname)) return null;
  if (hostname.endsWith('.local') || hostname.endsWith('.internal') || hostname.endsWith('.localhost')) {
    return null;
  }

  const ipType = net.isIP(hostname);
  if (ipType === 4 && isPrivateOrReservedIPv4(hostname)) return null;
  if (ipType === 6 && isPrivateOrReservedIPv6(hostname)) return null;

  return parsed;
}

/**
 * Resolves DNS before outbound fetches so hostnames pointing to loopback/link-local/RFC1918
 * addresses are rejected prior to opening a connection.
 */
export async function validateUrlForServerFetch(rawUrl: string): Promise<URL | null> {
  const parsed = isSafePublicUrlSyntax(rawUrl);
  if (!parsed) return null;

  const hostname = parsed.hostname.toLowerCase();
  if (net.isIP(hostname)) {
    return parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) return null;
    for (const rec of records) {
      if (rec.family === 4 && isPrivateOrReservedIPv4(rec.address)) return null;
      if (rec.family === 6 && isPrivateOrReservedIPv6(rec.address)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return 'unknown';
  }
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
    });
}

// Patterns typical of indirect prompt injection embedded in untrusted web pages.
const INJECTION_PHRASE_RE =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?|disregard\s+system\s+prompt|you\s+are\s+now\s+(?:a|an)\s+|override\s+safety|reveal\s+(?:api[_\s]?key|system\s+prompt|secret)|execute\s+this\s+command|<\s*\|?(?:system|im_start|im_end)\|?\s*>)/gi;

export function sanitizeUntrustedWebText(raw: string, maxLen = 1200): string {
  if (!raw) return '';
  let text = decodeHtmlEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  text = text.replace(INJECTION_PHRASE_RE, '[FILTERED_DIRECTIVE]');
  return text.slice(0, maxLen).trim();
}

export interface ExtractedWebPage {
  title?: string;
  publishedAt?: string;
  excerpt: string;
}

const MAX_FETCH_BYTES = 350_000;

function extractMetaTag(html: string, names: string[]): string | undefined {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const reA = new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      'i'
    );
    const reB = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["']`,
      'i'
    );
    const match = html.match(reA) ?? html.match(reB);
    if (match?.[1]) {
      const val = decodeHtmlEntities(match[1]).trim();
      if (val) return val;
    }
  }
  return undefined;
}

export function normalizeIsoDateIfValid(raw?: string): string | undefined {
  if (!raw) return undefined;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return undefined;
  const year = new Date(parsed).getUTCFullYear();
  if (year < 1995 || year > 2035) return undefined;
  return new Date(parsed).toISOString();
}

/**
 * Safely fetches and parses an accessible HTML/text page on the server,
 * blocking private networks, oversized bodies, non-text binaries, and prompt injections.
 */
export async function fetchSafeWebPageExcerpt(
  rawUrl: string,
  signal: AbortSignal
): Promise<ExtractedWebPage | null> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop < 3; hop += 1) {
    const valid = await validateUrlForServerFetch(currentUrl);
    if (!valid) return null;

    const hopController = new AbortController();
    const timer = setTimeout(() => hopController.abort(), 5500);
    const onAbort = () => hopController.abort();
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await fetch(valid.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: hopController.signal,
        headers: {
          'User-Agent': 'StudyOS2027-Research/1.0 (+https://localhost)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return null;
        currentUrl = new URL(location, valid).toString();
        continue;
      }

      if (!res.ok) return null;

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('text/plain') && !contentType.includes('xml')) {
        return null;
      }

      const reader = res.body?.getReader();
      if (!reader) return null;

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_FETCH_BYTES) {
            chunks.push(value.slice(0, Math.max(0, MAX_FETCH_BYTES - (totalBytes - value.byteLength))));
            try {
              await reader.cancel();
            } catch {}
            break;
          }
          chunks.push(value);
        }
      }

      const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch?.[1] ? sanitizeUntrustedWebText(titleMatch[1], 160) : undefined;

      const metaDate = extractMetaTag(html, [
        'article:published_time',
        'article:modified_time',
        'og:updated_time',
        'datePublished',
        'dateModified',
        'publish-date',
        'date',
      ]);
      const timeMatch = html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
      const lastModHeader = res.headers.get('last-modified') ?? undefined;
      const publishedAt =
        normalizeIsoDateIfValid(metaDate) ??
        normalizeIsoDateIfValid(timeMatch?.[1]) ??
        normalizeIsoDateIfValid(lastModHeader);

      const mainMatch =
        html.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ??
        html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ??
        html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

      const rawBody = mainMatch?.[1] ?? html;
      const excerpt = sanitizeUntrustedWebText(rawBody, 1150);

      if (!excerpt) return null;
      return { title, publishedAt, excerpt };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  return null;
}
