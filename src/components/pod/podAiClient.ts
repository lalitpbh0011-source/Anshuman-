import { podPerf } from './podPerf';

export type PodLanguagePreference = 'auto' | 'en' | 'hi' | 'hinglish';
export type PodDetectedLanguage = 'en' | 'hi' | 'hinglish';

export type PodResearchMode = 'auto' | 'quick' | 'deep' | 'official' | 'compare' | 'learn';

export type PodFreshnessBadge =
  | 'updated_today'
  | 'published_recently'
  | 'retrieved_just_now'
  | 'historical'
  | 'date_unavailable';

export interface PodCitationSource {
  index: number;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
  publishedLabel?: string;
  retrievedAt: string;
  freshness: PodFreshnessBadge;
  providerLabel: string;
  isOfficial: boolean;
  pageFetched?: boolean;
}

export interface PodResearchProgress {
  stage: 'deciding' | 'searching' | 'reading';
  mode: PodResearchMode;
  action: string;
  queries: string[];
}

export interface PodResearchInfo {
  performed: boolean;
  status: 'ok' | 'skipped' | 'no_results' | 'unavailable' | 'unverifiable';
  action: string;
  mode: PodResearchMode;
  intent: string;
  queries: string[];
  conflictDetected: boolean;
  cached: boolean;
  retrievedAt: string;
  connectorIdsUsed: string[];
  unavailableReason?: string;
  sources: PodCitationSource[];
}

export interface PodApiMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface PodStudyContext {
  currentRoute?: string;
  academicSession?: string;
  todayStudyMinutes?: number;
  dailyTargetMinutes?: number;
  pendingTasksCount?: number;
  dueRevisionsCount?: number;
  focus?: {
    status: 'idle' | 'running' | 'paused';
    isStudyPhase: boolean;
    subjectName?: string;
    chapterName?: string;
    remainingLabel?: string;
    activeMinutesElapsed?: number;
  };
  subjects?: Array<{
    name: string;
    code?: string;
    progressPct?: number;
    chaptersDone?: number;
    chaptersTotal?: number;
  }>;
  upcomingExams?: Array<{
    title: string;
    date: string;
    subjectName?: string;
  }>;
  recentTestSummary?: string;
  activeItem?: {
    kind:
      | 'subject'
      | 'chapter'
      | 'question'
      | 'mock_test'
      | 'note'
      | 'mistake'
      | 'planner_day'
      | 'revision'
      | 'analytics'
      | 'focus';
    subjectName?: string;
    chapterName?: string;
    title?: string;
    topic?: string;
    snippet?: string;
    statusLabel?: string;
    revealAnswerRequested?: boolean;
  };
  intelligenceSummary?: {
    weakTopics?: string[];
    repeatedMistakes?: string[];
    dueRevisions?: string[];
    improvingAreas?: string[];
    weeklyMinutes?: number;
    weeklyDeltaPct?: number | null;
    lastMockSummary?: string;
  };
  memories?: Array<{
    category: string;
    content: string;
    subjectName?: string;
  }>;
}

export interface PodChatStreamRequest {
  conversationId: string;
  messages: PodApiMessage[];
  language: PodLanguagePreference;
  researchMode: PodResearchMode;
  teacherMode?: boolean;
  bypassCache?: boolean;
  origin?: 'text' | 'voice';
  studyContext: PodStudyContext | null;
  signal: AbortSignal;
  onMeta?: (meta: {
    conversationId: string;
    model: string;
    detectedLanguage: PodDetectedLanguage;
    languageContinuitySource?: string;
    truncatedTurns: number;
    redactedSensitiveInput: boolean;
  }) => void;
  onResearchProgress?: (progress: PodResearchProgress) => void;
  onResearch?: (research: PodResearchInfo) => void;
  onDelta: (delta: string) => void;
  onDone?: (meta: {
    model: string;
    detectedLanguage: PodDetectedLanguage;
    languageContinuitySource?: string;
    finishReason: string;
    truncatedTurns: number;
  }) => void;
}

export class PodChatError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PodChatError';
    this.code = code;
  }
}

export function sanitizeExternalHref(rawUrl: string | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

interface ParsedSSEFrame {
  event: string;
  data: string;
}

function parseSSEFrame(rawFrame: string): ParsedSSEFrame | null {
  const lines = rawFrame.split(/\r?\n/);
  let event = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      event = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join('\n') };
}

function sanitizeSources(raw: unknown): PodCitationSource[] {
  if (!Array.isArray(raw)) return [];
  const out: PodCitationSource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const safeUrl = sanitizeExternalHref(typeof s.url === 'string' ? s.url : undefined);
    if (!safeUrl) continue;
    out.push({
      index: typeof s.index === 'number' ? s.index : out.length + 1,
      title: typeof s.title === 'string' ? s.title : 'Source',
      url: safeUrl,
      domain: typeof s.domain === 'string' ? s.domain : 'web',
      snippet: typeof s.snippet === 'string' ? s.snippet : '',
      publishedAt: typeof s.publishedAt === 'string' ? s.publishedAt : undefined,
      publishedLabel: typeof s.publishedLabel === 'string' ? s.publishedLabel : undefined,
      retrievedAt: typeof s.retrievedAt === 'string' ? s.retrievedAt : new Date().toISOString(),
      freshness:
        s.freshness === 'updated_today' ||
        s.freshness === 'published_recently' ||
        s.freshness === 'retrieved_just_now' ||
        s.freshness === 'historical' ||
        s.freshness === 'date_unavailable'
          ? s.freshness
          : 'retrieved_just_now',
      providerLabel: typeof s.providerLabel === 'string' ? s.providerLabel : 'Web Search',
      isOfficial: Boolean(s.isOfficial),
      pageFetched: Boolean(s.pageFetched),
    });
  }
  return out;
}

export async function streamPodChat(params: PodChatStreamRequest): Promise<void> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let firstDeltaAt: number | null = null;
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  const localController = new AbortController();
  let timedOutByWatchdog = false;
  const onCallerAbort = () => localController.abort(params.signal.reason);
  if (params.signal.aborted) {
    localController.abort(params.signal.reason);
  } else {
    params.signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  let watchdogTimer: number | null = null;
  const resetWatchdog = () => {
    if (watchdogTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(watchdogTimer);
    }
    if (typeof window !== 'undefined') {
      watchdogTimer = window.setTimeout(() => {
        timedOutByWatchdog = true;
        localController.abort(new Error('SSE stream inactivity timeout'));
      }, 24_000);
    }
  };
  resetWatchdog();

  let response: Response;
  try {
    response = await fetch('/api/pod/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        conversationId: params.conversationId,
        messages: params.messages,
        language: params.language,
        researchMode: params.researchMode,
        teacherMode: Boolean(params.teacherMode),
        bypassCache: Boolean(params.bypassCache),
        origin: params.origin ?? 'text',
        studyContext: params.studyContext ?? undefined,
        stream: true,
      }),
      signal: localController.signal,
    });
  } catch (err: unknown) {
    if (watchdogTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(watchdogTimer);
    }
    params.signal.removeEventListener('abort', onCallerAbort);
    const elapsed = nowMs() - startedAt;
    if (timedOutByWatchdog) {
      podPerf.recordChat({ outcome: 'error', totalMs: elapsed });
      throw new PodChatError('TIMEOUT', 'The AI service took too long to respond. Please try again.');
    }
    if (params.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      podPerf.recordChat({ outcome: 'aborted', totalMs: elapsed });
      throw new PodChatError('ABORTED', 'Generation stopped.');
    }
    podPerf.recordChat({ outcome: 'error', totalMs: elapsed });
    throw new PodChatError(
      'NETWORK_ERROR',
      'Could not reach Study Buddy server. Check your connection and try again.'
    );
  }

  if (!response.ok) {
    if (watchdogTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(watchdogTimer);
    }
    params.signal.removeEventListener('abort', onCallerAbort);
    let message = 'Study Buddy could not answer right now. Please try again.';
    let code = 'HTTP_ERROR';
    try {
      const payload = (await response.json()) as { error?: string; code?: string };
      if (typeof payload.error === 'string' && payload.error.trim()) {
        message = payload.error.trim();
      }
      if (typeof payload.code === 'string' && payload.code.trim()) {
        code = payload.code.trim();
      }
    } catch {
      // Keep safe generic fallback message.
    }
    podPerf.recordChat({ outcome: 'error', totalMs: nowMs() - startedAt });
    throw new PodChatError(code, message);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream') || !response.body) {
    const json = (await response.json().catch(() => null)) as {
      reply?: string;
      model?: string;
      detectedLanguage?: PodDetectedLanguage;
      truncatedTurns?: number;
      research?: Record<string, unknown>;
    } | null;
    if (json && typeof json.reply === 'string' && json.reply.trim()) {
      if (json.research) {
        const r = json.research;
        params.onResearch?.({
          performed: Boolean(r.performed),
          status: (r.status as PodResearchInfo['status']) ?? 'skipped',
          action: typeof r.action === 'string' ? r.action : 'direct',
          mode: (r.mode as PodResearchMode) ?? 'auto',
          intent: typeof r.intent === 'string' ? r.intent : 'general_knowledge',
          queries: Array.isArray(r.queries) ? r.queries.filter((q): q is string => typeof q === 'string') : [],
          conflictDetected: Boolean(r.conflictDetected),
          cached: Boolean(r.cached),
          retrievedAt: typeof r.retrievedAt === 'string' ? r.retrievedAt : new Date().toISOString(),
          connectorIdsUsed: Array.isArray(r.connectorIdsUsed)
            ? r.connectorIdsUsed.filter((c): c is string => typeof c === 'string')
            : [],
          unavailableReason: typeof r.unavailableReason === 'string' ? r.unavailableReason : undefined,
          sources: sanitizeSources(r.sources),
        });
      }
      params.onDelta(json.reply);
      params.onDone?.({
        model: json.model ?? 'gemini-3.5-flash-lite',
        detectedLanguage: json.detectedLanguage ?? 'en',
        finishReason: 'completed',
        truncatedTurns: json.truncatedTurns ?? 0,
      });
      return;
    }
    throw new PodChatError('EMPTY_RESPONSE', 'Received an unreadable response from the server.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let receivedDone = false;
  let receivedAnyDelta = false;

  const processFrame = (frameText: string) => {
    const frame = parseSSEFrame(frameText);
    if (!frame) return;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(frame.data) as Record<string, unknown>;
    } catch {
      return;
    }

    if (frame.event === 'meta') {
      params.onMeta?.({
        conversationId: typeof payload.conversationId === 'string' ? payload.conversationId : params.conversationId,
        model: typeof payload.model === 'string' ? payload.model : 'gemini-3.5-flash-lite',
        detectedLanguage:
          payload.detectedLanguage === 'hi' ||
          payload.detectedLanguage === 'hinglish' ||
          payload.detectedLanguage === 'en'
            ? payload.detectedLanguage
            : 'en',
        languageContinuitySource:
          typeof payload.languageContinuitySource === 'string'
            ? payload.languageContinuitySource
            : undefined,
        truncatedTurns: typeof payload.truncatedTurns === 'number' ? payload.truncatedTurns : 0,
        redactedSensitiveInput: Boolean(payload.redactedSensitiveInput),
      });
    } else if (frame.event === 'research_progress') {
      const stage =
        payload.stage === 'searching' || payload.stage === 'reading' || payload.stage === 'deciding'
          ? payload.stage
          : 'searching';
      params.onResearchProgress?.({
        stage,
        mode: (payload.mode as PodResearchMode) ?? 'auto',
        action: typeof payload.action === 'string' ? payload.action : 'live_search',
        queries: Array.isArray(payload.queries)
          ? payload.queries.filter((q): q is string => typeof q === 'string')
          : [],
      });
    } else if (frame.event === 'research') {
      params.onResearch?.({
        performed: Boolean(payload.performed),
        status: (payload.status as PodResearchInfo['status']) ?? 'skipped',
        action: typeof payload.action === 'string' ? payload.action : 'direct',
        mode: (payload.mode as PodResearchMode) ?? 'auto',
        intent: typeof payload.intent === 'string' ? payload.intent : 'general_knowledge',
        queries: Array.isArray(payload.queries)
          ? payload.queries.filter((q): q is string => typeof q === 'string')
          : [],
        conflictDetected: Boolean(payload.conflictDetected),
        cached: Boolean(payload.cached),
        retrievedAt: typeof payload.retrievedAt === 'string' ? payload.retrievedAt : new Date().toISOString(),
        connectorIdsUsed: Array.isArray(payload.connectorIdsUsed)
          ? payload.connectorIdsUsed.filter((c): c is string => typeof c === 'string')
          : [],
        unavailableReason: typeof payload.unavailableReason === 'string' ? payload.unavailableReason : undefined,
        sources: sanitizeSources(payload.sources),
      });
    } else if (frame.event === 'delta') {
      if (typeof payload.text === 'string' && payload.text.length > 0) {
        receivedAnyDelta = true;
        if (firstDeltaAt === null) {
          firstDeltaAt = nowMs();
        }
        params.onDelta(payload.text);
      }
    } else if (frame.event === 'done') {
      receivedDone = true;
      params.onDone?.({
        model: typeof payload.model === 'string' ? payload.model : 'gemini-3.5-flash-lite',
        detectedLanguage:
          payload.detectedLanguage === 'hi' ||
          payload.detectedLanguage === 'hinglish' ||
          payload.detectedLanguage === 'en'
            ? payload.detectedLanguage
            : 'en',
        languageContinuitySource:
          typeof payload.languageContinuitySource === 'string'
            ? payload.languageContinuitySource
            : undefined,
        finishReason: typeof payload.finishReason === 'string' ? payload.finishReason : 'completed',
        truncatedTurns: typeof payload.truncatedTurns === 'number' ? payload.truncatedTurns : 0,
      });
    } else if (frame.event === 'error') {
      const code = typeof payload.code === 'string' ? payload.code : 'STREAM_ERROR';
      const message =
        typeof payload.message === 'string' && payload.message.trim()
          ? payload.message.trim()
          : 'The response stream ended unexpectedly. Please retry.';
      throw new PodChatError(code, message);
    }
  };

  try {
    while (true) {
      resetWatchdog();
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';
      for (const frameText of frames) {
        processFrame(frameText);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      processFrame(buffer);
    }

    if (!receivedDone && !receivedAnyDelta) {
      throw new PodChatError('EMPTY_RESPONSE', 'No response was returned. Please try again.');
    }

    const totalMs = nowMs() - startedAt;
    const ttftMs = firstDeltaAt !== null ? firstDeltaAt - startedAt : totalMs;
    podPerf.recordChat({ outcome: 'ok', ttftMs, totalMs });
  } catch (err: unknown) {
    const totalMs = nowMs() - startedAt;
    if (timedOutByWatchdog) {
      podPerf.recordChat({ outcome: 'error', totalMs });
      throw new PodChatError('TIMEOUT', 'The AI response stream stalled. Please retry.');
    }
    if (params.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      podPerf.recordChat({ outcome: 'aborted', totalMs });
      throw new PodChatError('ABORTED', 'Generation stopped.');
    }
    podPerf.recordChat({ outcome: 'error', totalMs });
    if (err instanceof PodChatError) {
      throw err;
    }
    throw new PodChatError('STREAM_ERROR', 'Stream interrupted. You can retry the last message.');
  } finally {
    if (watchdogTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(watchdogTimer);
    }
    params.signal.removeEventListener('abort', onCallerAbort);
    try {
      reader.releaseLock();
    } catch {
      // Ignore if reader already released.
    }
  }
}

export type ServerTtsProviderId = 'gemini' | 'openai' | 'elevenlabs';

export interface PodVoiceProviderInfo {
  id: ServerTtsProviderId;
  label: string;
  configured: boolean;
  priority: number;
  detail: string;
}

export interface PodVoiceQuotaSnapshot {
  state: 'ready' | 'rate_limited' | 'daily_exhausted';
  scope: 'none' | 'rpm' | 'daily';
  retryAfterSeconds: number;
  resetAt: string | null;
  consecutiveFailures: number;
  explanation: string;
  billingNote: string;
}

export interface PodVoiceServerStatus {
  geminiConfigured: boolean;
  providers: PodVoiceProviderInfo[];
  fallbackProviders: PodVoiceProviderInfo[];
  quota: PodVoiceQuotaSnapshot;
  recommendedProvider: ServerTtsProviderId | null;
}

export interface PodVoiceHealthInfo {
  ttsEnabled: boolean;
  sttEnabled: boolean;
  ttsModel: string;
  sttModel: string;
  defaultVoice: 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';
  voices: ReadonlyArray<{
    id: 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';
    label: string;
    gender: 'male' | 'female';
    tone: string;
  }>;
  status?: PodVoiceServerStatus;
}

export async function fetchPodHealth(): Promise<{
  aiConfigured: boolean;
  model: string;
  liveSearchEnabled: boolean;
  voice?: PodVoiceHealthInfo;
}> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return { aiConfigured: false, model: 'gemini-3.5-flash-lite', liveSearchEnabled: true };
    const data = (await res.json()) as {
      aiConfigured?: boolean;
      model?: string;
      liveSearchEnabled?: boolean;
      voice?: PodVoiceHealthInfo;
    };
    return {
      aiConfigured: Boolean(data.aiConfigured),
      model: typeof data.model === 'string' ? data.model : 'gemini-3.5-flash-lite',
      liveSearchEnabled: data.liveSearchEnabled !== false,
      voice: data.voice,
    };
  } catch {
    return { aiConfigured: false, model: 'gemini-3.5-flash-lite', liveSearchEnabled: true };
  }
}

export async function fetchPodVoiceStatus(): Promise<PodVoiceServerStatus | null> {
  try {
    const res = await fetch('/api/pod/voice/status', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as PodVoiceServerStatus;
  } catch {
    return null;
  }
}

export async function retryPodVoiceQuota(): Promise<{
  resetAllowed: boolean;
  status: PodVoiceServerStatus;
} | null> {
  try {
    const res = await fetch('/api/pod/voice/retry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as { resetAllowed: boolean; status: PodVoiceServerStatus };
  } catch {
    return null;
  }
}
