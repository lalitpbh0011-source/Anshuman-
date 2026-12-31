import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import {
  listConfiguredServerTtsProviders,
  synthesizeWithFallbackServerProvider,
  type ServerTtsProviderId,
  type TtsProviderInfo,
} from './providers.ts';
import {
  geminiVoiceQuotaManager,
  type VoiceQuotaSnapshot,
} from './quotaManager.ts';
import {
  buildSpeechStyleHint,
  detectSpeechLocale,
  normalizeTextForSpeech,
} from './textPrep.ts';
import {
  ALLOWED_VOICE_IDS,
  DEFAULT_VOICE_ID,
  VoiceServiceError,
  type VoiceId,
  type VoiceLanguage,
} from './types.ts';

export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const FALLBACK_TTS_MODEL = 'gemini-3.8-flash-tts';
export const GEMINI_TTS_MODELS = [TTS_MODEL, FALLBACK_TTS_MODEL] as const;

const MAX_TTS_INPUT_CHARS = 1_800;
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 128;
const CACHE_MAX_BYTES = 32 * 1024 * 1024;

const TTS_UPSTREAM_TIMEOUT_MS = 22_000;
const TTS_MIN_GAP_MS = 250;

export type TtsProviderPreference = 'auto' | ServerTtsProviderId;

interface CachedAudioEntry {
  audioBuffer: Buffer;
  mimeType: 'audio/wav' | 'audio/mpeg';
  detectedLanguage: 'en' | 'hi' | 'hinglish';
  provider: ServerTtsProviderId;
  model: string;
  createdAt: number;
}

const audioCache = new Map<string, CachedAudioEntry>();
let audioCacheTotalBytes = 0;
const inFlightUnaryMap = new Map<string, Promise<TtsSynthesisResult>>();

let cachedAudioClientKey: string | null = null;
let cachedAudioClient: GoogleGenAI | null = null;
let ttsSerialChain: Promise<void> = Promise.resolve();
let lastUpstreamCallAt = 0;

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export const PCM_SAMPLE_RATE = 24_000;
export const PCM_CHANNELS = 1;
export const PCM_BITS_PER_SAMPLE = 16;

export function createWavHeader(
  pcmByteLength: number,
  sampleRate = PCM_SAMPLE_RATE,
  channels = PCM_CHANNELS,
  bitsPerSample = PCM_BITS_PER_SAMPLE
): Buffer {
  const header = Buffer.allocUnsafe(44);
  const blockAlign = (channels * bitsPerSample) >> 3;
  const byteRate = sampleRate * blockAlign;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmByteLength, 40);
  return header;
}

async function acquireUpstreamTtsSlot(signal: AbortSignal | undefined): Promise<() => void> {
  const prev = ttsSerialChain;
  let releaseNext!: () => void;
  ttsSerialChain = new Promise<void>((r) => {
    releaseNext = r;
  });

  try {
    await prev;
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const now = Date.now();
    const elapsedSinceLast = now - lastUpstreamCallAt;
    if (elapsedSinceLast < TTS_MIN_GAP_MS) {
      await sleepWithSignal(TTS_MIN_GAP_MS - elapsedSinceLast, signal);
    }
    lastUpstreamCallAt = Date.now();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      releaseNext();
    };
  } catch (err) {
    releaseNext();
    throw err;
  }
}

async function runSerializedUpstreamTts<T>(
  signal: AbortSignal | undefined,
  fn: () => Promise<T>
): Promise<T> {
  const releaseSlot = await acquireUpstreamTtsSlot(signal);
  try {
    return await fn();
  } finally {
    releaseSlot();
  }
}

export function getAudioGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || /^MY_/i.test(apiKey)) return null;

  if (cachedAudioClient && cachedAudioClientKey === apiKey) {
    return cachedAudioClient;
  }

  cachedAudioClientKey = apiKey;
  cachedAudioClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: TTS_UPSTREAM_TIMEOUT_MS,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAudioClient;
}

function pruneAudioCache(now: number) {
  for (const [key, entry] of audioCache) {
    if (now - entry.createdAt >= CACHE_TTL_MS) {
      audioCacheTotalBytes -= entry.audioBuffer.byteLength;
      audioCache.delete(key);
    }
  }
  while (audioCache.size > CACHE_MAX_ENTRIES || audioCacheTotalBytes > CACHE_MAX_BYTES) {
    const oldestKey = audioCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = audioCache.get(oldestKey);
    if (evicted) {
      audioCacheTotalBytes -= evicted.audioBuffer.byteLength;
    }
    audioCache.delete(oldestKey);
  }
}

function storeAudioInCache(
  cacheKey: string,
  audioBuffer: Buffer,
  mimeType: 'audio/wav' | 'audio/mpeg',
  detectedLanguage: 'en' | 'hi' | 'hinglish',
  provider: ServerTtsProviderId,
  model: string
): void {
  const existing = audioCache.get(cacheKey);
  if (existing) {
    audioCacheTotalBytes -= existing.audioBuffer.byteLength;
    audioCache.delete(cacheKey);
  }
  audioCache.set(cacheKey, {
    audioBuffer,
    mimeType,
    detectedLanguage,
    provider,
    model,
    createdAt: Date.now(),
  });
  audioCacheTotalBytes += audioBuffer.byteLength;
  pruneAudioCache(Date.now());
}

function makeCacheKey(
  providerScope: string,
  voice: VoiceId,
  speechLang: string,
  normalizedText: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${providerScope}|${voice}|${speechLang}|${normalizedText}`)
    .digest('hex');
}

function extractRetryAfterHeaderSeconds(err: unknown): number | undefined {
  const anyErr = err as {
    headers?: { get?: (k: string) => string | null } | Record<string, string | undefined>;
    response?: { headers?: { get?: (k: string) => string | null } | Record<string, string | undefined> };
  };
  const headers = anyErr?.headers ?? anyErr?.response?.headers;
  if (!headers) return undefined;
  let raw: string | null | undefined;
  if (typeof (headers as { get?: unknown }).get === 'function') {
    raw = (headers as { get: (k: string) => string | null }).get('retry-after');
  } else {
    const rec = headers as Record<string, string | undefined>;
    raw = rec['retry-after'] ?? rec['Retry-After'];
  }
  if (!raw) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

export function classifyVoiceError(
  err: unknown,
  signal?: AbortSignal,
  modelForQuota?: string
): VoiceServiceError {
  if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
    return new VoiceServiceError('ABORTED', 'Voice synthesis cancelled.', 499);
  }
  if (err instanceof VoiceServiceError) {
    return err;
  }

  const anyErr = err as {
    status?: number;
    message?: string;
    cause?: { statusCode?: number; message?: string };
  };
  const status =
    typeof anyErr?.status === 'number'
      ? anyErr.status
      : typeof anyErr?.cause?.statusCode === 'number'
        ? anyErr.cause.statusCode
        : 0;
  const msg = `${anyErr?.message ?? ''} ${anyErr?.cause?.message ?? ''}`.trim();

  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED|unauthenticated/i.test(msg)) {
    return new VoiceServiceError(
      'API_KEY_INVALID',
      'Voice API credentials were rejected. Verify GEMINI_API_KEY in Secrets.',
      status === 403 ? 403 : 401
    );
  }

  if (status === 429 || /RESOURCE_EXHAUSTED|too_many_requests|quota|Rate limit exceeded/i.test(msg)) {
    const apiKey = process.env.GEMINI_API_KEY;
    const retryHeaderSec = extractRetryAfterHeaderSeconds(err);
    const details = modelForQuota
      ? geminiVoiceQuotaManager.recordQuotaFailure(modelForQuota, msg, apiKey, retryHeaderSec)
      : null;

    if (details?.scope === 'daily') {
      const retryAfterSeconds = Math.max(1, Math.ceil(details.retryAfterMs / 1000));
      return new VoiceServiceError(
        'DAILY_QUOTA_EXHAUSTED',
        'Daily Gemini voice quota (Free Tier 10/day) is exhausted. Switch to a fallback voice, add a billing-enabled GEMINI_API_KEY, or continue in Text-Only Mode.',
        429,
        {
          retryAfterSeconds,
          quotaScope: 'daily',
          resetAt: details.resetAtMs ? new Date(details.resetAtMs).toISOString() : null,
        }
      );
    }

    const retryAfterSeconds = details ? Math.max(1, Math.ceil(details.retryAfterMs / 1000)) : 5;
    return new VoiceServiceError(
      'RATE_LIMITED',
      `Gemini voice is temporarily rate limited. Please wait ${retryAfterSeconds}s before retrying.`,
      429,
      {
        retryAfterSeconds,
        quotaScope: 'rpm',
        resetAt: details?.resetAtMs ? new Date(details.resetAtMs).toISOString() : null,
      }
    );
  }

  if (modelForQuota) {
    geminiVoiceQuotaManager.recordTransientFailure(modelForQuota, process.env.GEMINI_API_KEY);
  }

  return new VoiceServiceError(
    'UPSTREAM_ERROR',
    'Could not generate spoken audio right now. Please try again.',
    502
  );
}

export interface VoiceStatusSummary {
  geminiConfigured: boolean;
  providers: TtsProviderInfo[];
  fallbackProviders: TtsProviderInfo[];
  quota: VoiceQuotaSnapshot;
  recommendedProvider: ServerTtsProviderId | null;
  cache: { entries: number; bytes: number };
}

export function getVoiceEngineStatus(): VoiceStatusSummary {
  const apiKey = process.env.GEMINI_API_KEY;
  const providers = listConfiguredServerTtsProviders();
  const quota = geminiVoiceQuotaManager.getSnapshot([...GEMINI_TTS_MODELS], apiKey);
  const fallbackProviders = providers.filter((p) => p.id !== 'gemini' && p.configured);
  const geminiReady = Boolean(getAudioGenAIClient()) && quota.state === 'ready';
  const recommendedProvider: ServerTtsProviderId | null = geminiReady
    ? 'gemini'
    : fallbackProviders[0]?.id ?? null;

  return {
    geminiConfigured: Boolean(getAudioGenAIClient()),
    providers,
    fallbackProviders,
    quota,
    recommendedProvider,
    cache: getTtsCacheStats(),
  };
}

export function requestVoiceQuotaRetry(): {
  resetAllowed: boolean;
  status: VoiceStatusSummary;
} {
  const result = geminiVoiceQuotaManager.requestManualReset(
    [...GEMINI_TTS_MODELS],
    process.env.GEMINI_API_KEY
  );
  return {
    resetAllowed: result.resetAllowed,
    status: getVoiceEngineStatus(),
  };
}

export interface TtsRequestInput {
  text: string;
  voice?: unknown;
  language?: unknown;
  provider?: unknown;
  signal?: AbortSignal;
}

export interface TtsSynthesisResult {
  wavBuffer: Buffer;
  mimeType: 'audio/wav' | 'audio/mpeg';
  cached: boolean;
  detectedLanguage: 'en' | 'hi' | 'hinglish';
  voice: VoiceId;
  provider: ServerTtsProviderId;
  model: string;
  normalizedChars: number;
}

export type TtsStreamResult =
  | {
      cached: true;
      wavBuffer: Buffer;
      mimeType: 'audio/wav' | 'audio/mpeg';
      detectedLanguage: 'en' | 'hi' | 'hinglish';
      voice: VoiceId;
      provider: ServerTtsProviderId;
      model: string;
      normalizedChars: number;
    }
  | {
      cached: false;
      firstChunk: Buffer;
      restStream: AsyncGenerator<Buffer, void, void>;
      detectedLanguage: 'en' | 'hi' | 'hinglish';
      voice: VoiceId;
      provider: 'gemini';
      model: string;
      normalizedChars: number;
    };

interface PreparedTtsParams {
  client: GoogleGenAI | null;
  providerPref: TtsProviderPreference;
  voice: VoiceId;
  normalized: string;
  locale: ReturnType<typeof detectSpeechLocale>;
  cacheKey: string;
  cacheHit: CachedAudioEntry | null;
  styleHint: string;
}

function parseProviderPreference(raw: unknown): TtsProviderPreference {
  if (raw === 'gemini' || raw === 'openai' || raw === 'elevenlabs' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

function prepareTtsParams(input: TtsRequestInput): PreparedTtsParams {
  const client = getAudioGenAIClient();
  const providerPref = parseProviderPreference(input.provider);
  const configuredProviders = listConfiguredServerTtsProviders().filter((p) => p.configured);

  if (!client && configuredProviders.length === 0) {
    throw new VoiceServiceError(
      'API_KEY_MISSING',
      'No AI voice provider key is configured on the server.',
      503
    );
  }

  if (typeof input.text !== 'string' || !input.text.trim()) {
    throw new VoiceServiceError('INVALID_REQUEST', 'Text for speech synthesis is empty.', 400);
  }

  const rawTrimmed = input.text.trim();
  if (rawTrimmed.length > MAX_TTS_INPUT_CHARS * 2) {
    throw new VoiceServiceError(
      'INVALID_REQUEST',
      'Text chunk is too long for a single synthesis call.',
      400
    );
  }

  const voice: VoiceId =
    typeof input.voice === 'string' && ALLOWED_VOICE_IDS.has(input.voice as VoiceId)
      ? (input.voice as VoiceId)
      : DEFAULT_VOICE_ID;

  let langHint: VoiceLanguage = 'auto';
  if (input.language !== undefined && input.language !== null && input.language !== '') {
    if (
      input.language === 'auto' ||
      input.language === 'en' ||
      input.language === 'hi' ||
      input.language === 'hinglish'
    ) {
      langHint = input.language;
    } else {
      throw new VoiceServiceError(
        'UNSUPPORTED_LANGUAGE',
        `Unsupported speech language "${String(input.language)}". Use auto, en, hi, or hinglish.`,
        400
      );
    }
  }

  const prelimLocale = detectSpeechLocale(rawTrimmed, langHint);
  const normalized = normalizeTextForSpeech(rawTrimmed, prelimLocale.detectedLanguage)
    .slice(0, MAX_TTS_INPUT_CHARS)
    .trim();
  if (!normalized) {
    throw new VoiceServiceError(
      'INVALID_REQUEST',
      'No speakable text remained after formatting cleanup.',
      400
    );
  }

  const locale = detectSpeechLocale(normalized, langHint);
  const now = Date.now();
  pruneAudioCache(now);

  // Check exact provider cache first, then fallback to generic cached audio if providerPref === 'auto'
  const scopedKey = makeCacheKey(providerPref, voice, locale.speechLang, normalized);
  const exactHit = audioCache.get(scopedKey);
  if (exactHit && now - exactHit.createdAt < CACHE_TTL_MS) {
    audioCache.delete(scopedKey);
    audioCache.set(scopedKey, exactHit);
    return {
      client,
      providerPref,
      voice,
      normalized,
      locale,
      cacheKey: scopedKey,
      cacheHit: exactHit,
      styleHint: '',
    };
  }

  if (providerPref === 'auto') {
    for (const candidateProvider of ['gemini', 'openai', 'elevenlabs'] as const) {
      const candidateKey = makeCacheKey(candidateProvider, voice, locale.speechLang, normalized);
      const hit = audioCache.get(candidateKey);
      if (hit && now - hit.createdAt < CACHE_TTL_MS) {
        audioCache.delete(candidateKey);
        audioCache.set(candidateKey, hit);
        return {
          client,
          providerPref,
          voice,
          normalized,
          locale,
          cacheKey: candidateKey,
          cacheHit: hit,
          styleHint: '',
        };
      }
    }
  }

  return {
    client,
    providerPref,
    voice,
    normalized,
    locale,
    cacheKey: scopedKey,
    cacheHit: null,
    styleHint: buildSpeechStyleHint(locale, voice),
  };
}

function buildInteractionAudioPayload(params: {
  model: string;
  text: string;
  styleHint: string;
  speechLang: string;
  voice: VoiceId;
  stream?: boolean;
}) {
  return {
    model: params.model,
    input: [
      {
        type: 'text' as const,
        text: params.text,
        annotations: [
          {
            type: 'speech_metadata' as const,
            style: params.styleHint,
          },
        ],
      },
    ],
    response_format: { type: 'audio' as const },
    generation_config: {
      speech_config: [
        {
          language: params.speechLang,
          voice: params.voice,
        },
      ],
    },
    ...(params.stream ? { stream: true as const } : {}),
    store: false,
  };
}

async function callSingleTtsModel(params: {
  client: GoogleGenAI;
  model: string;
  text: string;
  styleHint: string;
  speechLang: string;
  voice: VoiceId;
  signal?: AbortSignal;
}): Promise<Buffer> {
  const interaction = await params.client.interactions.create(
    buildInteractionAudioPayload(params) as Parameters<GoogleGenAI['interactions']['create']>[0],
    {
      signal: params.signal,
      maxRetries: 0,
    } as Parameters<GoogleGenAI['interactions']['create']>[1]
  );

  const outAudio = (interaction as unknown as {
    output_audio?: { data?: string; mime_type?: string };
  }).output_audio;
  const b64 = outAudio?.data;

  if (!b64 || typeof b64 !== 'string') {
    throw new VoiceServiceError(
      'EMPTY_AUDIO',
      'Voice synthesis returned empty audio data.',
      502
    );
  }

  const wavBuffer = Buffer.from(b64, 'base64');
  if (wavBuffer.byteLength < 44) {
    throw new VoiceServiceError('EMPTY_AUDIO', 'Generated audio stream was incomplete.', 502);
  }

  return wavBuffer;
}

function throwBestQuotaOrProviderError(lastError: VoiceServiceError | null): never {
  if (lastError) {
    throw lastError;
  }
  const snapshot = geminiVoiceQuotaManager.getSnapshot([...GEMINI_TTS_MODELS], process.env.GEMINI_API_KEY);
  if (snapshot.state === 'daily_exhausted') {
    throw new VoiceServiceError('DAILY_QUOTA_EXHAUSTED', snapshot.explanation, 429, {
      retryAfterSeconds: snapshot.retryAfterSeconds,
      quotaScope: 'daily',
      resetAt: snapshot.resetAt,
    });
  }
  if (snapshot.state === 'rate_limited') {
    throw new VoiceServiceError('RATE_LIMITED', snapshot.explanation, 429, {
      retryAfterSeconds: snapshot.retryAfterSeconds,
      quotaScope: 'rpm',
      resetAt: snapshot.resetAt,
    });
  }
  throw new VoiceServiceError(
    'PROVIDER_UNAVAILABLE',
    'No active voice synthesis provider is currently available.',
    503
  );
}

export async function synthesizeSpeechWav(input: TtsRequestInput): Promise<TtsSynthesisResult> {
  const prepared = prepareTtsParams(input);
  if (prepared.cacheHit) {
    return {
      wavBuffer: prepared.cacheHit.audioBuffer,
      mimeType: prepared.cacheHit.mimeType,
      cached: true,
      detectedLanguage: prepared.cacheHit.detectedLanguage,
      voice: prepared.voice,
      provider: prepared.cacheHit.provider,
      model: prepared.cacheHit.model,
      normalizedChars: prepared.normalized.length,
    };
  }

  const existingInFlight = inFlightUnaryMap.get(prepared.cacheKey);
  if (existingInFlight) {
    return await existingInFlight;
  }

  const workPromise = (async (): Promise<TtsSynthesisResult> => {
    const apiKey = process.env.GEMINI_API_KEY;
    const configuredFallbacks = listConfiguredServerTtsProviders()
      .filter((p) => p.id !== 'gemini' && p.configured)
      .map((p) => p.id as Exclude<ServerTtsProviderId, 'gemini'>);

    const tryGemini =
      prepared.providerPref === 'auto' || prepared.providerPref === 'gemini';
    const tryExplicitExternal =
      prepared.providerPref === 'openai' || prepared.providerPref === 'elevenlabs';

    let lastError: VoiceServiceError | null = null;

    if (tryExplicitExternal) {
      const target = prepared.providerPref as Exclude<ServerTtsProviderId, 'gemini'>;
      const out = await synthesizeWithFallbackServerProvider({
        provider: target,
        text: prepared.normalized,
        voice: prepared.voice,
        signal: input.signal,
      });
      const providerKey = makeCacheKey(target, prepared.voice, prepared.locale.speechLang, prepared.normalized);
      storeAudioInCache(
        providerKey,
        out.audioBuffer,
        out.mimeType,
        prepared.locale.detectedLanguage,
        target,
        out.model
      );
      return {
        wavBuffer: out.audioBuffer,
        mimeType: out.mimeType,
        cached: false,
        detectedLanguage: prepared.locale.detectedLanguage,
        voice: prepared.voice,
        provider: target,
        model: out.model,
        normalizedChars: prepared.normalized.length,
      };
    }

    if (tryGemini && prepared.client) {
      for (const model of GEMINI_TTS_MODELS) {
        const gate = geminiVoiceQuotaManager.canAttemptModel(model, apiKey);
        if (!gate.allowed) {
          const snapshot = geminiVoiceQuotaManager.getSnapshot([...GEMINI_TTS_MODELS], apiKey);
          lastError = new VoiceServiceError(gate.code, gate.message, 429, {
            retryAfterSeconds: gate.retryAfterSeconds,
            quotaScope: gate.scope,
            resetAt: snapshot.resetAt,
          });
          continue;
        }

        try {
          const wavBuffer = await runSerializedUpstreamTts(input.signal, () =>
            callSingleTtsModel({
              client: prepared.client!,
              model,
              text: prepared.normalized,
              styleHint: prepared.styleHint,
              speechLang: prepared.locale.speechLang,
              voice: prepared.voice,
              signal: input.signal,
            })
          );
          geminiVoiceQuotaManager.recordSuccess(model, apiKey);
          const providerKey = makeCacheKey(
            'gemini',
            prepared.voice,
            prepared.locale.speechLang,
            prepared.normalized
          );
          storeAudioInCache(
            providerKey,
            wavBuffer,
            'audio/wav',
            prepared.locale.detectedLanguage,
            'gemini',
            model
          );
          return {
            wavBuffer,
            mimeType: 'audio/wav',
            cached: false,
            detectedLanguage: prepared.locale.detectedLanguage,
            voice: prepared.voice,
            provider: 'gemini',
            model,
            normalizedChars: prepared.normalized.length,
          };
        } catch (err: unknown) {
          const classified = classifyVoiceError(err, input.signal, model);
          lastError = classified;
          if (classified.code === 'ABORTED' || classified.code === 'API_KEY_INVALID') {
            throw classified;
          }
          // Try next Gemini model on quota or transient upstream error
        }
      }
    }

    // Try configured external fallback providers ONLY in 'auto' mode
    if (prepared.providerPref === 'auto' && configuredFallbacks.length > 0) {
      for (const fallbackProvider of configuredFallbacks) {
        try {
          const out = await synthesizeWithFallbackServerProvider({
            provider: fallbackProvider,
            text: prepared.normalized,
            voice: prepared.voice,
            signal: input.signal,
          });
          const providerKey = makeCacheKey(
            fallbackProvider,
            prepared.voice,
            prepared.locale.speechLang,
            prepared.normalized
          );
          storeAudioInCache(
            providerKey,
            out.audioBuffer,
            out.mimeType,
            prepared.locale.detectedLanguage,
            fallbackProvider,
            out.model
          );
          return {
            wavBuffer: out.audioBuffer,
            mimeType: out.mimeType,
            cached: false,
            detectedLanguage: prepared.locale.detectedLanguage,
            voice: prepared.voice,
            provider: fallbackProvider,
            model: out.model,
            normalizedChars: prepared.normalized.length,
          };
        } catch (err: unknown) {
          const classified = classifyVoiceError(err, input.signal);
          lastError = classified;
          if (classified.code === 'ABORTED') throw classified;
        }
      }
    }

    throwBestQuotaOrProviderError(lastError);
  })();

  inFlightUnaryMap.set(prepared.cacheKey, workPromise);
  try {
    return await workPromise;
  } finally {
    if (inFlightUnaryMap.get(prepared.cacheKey) === workPromise) {
      inFlightUnaryMap.delete(prepared.cacheKey);
    }
  }
}

interface StreamAudioEventLike {
  event_type?: string;
  delta?: {
    type?: string;
    mime_type?: string;
    data?: string;
  };
}

function extractStreamAudioChunk(ev: StreamAudioEventLike | undefined): Buffer | null {
  if (!ev) return null;
  const isDeltaEvent = ev.event_type === 'step.delta' || ev.event_type === 'content.delta';
  if (!isDeltaEvent || !ev.delta?.data) return null;
  const isAudioDelta =
    ev.delta.type === 'audio' ||
    (typeof ev.delta.mime_type === 'string' && ev.delta.mime_type.startsWith('audio/'));
  if (!isAudioDelta) return null;
  const buf = Buffer.from(ev.delta.data, 'base64');
  return buf.byteLength > 0 ? buf : null;
}

/**
 * Progressive streaming TTS emitting raw 24kHz mono 16-bit LE PCM chunks on Gemini,
 * seamlessly falling back to configured external server providers or returning cached
 * WAV bytes without re-hitting Gemini during active quota cooldowns.
 */
export async function streamSpeechPcm(input: TtsRequestInput): Promise<TtsStreamResult> {
  const prepared = prepareTtsParams(input);
  if (prepared.cacheHit) {
    return {
      cached: true,
      wavBuffer: prepared.cacheHit.audioBuffer,
      mimeType: prepared.cacheHit.mimeType,
      detectedLanguage: prepared.cacheHit.detectedLanguage,
      voice: prepared.voice,
      provider: prepared.cacheHit.provider,
      model: prepared.cacheHit.model,
      normalizedChars: prepared.normalized.length,
    };
  }

  // If explicit external provider or Gemini is blocked with an external fallback ready, synthesize unary audio cleanly
  const apiKey = process.env.GEMINI_API_KEY;
  const configuredFallbacks = listConfiguredServerTtsProviders()
    .filter((p) => p.id !== 'gemini' && p.configured)
    .map((p) => p.id as Exclude<ServerTtsProviderId, 'gemini'>);

  if (prepared.providerPref === 'openai' || prepared.providerPref === 'elevenlabs') {
    const unary = await synthesizeSpeechWav(input);
    return {
      cached: true,
      wavBuffer: unary.wavBuffer,
      mimeType: unary.mimeType,
      detectedLanguage: unary.detectedLanguage,
      voice: unary.voice,
      provider: unary.provider,
      model: unary.model,
      normalizedChars: unary.normalizedChars,
    };
  }

  const eligibleModels = GEMINI_TTS_MODELS.filter((m) =>
    geminiVoiceQuotaManager.canAttemptModel(m, apiKey).allowed
  );

  // If all Gemini TTS models are currently in quota/rate-limit cooldown, do NOT acquire slot or hit Gemini upstream!
  if (!prepared.client || eligibleModels.length === 0) {
    if (prepared.providerPref === 'auto' && configuredFallbacks.length > 0) {
      const unary = await synthesizeSpeechWav(input);
      return {
        cached: true,
        wavBuffer: unary.wavBuffer,
        mimeType: unary.mimeType,
        detectedLanguage: unary.detectedLanguage,
        voice: unary.voice,
        provider: unary.provider,
        model: unary.model,
        normalizedChars: unary.normalizedChars,
      };
    }
    throwBestQuotaOrProviderError(null);
  }

  const releaseSlot = await acquireUpstreamTtsSlot(input.signal);
  let lastError: VoiceServiceError | null = null;

  try {
    for (const model of eligibleModels) {
      const gate = geminiVoiceQuotaManager.canAttemptModel(model, apiKey);
      if (!gate.allowed) {
        continue;
      }

      try {
        const stream = (await prepared.client.interactions.create(
          buildInteractionAudioPayload({
            model,
            text: prepared.normalized,
            styleHint: prepared.styleHint,
            speechLang: prepared.locale.speechLang,
            voice: prepared.voice,
            stream: true,
          }) as Parameters<GoogleGenAI['interactions']['create']>[0],
          {
            signal: input.signal,
            maxRetries: 0,
          } as Parameters<GoogleGenAI['interactions']['create']>[1]
        )) as unknown as AsyncIterable<StreamAudioEventLike>;

        const iterator = stream[Symbol.asyncIterator]();
        let firstChunk: Buffer | null = null;

        while (true) {
          const step = await iterator.next();
          if (step.done) break;
          const buf = extractStreamAudioChunk(step.value);
          if (buf) {
            firstChunk = buf;
            break;
          }
        }

        if (!firstChunk) {
          await iterator.return?.().catch(() => {});
          throw new VoiceServiceError(
            'EMPTY_AUDIO',
            'Voice stream completed without audio frames.',
            502
          );
        }

        geminiVoiceQuotaManager.recordSuccess(model, apiKey);

        const collectedChunks: Buffer[] = [firstChunk];
        let totalPcmBytes = firstChunk.byteLength;

        async function* restGenerator(): AsyncGenerator<Buffer, void, void> {
          let completedCleanly = false;
          try {
            while (true) {
              if (input.signal?.aborted) {
                throw new DOMException('Aborted', 'AbortError');
              }
              const step = await iterator.next();
              if (step.done) {
                completedCleanly = true;
                break;
              }
              const buf = extractStreamAudioChunk(step.value);
              if (buf) {
                collectedChunks.push(buf);
                totalPcmBytes += buf.byteLength;
                yield buf;
              }
            }
            if (completedCleanly && totalPcmBytes >= 256) {
              const header = createWavHeader(totalPcmBytes);
              const wavBuffer = Buffer.concat([header, ...collectedChunks], 44 + totalPcmBytes);
              const geminiCacheKey = makeCacheKey(
                'gemini',
                prepared.voice,
                prepared.locale.speechLang,
                prepared.normalized
              );
              storeAudioInCache(
                geminiCacheKey,
                wavBuffer,
                'audio/wav',
                prepared.locale.detectedLanguage,
                'gemini',
                model
              );
            }
          } catch (err: unknown) {
            throw classifyVoiceError(err, input.signal, model);
          } finally {
            await iterator.return?.().catch(() => {});
            releaseSlot();
          }
        }

        return {
          cached: false,
          firstChunk,
          restStream: restGenerator(),
          detectedLanguage: prepared.locale.detectedLanguage,
          voice: prepared.voice,
          provider: 'gemini',
          model,
          normalizedChars: prepared.normalized.length,
        };
      } catch (err: unknown) {
        const classified = classifyVoiceError(err, input.signal, model);
        lastError = classified;
        if (classified.code === 'ABORTED' || classified.code === 'API_KEY_INVALID') {
          throw classified;
        }
        // Continue to next Gemini model if available
      }
    }

    // All Gemini models failed — try external configured fallback before failing
    if (prepared.providerPref === 'auto' && configuredFallbacks.length > 0) {
      releaseSlot();
      const unary = await synthesizeSpeechWav(input);
      return {
        cached: true,
        wavBuffer: unary.wavBuffer,
        mimeType: unary.mimeType,
        detectedLanguage: unary.detectedLanguage,
        voice: unary.voice,
        provider: unary.provider,
        model: unary.model,
        normalizedChars: unary.normalizedChars,
      };
    }

    throwBestQuotaOrProviderError(lastError);
  } catch (err) {
    releaseSlot();
    throw err;
  }
}

export function getTtsCacheStats(): { entries: number; bytes: number } {
  return { entries: audioCache.size, bytes: audioCacheTotalBytes };
}
