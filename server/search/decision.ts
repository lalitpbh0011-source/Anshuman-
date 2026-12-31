import type {
  ResearchMode,
  SearchDecision,
  SearchDecisionAction,
  SearchIntentCategory,
} from './types.ts';

// Live time-sensitive triggers in English, Hinglish, and Hindi Devanagari
const LIVE_TIME_KEYWORDS_RE =
  /(?:\b(?:latest|current|currently|newest|recent|recently|today|now|this week|this month|this year|2026|2027|update|updates|circular|notification|announced|announcement|released|release date|version|score|price|weather|forecast|news|who won|won the|stock|exchange rate|compare|taza|taaza|khabar|khabre|khabrein|samachar|naya|nayi|naye|aaj|abhi|hal hi mein|haaliya)\b|ताज़ा|ताजा|खबर|खबरें|समाचार|नया|नई|नए|आज|अभी|हाल ही|वर्तमान|अपडेट|घोषणा|सर्कुलर|खोजो|तलाश|ढूंढो)/i;

const CBSE_OFFICIAL_RE =
  /(?:\b(?:cbse|ncert|board exam|sample paper|sqp|marking scheme|circular|syllabus|datesheet|date sheet|pariksha pe charcha|diksha|nep|new education policy)\b|सीबीएसई|एनसीईआरटी|बोर्ड परीक्षा|सिलेबस|पाठ्यक्रम|नई शिक्षा|शिक्षा नीति)/i;

const SOFTWARE_VERSION_RE =
  /\b(latest version|stable version|current version|release|changelog|python|node\.?js|react|typescript|next\.?js|vite|django|rust|go\b|java\b|kotlin|swift|postgres|docker|kubernetes)\b/i;

const SCIENCE_RESEARCH_RE =
  /\b(arxiv|paper|research|study|discovery|quantum|ai model|llm|robotics|fusion|black hole|crispr|genetics|ieee|nature journal|science news)\b/i;

const PROGRAMMING_DOCS_RE =
  /\b(docs|documentation|api|sdk|syntax|hook|mdn|react|typescript|javascript|python|sql|regex|algorithm|stack\s*overflow)\b/i;

const COMPARE_RE =
  /(?:\b(?:compare|comparison|vs\.?|versus|difference between|better than|which is better|antar|farq)\b|अंतर|तुलना)/i;

const LEARN_RE =
  /(?:\b(?:learn|resources?|tutorial|course|guide|study guide|roadmap|explain|reference|textbook|samjhao|sikhao)\b|समझाओ|सिखाओ|पढ़ाओ)/i;

const EXPLICIT_SEARCH_VERBS_RE =
  /(?:\b(?:search|look up|find|khojo|dhoondo|dhundo)\b|खोजो|ढूंढो)/i;

const PRIVATE_OR_UNVERIFIABLE_RE =
  /\b(my bank|my otp|someone's password|private email|live stock tick|exact stock price right now|weather right outside my window)\b/i;

const ORDINARY_STATIC_DEFINITION_RE =
  /^(what is|define|explain|write|solve|calculate|derive|state|how does|why is|difference between)\b/i;

function normalizeSpaces(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function classifyIntent(query: string, mode: ResearchMode): SearchIntentCategory {
  if (PRIVATE_OR_UNVERIFIABLE_RE.test(query)) {
    return 'private_or_realtime_unverifiable';
  }
  if (CBSE_OFFICIAL_RE.test(query)) {
    return 'cbse_official';
  }
  if (
    SOFTWARE_VERSION_RE.test(query) &&
    /\b(version|latest|current|release|stable|eol|new|naya|nayi|docs|documentation)\b/i.test(query)
  ) {
    return 'software_version';
  }
  if (mode === 'compare' || COMPARE_RE.test(query)) {
    return 'comparison';
  }
  if (SCIENCE_RESEARCH_RE.test(query)) {
    return 'science_research';
  }
  if (
    PROGRAMMING_DOCS_RE.test(query) &&
    /\b(docs|documentation|latest|new|release|official)\b/i.test(query)
  ) {
    return 'programming_docs';
  }
  if (LIVE_TIME_KEYWORDS_RE.test(query)) {
    return 'news_events';
  }
  if (mode === 'learn' || LEARN_RE.test(query)) {
    return 'learning_resource';
  }
  return 'general_knowledge';
}

/**
 * Strips leading/trailing conversational filler in English, Hinglish, and Hindi
 * so live web connectors receive crisp topical search queries.
 */
function cleanMultilingualSearchQuery(rawQuery: string): string {
  const withoutPrefixes = rawQuery
    .replace(
      /^(?:please|can you|could you|tell me|find|search|look up|check|yaar|bhai|please bhai|mujhe|hamein|मुझे|कृपया)\s+/gi,
      ''
    )
    .replace(
      /\s*(?:ke\s+baare\s+(?:mein|me)|se\s+judi\s+jankari|se\s+judi|के\s+बारे\s+में|से\s+जुड़ी\s+जानकारी|की\s+जानकारी|के\s+बारे)\s*(?:batao|btao|btado|batado|samjhao|khojo|dhoondo|dhundo|dikhao|do|karo|krdo|kardo|search\s+karo|बताओ|समझाओ|खोजो|ढूंढो|दिखाओ|बताइए)?[?!.।]*$/i,
      ''
    )
    .replace(
      /\s+(?:batao|btao|btado|batado|samjhao|khojo|dhoondo|dhundo|dikhao|kya\s+hai|kaun\s+sa\s+hai|search\s+karo|बताओ|समझाओ|खोजो|ढूंढो|दिखाओ|क्या\s+है)[?!.।]*$/i,
      ''
    )
    .replace(/[?!.।]+$/, '');

  return normalizeSpaces(withoutPrefixes).slice(0, 140) || normalizeSpaces(rawQuery).slice(0, 140);
}

function buildSearchQueries(
  rawQuery: string,
  intent: SearchIntentCategory,
  mode: ResearchMode
): string[] {
  const base = cleanMultilingualSearchQuery(rawQuery);
  const queries = [base];

  // If query asks in Hindi/Hinglish about CBSE/education/news in India, add a focused English companion query
  // only when Devanagari is present so both Hindi and official English portals/news can be searched cleanly.
  if (/[\u0900-\u097F]/.test(base)) {
    if (/(?:शिक्षा|सीबीएसई|एनसीईआरटी|बोर्ड|पाठ्यक्रम)/.test(base)) {
      queries.push('India education policy CBSE NCERT latest update');
    } else if (/(?:भारत|ताज़ा|खबर|समाचार|विज्ञान|तकनीक)/.test(base)) {
      const latinTokens = base.match(/[A-Za-z0-9.+_-]{2,}/g);
      if (latinTokens && latinTokens.length >= 1) {
        queries.push(`${latinTokens.join(' ')} India latest news`);
      }
    }
  }

  if (mode === 'deep' || mode === 'compare' || mode === 'official') {
    if (intent === 'cbse_official' && !/cbseacademic|ncert/i.test(base)) {
      queries.push(`${base} site:cbseacademic.nic.in OR CBSE official`);
    } else if (intent === 'software_version') {
      queries.push(`${base} official release notes`);
    } else if (intent === 'comparison') {
      const parts = base
        .split(/\bvs\.?\b|\bversus\b|\band\b/i)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        queries.push(`${parts[0]} specs release review`);
        queries.push(`${parts[1]} specs release review`);
      }
    } else if (mode === 'deep') {
      queries.push(`${base} official documentation OR overview`);
    }
  }

  return Array.from(new Set(queries)).slice(0, 3);
}

/**
 * Smart Search Decision Engine (English + Hindi + Hinglish):
 * Decides between direct model reasoning, single live search, multi-source synthesis,
 * official documentation lookup, or explaining unverifiability.
 */
export function decideSearchStrategy(
  latestUserText: string,
  requestedMode: ResearchMode
): SearchDecision {
  const query = normalizeSpaces(latestUserText);
  const intent = classifyIntent(query, requestedMode);
  const hasExplicitLiveTrigger =
    LIVE_TIME_KEYWORDS_RE.test(query) || EXPLICIT_SEARCH_VERBS_RE.test(query);

  if (intent === 'private_or_realtime_unverifiable') {
    return {
      action: 'unverifiable',
      effectiveMode: requestedMode,
      intent,
      queries: [],
      timeSensitive: true,
      reason: 'Private or real-time telemetry query cannot be externally verified.',
    };
  }

  if (requestedMode !== 'auto') {
    const action: SearchDecisionAction =
      requestedMode === 'official' || intent === 'cbse_official' || intent === 'software_version'
        ? 'official_docs'
        : requestedMode === 'deep' || requestedMode === 'compare'
          ? 'multi_source'
          : 'live_search';

    return {
      action,
      effectiveMode: requestedMode,
      intent,
      queries: buildSearchQueries(query, intent, requestedMode),
      timeSensitive:
        hasExplicitLiveTrigger ||
        intent === 'news_events' ||
        intent === 'software_version' ||
        intent === 'cbse_official',
      reason: `User selected ${requestedMode} research mode.`,
    };
  }

  const isPureFoundational =
    ORDINARY_STATIC_DEFINITION_RE.test(query) &&
    !hasExplicitLiveTrigger &&
    intent !== 'cbse_official' &&
    intent !== 'software_version' &&
    intent !== 'news_events';

  if (isPureFoundational || (!hasExplicitLiveTrigger && intent === 'general_knowledge')) {
    return {
      action: 'direct',
      effectiveMode: 'auto',
      intent,
      queries: [],
      timeSensitive: false,
      reason: 'Foundational academic/reasoning question answerable directly without external search.',
    };
  }

  if (intent === 'cbse_official' || intent === 'software_version' || intent === 'programming_docs') {
    return {
      action: 'official_docs',
      effectiveMode: 'official',
      intent,
      queries: buildSearchQueries(query, intent, 'official'),
      timeSensitive: true,
      reason: 'Query requires current official CBSE, documentation, or release version data.',
    };
  }

  if (intent === 'comparison') {
    return {
      action: 'multi_source',
      effectiveMode: 'compare',
      intent,
      queries: buildSearchQueries(query, intent, 'compare'),
      timeSensitive: hasExplicitLiveTrigger,
      reason: 'Comparison query benefits from multi-source evidence.',
    };
  }

  if (intent === 'science_research' || intent === 'news_events') {
    return {
      action: hasExplicitLiveTrigger ? 'multi_source' : 'live_search',
      effectiveMode: hasExplicitLiveTrigger ? 'deep' : 'quick',
      intent,
      queries: buildSearchQueries(query, intent, hasExplicitLiveTrigger ? 'deep' : 'quick'),
      timeSensitive: true,
      reason: 'Query asks for current or recent developments.',
    };
  }

  if (
    (intent === 'learning_resource' &&
      /\b(link|resource|website|course|official|ncert)\b/i.test(query)) ||
    EXPLICIT_SEARCH_VERBS_RE.test(query)
  ) {
    return {
      action: 'live_search',
      effectiveMode: 'learn',
      intent,
      queries: buildSearchQueries(query, intent, 'learn'),
      timeSensitive: false,
      reason: 'Student requested verified external learning or web information.',
    };
  }

  return {
    action: 'direct',
    effectiveMode: 'auto',
    intent,
    queries: [],
    timeSensitive: false,
    reason: 'Standard conversational or study query handled directly.',
  };
}
