import {
  decodeHtmlEntities,
  fetchSafeWebPageExcerpt,
  isSafePublicUrlSyntax,
  normalizeIsoDateIfValid,
  sanitizeUntrustedWebText,
} from './safety.ts';
import type {
  RawSearchHit,
  ResearchMode,
  SearchConnector,
  SearchConnectorQuery,
  SearchIntentCategory,
} from './types.ts';

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, signal: AbortSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });

  return fetch(url, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  });
}

// =====================================================================
// Optional Dedicated Search API Connectors (activated when env key set)
// =====================================================================

export class TavilySearchConnector implements SearchConnector {
  readonly id = 'tavily';
  readonly label = 'Tavily Web Search';
  readonly requiresApiKey = true;

  isAvailable(): boolean {
    return Boolean(process.env.TAVILY_API_KEY?.trim());
  }

  supports(): boolean {
    return true;
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const apiKey = process.env.TAVILY_API_KEY?.trim();
    if (!apiKey) return [];

    const res = await fetchWithTimeout(
      'https://api.tavily.com/search',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          query: params.query,
          search_depth: params.mode === 'deep' || params.mode === 'compare' ? 'advanced' : 'basic',
          max_results: params.maxResults,
          include_answer: false,
          include_raw_content: false,
        }),
      },
      8000,
      params.signal
    );

    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string; published_date?: string }>;
    };

    return (data.results ?? [])
      .filter((r) => r.url && isSafePublicUrlSyntax(r.url))
      .map((r) => ({
        title: sanitizeUntrustedWebText(r.title || 'Web Result', 160),
        url: r.url!,
        snippet: sanitizeUntrustedWebText(r.content || '', 450),
        publishedAt: normalizeIsoDateIfValid(r.published_date),
        providerId: this.id,
        providerLabel: this.label,
      }));
  }
}

export class BraveSearchConnector implements SearchConnector {
  readonly id = 'brave';
  readonly label = 'Brave Web Search';
  readonly requiresApiKey = true;

  isAvailable(): boolean {
    return Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim());
  }

  supports(): boolean {
    return true;
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const apiKey = process.env.BRAVE_SEARCH_API_KEY?.trim();
    if (!apiKey) return [];

    const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(
      params.query
    )}&count=${Math.min(10, params.maxResults)}`;

    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          Accept: 'application/json',
          'X-Subscription-Token': apiKey,
        },
      },
      8000,
      params.signal
    );

    if (!res.ok) return [];
    const data = (await res.json()) as {
      web?: {
        results?: Array<{
          title?: string;
          url?: string;
          description?: string;
          page_age?: string;
        }>;
      };
    };

    return (data.web?.results ?? [])
      .filter((r) => r.url && isSafePublicUrlSyntax(r.url))
      .map((r) => ({
        title: sanitizeUntrustedWebText(r.title || 'Web Result', 160),
        url: r.url!,
        snippet: sanitizeUntrustedWebText(r.description || '', 450),
        publishedAt: normalizeIsoDateIfValid(r.page_age),
        providerId: this.id,
        providerLabel: this.label,
      }));
  }
}

export class SerperSearchConnector implements SearchConnector {
  readonly id = 'serper';
  readonly label = 'Serper Google Search';
  readonly requiresApiKey = true;

  isAvailable(): boolean {
    return Boolean(process.env.SERPER_API_KEY?.trim());
  }

  supports(): boolean {
    return true;
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const apiKey = process.env.SERPER_API_KEY?.trim();
    if (!apiKey) return [];

    const res = await fetchWithTimeout(
      'https://google.serper.dev/search',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': apiKey,
        },
        body: JSON.stringify({
          q: params.query,
          num: Math.min(10, params.maxResults),
        }),
      },
      8000,
      params.signal
    );

    if (!res.ok) return [];
    const data = (await res.json()) as {
      organic?: Array<{ title?: string; link?: string; snippet?: string; date?: string }>;
    };

    return (data.organic ?? [])
      .filter((r) => r.link && isSafePublicUrlSyntax(r.link))
      .map((r) => ({
        title: sanitizeUntrustedWebText(r.title || 'Web Result', 160),
        url: r.link!,
        snippet: sanitizeUntrustedWebText(r.snippet || '', 450),
        publishedAt: normalizeIsoDateIfValid(r.date),
        providerId: this.id,
        providerLabel: this.label,
      }));
  }
}

export class GoogleCustomSearchConnector implements SearchConnector {
  readonly id = 'google_cse';
  readonly label = 'Google Custom Search';
  readonly requiresApiKey = true;

  isAvailable(): boolean {
    return Boolean(process.env.GOOGLE_SEARCH_API_KEY?.trim() && process.env.GOOGLE_SEARCH_CX?.trim());
  }

  supports(): boolean {
    return true;
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const key = process.env.GOOGLE_SEARCH_API_KEY?.trim();
    const cx = process.env.GOOGLE_SEARCH_CX?.trim();
    if (!key || !cx) return [];

    const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(
      key
    )}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(params.query)}&num=${Math.min(
      8,
      params.maxResults
    )}`;

    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 8000, params.signal);
    if (!res.ok) return [];

    const data = (await res.json()) as {
      items?: Array<{ title?: string; link?: string; snippet?: string }>;
    };

    return (data.items ?? [])
      .filter((r) => r.link && isSafePublicUrlSyntax(r.link))
      .map((r) => ({
        title: sanitizeUntrustedWebText(r.title || 'Google Search Result', 160),
        url: r.link!,
        snippet: sanitizeUntrustedWebText(r.snippet || '', 450),
        providerId: this.id,
        providerLabel: this.label,
      }));
  }
}

// =====================================================================
// Built-In Verified Public Live Connectors (Zero Extra Keys Required)
// =====================================================================

export class GoogleNewsRssConnector implements SearchConnector {
  readonly id = 'google_news_rss';
  readonly label = 'Google News Live Index';
  readonly requiresApiKey = false;

  isAvailable(): boolean {
    return true;
  }

  supports(intent: SearchIntentCategory, mode: ResearchMode): boolean {
    return (
      intent === 'news_events' ||
      intent === 'cbse_official' ||
      intent === 'comparison' ||
      intent === 'software_version' ||
      intent === 'science_research' ||
      mode === 'quick' ||
      mode === 'deep'
    );
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const cleanQ = params.query.replace(/\bsite:[^\s]+/gi, '').trim();
    const isHindiQuery = /[\u0900-\u097F]/.test(cleanQ);
    const localeQuery = isHindiQuery ? 'hl=hi&gl=IN&ceid=IN:hi' : 'hl=en-IN&gl=IN&ceid=IN:en';
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQ)}&${localeQuery}`;
    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          'User-Agent': 'StudyOS2027-Research/1.0',
          Accept: 'application/rss+xml, application/xml, text/xml',
        },
      },
      4500,
      params.signal
    );

    if (!res.ok) return [];
    const xml = await res.text();
    const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
    const hits: RawSearchHit[] = [];

    for (const m of itemMatches.slice(0, params.maxResults)) {
      const block = m[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const sourceMatch = block.match(/<source(?:\s+url="([^"]*)")?[^>]*>([\s\S]*?)<\/source>/i);

      const rawUrl = decodeHtmlEntities(linkMatch?.[1] ?? '').trim();
      if (!isSafePublicUrlSyntax(rawUrl)) continue;

      const publisher = decodeHtmlEntities(sourceMatch?.[2] ?? '').trim();
      const rawTitle = sanitizeUntrustedWebText(titleMatch?.[1] ?? '', 180);
      const publishedAt = normalizeIsoDateIfValid(pubMatch?.[1]);

      if (!rawTitle) continue;
      hits.push({
        title: rawTitle,
        url: rawUrl,
        snippet: publisher
          ? `Published via ${publisher}${publishedAt ? ` on ${publishedAt.slice(0, 10)}` : ''}.`
          : 'Live news index report.',
        publishedAt,
        providerId: this.id,
        providerLabel: publisher ? `${this.label} (${publisher})` : this.label,
      });
    }

    return hits;
  }
}

export class WikipediaConnector implements SearchConnector {
  readonly id = 'wikipedia';
  readonly label = 'Wikipedia Live Encyclopedia';
  readonly requiresApiKey = false;

  isAvailable(): boolean {
    return true;
  }

  supports(intent: SearchIntentCategory, mode: ResearchMode): boolean {
    return (
      intent !== 'private_or_realtime_unverifiable' &&
      (mode === 'learn' ||
        mode === 'deep' ||
        mode === 'compare' ||
        mode === 'quick' ||
        intent === 'science_research' ||
        intent === 'learning_resource' ||
        intent === 'general_knowledge' ||
        intent === 'comparison' ||
        intent === 'software_version')
    );
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const cleanQ = params.query.replace(/\bsite:[^\s]+/gi, '').trim();
    const wikiHost = /[\u0900-\u097F]/.test(cleanQ) ? 'hi.wikipedia.org' : 'en.wikipedia.org';
    const searchUrl = `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      cleanQ
    )}&format=json&srlimit=${Math.min(4, params.maxResults)}&srprop=snippet|timestamp`;

    const res = await fetchWithTimeout(
      searchUrl,
      { headers: { 'User-Agent': 'StudyOS2027-Research/1.0 (educational study app)' } },
      4200,
      params.signal
    );

    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ title?: string; snippet?: string; timestamp?: string }> };
    };

    const rows = data.query?.search ?? [];
    const hits: RawSearchHit[] = [];

    for (const row of rows.slice(0, 3)) {
      if (!row.title) continue;
      const slug = encodeURIComponent(row.title.replace(/\s+/g, '_'));
      const canonicalUrl = `https://${wikiHost}/wiki/${slug}`;
      let excerpt = sanitizeUntrustedWebText(row.snippet ?? '', 500);

      // Enrich top hit via REST summary for crisp encyclopedic verification
      if (hits.length === 0) {
        try {
          const summaryRes = await fetchWithTimeout(
            `https://${wikiHost}/api/rest_v1/page/summary/${slug}`,
            { headers: { 'User-Agent': 'StudyOS2027-Research/1.0' } },
            2800,
            params.signal
          );
          if (summaryRes.ok) {
            const sumJson = (await summaryRes.json()) as { extract?: string };
            if (sumJson.extract) {
              excerpt = sanitizeUntrustedWebText(sumJson.extract, 900);
            }
          }
        } catch {
          // Keep snippet fallback cleanly
        }
      }

      hits.push({
        title: `${row.title} — Wikipedia`,
        url: canonicalUrl,
        snippet: excerpt,
        extractedExcerpt: excerpt,
        publishedAt: normalizeIsoDateIfValid(row.timestamp),
        providerId: this.id,
        providerLabel: this.label,
        authorityBoost: 15,
      });
    }

    return hits;
  }
}

const KNOWN_PRODUCTS: ReadonlyArray<{
  slug: string;
  label: string;
  re: RegExp;
  officialUrl: string;
}> = [
  { slug: 'python', label: 'Python', re: /\bpython\b/i, officialUrl: 'https://www.python.org/downloads/' },
  { slug: 'nodejs', label: 'Node.js', re: /\bnode(?:\.js|js)?\b/i, officialUrl: 'https://nodejs.org/en/about/previous-releases' },
  { slug: 'react', label: 'React', re: /\breact(?:\.js|js)?\b/i, officialUrl: 'https://react.dev/versions' },
  { slug: 'nextjs', label: 'Next.js', re: /\bnext(?:\.js|js)?\b/i, officialUrl: 'https://nextjs.org/blog' },
  { slug: 'typescript', label: 'TypeScript', re: /\btypescript\b/i, officialUrl: 'https://www.typescriptlang.org/docs/' },
  { slug: 'django', label: 'Django', re: /\bdjango\b/i, officialUrl: 'https://www.djangoproject.com/download/' },
  { slug: 'rust', label: 'Rust', re: /\brust\b/i, officialUrl: 'https://www.rust-lang.org/' },
  { slug: 'go', label: 'Go', re: /\bgo(?:lang)?\b/i, officialUrl: 'https://go.dev/dl/' },
  { slug: 'docker-engine', label: 'Docker Engine', re: /\bdocker\b/i, officialUrl: 'https://docs.docker.com/engine/release-notes/' },
];

export class SoftwareReleaseConnector implements SearchConnector {
  readonly id = 'software_releases';
  readonly label = 'Official Release & Package Registries';
  readonly requiresApiKey = false;

  isAvailable(): boolean {
    return true;
  }

  supports(intent: SearchIntentCategory, mode: ResearchMode): boolean {
    return (
      intent === 'software_version' ||
      intent === 'programming_docs' ||
      mode === 'official' ||
      mode === 'compare' ||
      mode === 'deep' ||
      mode === 'quick'
    );
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const matched = KNOWN_PRODUCTS.filter((p) => p.re.test(params.query)).slice(0, 2);
    const hits: RawSearchHit[] = [];

    await Promise.all(
      matched.map(async (prod) => {
        try {
          const r = await fetchWithTimeout(
            `https://endoflife.date/api/${prod.slug}.json`,
            { headers: { Accept: 'application/json', 'User-Agent': 'StudyOS2027-Research/1.0' } },
            4200,
            params.signal
          );
          if (r.ok) {
            const cycles = (await r.json()) as Array<{
              cycle?: string;
              latest?: string;
              latestReleaseDate?: string;
              releaseDate?: string;
              eol?: string | boolean;
              lts?: string | boolean;
            }>;
            if (Array.isArray(cycles) && cycles.length > 0) {
              const top = cycles.slice(0, 3);
              const latest = top[0];
              const summary = top
                .map(
                  (c) =>
                    `${prod.label} ${c.cycle ?? ''}: latest ${c.latest ?? c.cycle ?? 'n/a'} (released ${
                      c.latestReleaseDate ?? c.releaseDate ?? 'date unknown'
                    })`
                )
                .join('; ');

              hits.push({
                title: `${prod.label} Official Release Cycle & Latest Version`,
                url: prod.officialUrl,
                snippet: summary,
                extractedExcerpt: `${summary}. Official documentation/download page: ${prod.officialUrl}`,
                publishedAt: normalizeIsoDateIfValid(latest.latestReleaseDate ?? latest.releaseDate),
                providerId: this.id,
                providerLabel: this.label,
                isOfficialHint: true,
                authorityBoost: 35,
              });
            }
          }
        } catch {
          // Skip failed product lookup cleanly
        }
      })
    );

    // Fallback: npm registry query for JS/TS packages mentioned directly
    if (hits.length === 0 && /\b(npm|package|library|vite|tailwind|dexie|express)\b/i.test(params.query)) {
      const cleanPkg = params.query
        .replace(/\b(latest|version|npm|package|what|is|the|of)\b/gi, ' ')
        .trim()
        .split(/\s+/)[0];
      if (cleanPkg && /^[a-z0-9@._/-]{2,40}$/i.test(cleanPkg)) {
        try {
          const npmRes = await fetchWithTimeout(
            `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(cleanPkg)}&size=2`,
            { headers: { Accept: 'application/json' } },
            5000,
            params.signal
          );
          if (npmRes.ok) {
            const npmData = (await npmRes.json()) as {
              objects?: Array<{
                package?: { name?: string; version?: string; date?: string; description?: string; links?: { npm?: string } };
              }>;
            };
            for (const obj of npmData.objects ?? []) {
              const p = obj.package;
              if (!p?.name || !p.links?.npm || !isSafePublicUrlSyntax(p.links.npm)) continue;
              hits.push({
                title: `${p.name} v${p.version ?? 'latest'} — npm Registry`,
                url: p.links.npm,
                snippet: `${p.name} latest published version is ${p.version ?? 'unknown'}. ${sanitizeUntrustedWebText(p.description ?? '', 240)}`,
                publishedAt: normalizeIsoDateIfValid(p.date),
                providerId: this.id,
                providerLabel: 'npm Official Registry',
                isOfficialHint: true,
                authorityBoost: 28,
              });
            }
          }
        } catch {
          // Skip gracefully
        }
      }
    }

    return hits;
  }
}

export class CbseOfficialConnector implements SearchConnector {
  readonly id = 'cbse_official';
  readonly label = 'CBSE Academic Official Portal';
  readonly requiresApiKey = false;

  isAvailable(): boolean {
    return true;
  }

  supports(intent: SearchIntentCategory, mode: ResearchMode): boolean {
    return intent === 'cbse_official' || mode === 'official';
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    if (!/\b(cbse|ncert|circular|curriculum|syllabus|sample|sqp|board|class\s*10|pariksha)\b/i.test(params.query)) {
      return [];
    }

    const hits: RawSearchHit[] = [];
    const needsCurriculum = /\b(curriculum|syllabus|sample|sqp|subject)\b/i.test(params.query);

    const circularsTask = (async () => {
      try {
        const res = await fetchWithTimeout(
          'https://cbseacademic.nic.in/circulars.html',
          { headers: { 'User-Agent': 'StudyOS2027-Research/1.0' } },
          4800,
          params.signal
        );
        if (!res.ok) return;
        const html = await res.text();
        const keywords = params.query
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length > 3 && !/^(cbse|find|latest|circular|official|what|about)$/.test(w));

        const anchors = [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
          .map((m) => ({
            href: m[1].trim(),
            text: sanitizeUntrustedWebText(m[2], 180),
          }))
          .filter((a) => a.href.includes('Circulars/2026') || a.href.includes('Circulars/2027'));

        const wantsLatest = /\b(latest|recent|new|newest|2026|2027)\b/i.test(params.query);
        const scored = anchors
          .map((a, idx) => {
            const lower = a.text.toLowerCase();
            let score = a.href.includes('2027') ? 6 : 2;
            if (wantsLatest) {
              score += Math.max(0, 6 - idx);
            }
            for (const kw of keywords) {
              if (lower.includes(kw)) score += 3;
            }
            return { ...a, score };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 4);

        for (const item of scored) {
          const fullUrl = new URL(item.href, 'https://cbseacademic.nic.in/').toString();
          if (!isSafePublicUrlSyntax(fullUrl)) continue;
          hits.push({
            title: `CBSE Circular: ${item.text}`,
            url: fullUrl,
            snippet: `Official CBSE Academic circular retrieved live from cbseacademic.nic.in/circulars.html (${item.href}).`,
            providerId: this.id,
            providerLabel: this.label,
            isOfficialHint: true,
            authorityBoost: 45,
          });
        }
      } catch {
        // Continue gracefully to curriculum check
      }
    })();

    const curriculumTask = needsCurriculum
      ? fetchSafeWebPageExcerpt('https://cbseacademic.nic.in/curriculum_2027.html', params.signal).then(
          (page) => {
            if (page) {
              hits.push({
                title: page.title || 'CBSE Academic Curriculum 2026–27',
                url: 'https://cbseacademic.nic.in/curriculum_2027.html',
                snippet: page.excerpt.slice(0, 380),
                extractedExcerpt: page.excerpt,
                publishedAt: page.publishedAt,
                providerId: this.id,
                providerLabel: this.label,
                isOfficialHint: true,
                authorityBoost: 45,
              });
            }
          }
        )
      : Promise.resolve();

    await Promise.all([circularsTask, curriculumTask]);
    return hits;
  }
}

export class ArxivResearchConnector implements SearchConnector {
  readonly id = 'arxiv';
  readonly label = 'arXiv Scientific Preprints';
  readonly requiresApiKey = false;

  isAvailable(): boolean {
    return true;
  }

  supports(intent: SearchIntentCategory, mode: ResearchMode): boolean {
    return (
      intent === 'science_research' ||
      (mode === 'deep' && intent !== 'cbse_official' && intent !== 'news_events')
    );
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const cleanQ = params.query.replace(/\b(latest|recent|research|paper|papers|what|are)\b/gi, ' ').trim();
    if (!cleanQ) return [];

    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(
      cleanQ
    )}&sortBy=submittedDate&sortOrder=descending&max_results=3`;

    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': 'StudyOS2027-Research/1.0' } },
      6500,
      params.signal
    );

    if (!res.ok) return [];
    const xml = await res.text();
    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)];
    const hits: RawSearchHit[] = [];

    for (const m of entries) {
      const block = m[1];
      const title = sanitizeUntrustedWebText(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '', 180);
      const idUrl = decodeHtmlEntities(block.match(/<id>([\s\S]*?)<\/id>/i)?.[1] ?? '').trim();
      const summary = sanitizeUntrustedWebText(block.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1] ?? '', 450);
      const published = normalizeIsoDateIfValid(block.match(/<published>([\s\S]*?)<\/published>/i)?.[1]);

      if (!title || !isSafePublicUrlSyntax(idUrl)) continue;
      hits.push({
        title,
        url: idUrl,
        snippet: summary,
        publishedAt: published,
        providerId: this.id,
        providerLabel: this.label,
        isOfficialHint: true,
        authorityBoost: 24,
      });
    }

    return hits;
  }
}

export class StackExchangeConnector implements SearchConnector {
  readonly id = 'stackexchange';
  readonly label = 'Stack Overflow Engineering Q&A';
  readonly requiresApiKey = false;

  isAvailable(): boolean {
    return true;
  }

  supports(intent: SearchIntentCategory, mode: ResearchMode): boolean {
    return intent === 'programming_docs' || (mode === 'learn' && intent === 'software_version');
  }

  async search(params: SearchConnectorQuery): Promise<RawSearchHit[]> {
    const cleanQ = params.query.replace(/\bsite:[^\s]+/gi, '').trim();
    const url = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(
      cleanQ
    )}&site=stackoverflow&pagesize=3`;

    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': 'StudyOS2027-Research/1.0' } },
      6000,
      params.signal
    );

    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{
        title?: string;
        link?: string;
        score?: number;
        answer_count?: number;
        last_activity_date?: number;
        tags?: string[];
      }>;
    };

    return (data.items ?? [])
      .filter((item) => item.link && isSafePublicUrlSyntax(item.link))
      .map((item) => ({
        title: sanitizeUntrustedWebText(item.title || 'Stack Overflow Thread', 170),
        url: item.link!,
        snippet: `Stack Overflow discussion (${item.answer_count ?? 0} answers, score ${
          item.score ?? 0
        })${item.tags?.length ? ` · Tags: ${item.tags.slice(0, 4).join(', ')}` : ''}.`,
        publishedAt:
          typeof item.last_activity_date === 'number'
            ? new Date(item.last_activity_date * 1000).toISOString()
            : undefined,
        providerId: this.id,
        providerLabel: this.label,
      }));
  }
}

export function getRegisteredConnectors(): SearchConnector[] {
  return [
    new TavilySearchConnector(),
    new BraveSearchConnector(),
    new SerperSearchConnector(),
    new GoogleCustomSearchConnector(),
    new CbseOfficialConnector(),
    new SoftwareReleaseConnector(),
    new WikipediaConnector(),
    new GoogleNewsRssConnector(),
    new ArxivResearchConnector(),
    new StackExchangeConnector(),
  ];
}

export function getConfiguredConnectorSummary(): Array<{
  id: string;
  label: string;
  active: boolean;
  requiresApiKey: boolean;
}> {
  return getRegisteredConnectors().map((c) => ({
    id: c.id,
    label: c.label,
    active: c.isAvailable(),
    requiresApiKey: c.requiresApiKey,
  }));
}
