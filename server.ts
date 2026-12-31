import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { formatStudyContextForPrompt, validatePodChatRequest } from './server/ai/context.ts';
import { buildStudyBuddySystemInstruction } from './server/ai/personality.ts';
import { defaultAIProvider } from './server/ai/provider.ts';
import { acquireChatSlot, acquireVoiceSlot, extractClientKey, logPodEvent, logVoiceEvent } from './server/ai/rateLimit.ts';
import { AIProviderError } from './server/ai/types.ts';
import { analyzeQueryUnderstanding } from './server/ai/understanding.ts';
import { serverMetrics } from './server/perf/metrics.ts';
import { getConfiguredConnectorSummary } from './server/search/connectors.ts';
import { formatResearchContextForPrompt, runLiveResearch } from './server/search/orchestrator.ts';
import type { ResearchBundle } from './server/search/types.ts';
import { STT_MODEL, transcribeSpeechAudio } from './server/voice/sttService.ts';
import {
  getAudioGenAIClient,
  getVoiceEngineStatus,
  PCM_BITS_PER_SAMPLE,
  PCM_CHANNELS,
  PCM_SAMPLE_RATE,
  requestVoiceQuotaRetry,
  streamSpeechPcm,
  synthesizeSpeechWav,
  TTS_MODEL,
} from './server/voice/ttsService.ts';
import { DEFAULT_VOICE_ID, VOICE_CATALOG, VoiceServiceError } from './server/voice/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MODES = new Set([
  'explain_chapter',
  'revision_plan',
  'practice_questions',
  'study_plan',
  'weak_topics',
  'test_analysis',
  'free_ask',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function createServer() {
  const app = express();

  // Pre-warm AI and Voice SDK clients at boot to avoid first-request cold client init
  defaultAIProvider.prewarm?.();
  getAudioGenAIClient();

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // Fast binary voice-to-text upload (avoids client FileReader base64 conversion + ~33% payload bloat)
  app.post(
    '/api/pod/stt-raw',
    express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '7mb' }),
    async (req, res) => {
      const startedAt = Date.now();
      const clientKey = extractClientKey(req.ip, req.headers['x-forwarded-for'] as string | undefined);
      const slot = acquireVoiceSlot(clientKey);

      if (!slot.allowed) {
        res.setHeader('Retry-After', String(slot.retryAfterSeconds));
        logVoiceEvent({
          kind: 'stt',
          outcome: 'rate_limited',
          status: 429,
          durationMs: Date.now() - startedAt,
          model: STT_MODEL,
          errorCode: 'RATE_LIMITED',
        });
        res.status(429).json({
          error: `Voice recognition is busy. Please wait ${slot.retryAfterSeconds}s and retry.`,
          code: 'RATE_LIMITED',
        });
        return;
      }

      const abortController = new AbortController();
      const onClientClose = () => {
        if (!res.writableEnded) {
          abortController.abort(new Error('Client disconnected'));
        }
      };
      res.on('close', onClientClose);

      try {
        const audioBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const mimeType =
          (typeof req.headers['x-audio-mime'] === 'string' && req.headers['x-audio-mime']) ||
          (typeof req.headers['content-type'] === 'string' && req.headers['content-type']) ||
          'audio/webm';
        const language =
          (typeof req.headers['x-voice-language'] === 'string' && req.headers['x-voice-language']) ||
          (typeof req.query.language === 'string' ? req.query.language : 'auto');

        const result = await transcribeSpeechAudio({
          audioBuffer,
          mimeType,
          language,
          signal: abortController.signal,
        });

        const totalMs = Date.now() - startedAt;
        serverMetrics.recordStt({ outcome: 'ok', durationMs: totalMs });
        logVoiceEvent({
          kind: 'stt',
          outcome: 'ok',
          status: 200,
          durationMs: totalMs,
          model: result.model,
          bytes: audioBuffer.byteLength,
        });

        res.json({
          transcript: result.transcript,
          model: result.model,
          detectedLanguage: result.detectedLanguage,
        });
      } catch (err: unknown) {
        const vErr =
          err instanceof VoiceServiceError
            ? err
            : new VoiceServiceError(
                'UPSTREAM_ERROR',
                'Could not transcribe microphone audio right now.',
                502
              );
        const outcome =
          vErr.code === 'ABORTED'
            ? 'aborted'
            : vErr.code === 'INVALID_REQUEST' ||
                vErr.code === 'UNSUPPORTED_LANGUAGE' ||
                vErr.code === 'TOO_LARGE' ||
                vErr.code === 'EMPTY_TRANSCRIPT'
              ? 'invalid'
              : 'error';
        const totalMs = Date.now() - startedAt;
        serverMetrics.recordStt({
          outcome: outcome === 'aborted' ? 'aborted' : 'error',
          durationMs: totalMs,
        });
        logVoiceEvent({
          kind: 'stt',
          outcome,
          status: vErr.httpStatus,
          durationMs: totalMs,
          model: STT_MODEL,
          errorCode: vErr.code,
        });
        if (vErr.code === 'ABORTED' || res.writableEnded) {
          if (!res.writableEnded) res.end();
          return;
        }
        res.status(vErr.httpStatus).json({ error: vErr.message, code: vErr.code });
      } finally {
        res.off('close', onClientClose);
        slot.release();
      }
    }
  );

  // Dedicated body parser limit for JSON base64 voice-to-text audio uploads (zero disk retention)
  app.post('/api/pod/stt', express.json({ limit: '9mb' }), async (req, res) => {
    const startedAt = Date.now();
    const clientKey = extractClientKey(req.ip, req.headers['x-forwarded-for'] as string | undefined);
    const slot = acquireVoiceSlot(clientKey);

    if (!slot.allowed) {
      res.setHeader('Retry-After', String(slot.retryAfterSeconds));
      logVoiceEvent({
        kind: 'stt',
        outcome: 'rate_limited',
        status: 429,
        durationMs: Date.now() - startedAt,
        model: STT_MODEL,
        errorCode: 'RATE_LIMITED',
      });
      res.status(429).json({
        error: `Voice recognition is busy. Please wait ${slot.retryAfterSeconds}s and retry.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort(new Error('Client disconnected'));
      }
    };
    res.on('close', onClientClose);

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await transcribeSpeechAudio({
        audioBase64: body.audioBase64,
        mimeType: body.mimeType,
        language: body.language,
        signal: abortController.signal,
      });

      const totalMs = Date.now() - startedAt;
      serverMetrics.recordStt({ outcome: 'ok', durationMs: totalMs });
      logVoiceEvent({
        kind: 'stt',
        outcome: 'ok',
        status: 200,
        durationMs: totalMs,
        model: result.model,
      });

      res.json({
        transcript: result.transcript,
        model: result.model,
        detectedLanguage: result.detectedLanguage,
      });
    } catch (err: unknown) {
      const vErr =
        err instanceof VoiceServiceError
          ? err
          : new VoiceServiceError(
              'UPSTREAM_ERROR',
              'Could not transcribe microphone audio right now.',
              502
            );
      const outcome =
        vErr.code === 'ABORTED'
          ? 'aborted'
          : vErr.code === 'INVALID_REQUEST' ||
              vErr.code === 'UNSUPPORTED_LANGUAGE' ||
              vErr.code === 'TOO_LARGE' ||
              vErr.code === 'EMPTY_TRANSCRIPT'
            ? 'invalid'
            : 'error';
      const totalMs = Date.now() - startedAt;
      serverMetrics.recordStt({
        outcome: outcome === 'aborted' ? 'aborted' : 'error',
        durationMs: totalMs,
      });
      logVoiceEvent({
        kind: 'stt',
        outcome,
        status: vErr.httpStatus,
        durationMs: totalMs,
        model: STT_MODEL,
        errorCode: vErr.code,
      });
      if (vErr.code === 'ABORTED' || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }
      res.status(vErr.httpStatus).json({ error: vErr.message, code: vErr.code });
    } finally {
      res.off('close', onClientClose);
      slot.release();
    }
  });

  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    const aiConfigured = defaultAIProvider.isConfigured();
    const voiceConfigured = Boolean(getAudioGenAIClient());
    const connectors = getConfiguredConnectorSummary();
    const voiceStatus = getVoiceEngineStatus();
    res.json({
      status: 'ok',
      aiConfigured,
      model: defaultAIProvider.defaultModel,
      provider: defaultAIProvider.name,
      podStreaming: true,
      supportedLanguages: ['auto', 'en', 'hi', 'hinglish'],
      liveSearchEnabled: connectors.some((c) => c.active),
      activeConnectors: connectors.filter((c) => c.active).map((c) => c.id),
      voice: {
        ttsEnabled: voiceConfigured || voiceStatus.fallbackProviders.length > 0,
        sttEnabled: voiceConfigured,
        ttsModel: TTS_MODEL,
        sttModel: STT_MODEL,
        defaultVoice: DEFAULT_VOICE_ID,
        voices: VOICE_CATALOG,
        status: voiceStatus,
      },
    });
  });

  app.get('/api/pod/voice/status', (_req, res) => {
    res.json(getVoiceEngineStatus());
  });

  app.post('/api/pod/voice/retry', (_req, res) => {
    const result = requestVoiceQuotaRetry();
    res.json(result);
  });

  app.get('/api/pod/metrics', (_req, res) => {
    res.json(serverMetrics.snapshot());
  });

  app.post('/api/pod/tts-stream', async (req, res) => {
    const startedAt = Date.now();
    const clientKey = extractClientKey(req.ip, req.headers['x-forwarded-for'] as string | undefined);
    const slot = acquireVoiceSlot(clientKey);

    if (!slot.allowed) {
      res.setHeader('Retry-After', String(slot.retryAfterSeconds));
      logVoiceEvent({
        kind: 'tts',
        outcome: 'rate_limited',
        status: 429,
        durationMs: Date.now() - startedAt,
        model: TTS_MODEL,
        errorCode: 'RATE_LIMITED',
      });
      res.status(429).json({
        error: `Voice engine is busy. Please wait ${slot.retryAfterSeconds}s.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: slot.retryAfterSeconds,
        quotaScope: 'rpm',
        voiceStatus: getVoiceEngineStatus(),
      });
      return;
    }

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort(new Error('Client disconnected'));
      }
    };
    res.on('close', onClientClose);

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await streamSpeechPcm({
        text: typeof body.text === 'string' ? body.text : '',
        voice: body.voice,
        language: body.language,
        provider: body.provider,
        signal: abortController.signal,
      });

      const firstAudioMs = Date.now() - startedAt;

      if (res.writableEnded || res.destroyed) return;

      if (result.cached) {
        const totalMs = Date.now() - startedAt;
        serverMetrics.recordTts({
          streaming: true,
          outcome: 'ok',
          cached: true,
          firstAudioMs,
          totalMs,
        });
        logVoiceEvent({
          kind: 'tts',
          outcome: 'ok',
          status: 200,
          durationMs: totalMs,
          model: result.model,
          cached: true,
          bytes: result.wavBuffer.byteLength,
        });
        res.status(200);
        res.setHeader('Content-Type', result.mimeType);
        res.setHeader('Content-Length', String(result.wavBuffer.byteLength));
        res.setHeader('X-Audio-Format', result.mimeType === 'audio/mpeg' ? 'mpeg' : 'wav');
        res.setHeader('X-Audio-Cache', 'HIT');
        res.setHeader('X-Voice-Provider', result.provider);
        res.setHeader('X-Voice-Model', result.model);
        res.setHeader('X-Detected-Speech-Lang', result.detectedLanguage);
        res.setHeader('X-Voice-Id', result.voice);
        res.send(result.wavBuffer);
        return;
      }

      res.status(200);
      res.setHeader('Content-Type', 'audio/l16');
      res.setHeader('X-Audio-Format', 'pcm-s16le-24000');
      res.setHeader('X-Audio-Sample-Rate', String(PCM_SAMPLE_RATE));
      res.setHeader('X-Audio-Channels', String(PCM_CHANNELS));
      res.setHeader('X-Audio-Bits', String(PCM_BITS_PER_SAMPLE));
      res.setHeader('X-Audio-Cache', 'MISS');
      res.setHeader('X-Voice-Provider', result.provider);
      res.setHeader('X-Voice-Model', result.model);
      res.setHeader('X-Detected-Speech-Lang', result.detectedLanguage);
      res.setHeader('X-Voice-Id', result.voice);
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let totalBytes = result.firstChunk.byteLength;
      res.write(result.firstChunk);

      for await (const chunk of result.restStream) {
        if (res.writableEnded || res.destroyed || abortController.signal.aborted) {
          break;
        }
        totalBytes += chunk.byteLength;
        res.write(chunk);
      }

      const totalMs = Date.now() - startedAt;
      serverMetrics.recordTts({
        streaming: true,
        outcome: abortController.signal.aborted ? 'aborted' : 'ok',
        cached: false,
        firstAudioMs,
        totalMs,
      });
      logVoiceEvent({
        kind: 'tts',
        outcome: abortController.signal.aborted ? 'aborted' : 'ok',
        status: 200,
        durationMs: totalMs,
        model: result.model,
        cached: false,
        bytes: totalBytes,
      });

      if (!res.writableEnded) {
        res.end();
      }
    } catch (err: unknown) {
      const vErr =
        err instanceof VoiceServiceError
          ? err
          : new VoiceServiceError(
              'UPSTREAM_ERROR',
              'Could not synthesize speech audio right now.',
              502
            );
      const isQuotaLimit =
        vErr.code === 'DAILY_QUOTA_EXHAUSTED' ||
        vErr.code === 'RATE_LIMITED' ||
        vErr.code === 'QUOTA_EXCEEDED';
      const outcome =
        vErr.code === 'ABORTED'
          ? 'aborted'
          : isQuotaLimit
            ? 'rate_limited'
            : vErr.code === 'INVALID_REQUEST' || vErr.code === 'UNSUPPORTED_LANGUAGE'
              ? 'invalid'
              : 'error';
      const totalMs = Date.now() - startedAt;
      serverMetrics.recordTts({
        streaming: true,
        outcome: outcome === 'aborted' ? 'aborted' : 'error',
        totalMs,
      });
      logVoiceEvent({
        kind: 'tts',
        outcome,
        status: vErr.httpStatus,
        durationMs: totalMs,
        model: TTS_MODEL,
        errorCode: vErr.code,
      });
      if (vErr.code === 'ABORTED' || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (!res.headersSent) {
        if (vErr.retryAfterSeconds) {
          res.setHeader('Retry-After', String(vErr.retryAfterSeconds));
        }
        res.status(vErr.httpStatus).json({
          error: vErr.message,
          code: vErr.code,
          retryAfterSeconds: vErr.retryAfterSeconds,
          quotaScope: vErr.quotaScope,
          resetAt: vErr.resetAt,
          voiceStatus: getVoiceEngineStatus(),
        });
      } else {
        res.end();
      }
    } finally {
      res.off('close', onClientClose);
      slot.release();
    }
  });

  app.post('/api/pod/tts', async (req, res) => {
    const startedAt = Date.now();
    const clientKey = extractClientKey(req.ip, req.headers['x-forwarded-for'] as string | undefined);
    const slot = acquireVoiceSlot(clientKey);

    if (!slot.allowed) {
      res.setHeader('Retry-After', String(slot.retryAfterSeconds));
      logVoiceEvent({
        kind: 'tts',
        outcome: 'rate_limited',
        status: 429,
        durationMs: Date.now() - startedAt,
        model: TTS_MODEL,
        errorCode: 'RATE_LIMITED',
      });
      res.status(429).json({
        error: `Voice engine is busy. Please wait ${slot.retryAfterSeconds}s.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: slot.retryAfterSeconds,
        quotaScope: 'rpm',
        voiceStatus: getVoiceEngineStatus(),
      });
      return;
    }

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort(new Error('Client disconnected'));
      }
    };
    res.on('close', onClientClose);

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await synthesizeSpeechWav({
        text: typeof body.text === 'string' ? body.text : '',
        voice: body.voice,
        language: body.language,
        provider: body.provider,
        signal: abortController.signal,
      });

      const totalMs = Date.now() - startedAt;
      serverMetrics.recordTts({
        streaming: false,
        outcome: 'ok',
        cached: result.cached,
        firstAudioMs: totalMs,
        totalMs,
      });
      logVoiceEvent({
        kind: 'tts',
        outcome: 'ok',
        status: 200,
        durationMs: totalMs,
        model: result.model,
        cached: result.cached,
        bytes: result.wavBuffer.byteLength,
      });

      if (res.writableEnded || res.destroyed) return;
      res.status(200);
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.wavBuffer.byteLength));
      res.setHeader('X-Audio-Cache', result.cached ? 'HIT' : 'MISS');
      res.setHeader('X-Voice-Provider', result.provider);
      res.setHeader('X-Voice-Model', result.model);
      res.setHeader('X-Detected-Speech-Lang', result.detectedLanguage);
      res.setHeader('X-Voice-Id', result.voice);
      res.send(result.wavBuffer);
    } catch (err: unknown) {
      const vErr =
        err instanceof VoiceServiceError
          ? err
          : new VoiceServiceError(
              'UPSTREAM_ERROR',
              'Could not synthesize speech audio right now.',
              502
            );
      const isQuotaLimit =
        vErr.code === 'DAILY_QUOTA_EXHAUSTED' ||
        vErr.code === 'RATE_LIMITED' ||
        vErr.code === 'QUOTA_EXCEEDED';
      const outcome =
        vErr.code === 'ABORTED'
          ? 'aborted'
          : isQuotaLimit
            ? 'rate_limited'
            : vErr.code === 'INVALID_REQUEST' || vErr.code === 'UNSUPPORTED_LANGUAGE'
              ? 'invalid'
              : 'error';
      const totalMs = Date.now() - startedAt;
      serverMetrics.recordTts({
        streaming: false,
        outcome: outcome === 'aborted' ? 'aborted' : 'error',
        totalMs,
      });
      logVoiceEvent({
        kind: 'tts',
        outcome,
        status: vErr.httpStatus,
        durationMs: totalMs,
        model: TTS_MODEL,
        errorCode: vErr.code,
      });
      if (vErr.code === 'ABORTED' || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (vErr.retryAfterSeconds) {
        res.setHeader('Retry-After', String(vErr.retryAfterSeconds));
      }
      res.status(vErr.httpStatus).json({
        error: vErr.message,
        code: vErr.code,
        retryAfterSeconds: vErr.retryAfterSeconds,
        quotaScope: vErr.quotaScope,
        resetAt: vErr.resetAt,
        voiceStatus: getVoiceEngineStatus(),
      });
    } finally {
      res.off('close', onClientClose);
      slot.release();
    }
  });

  function serializeResearchPayload(bundle: ResearchBundle) {
    return {
      performed: bundle.performed,
      status: bundle.status,
      action: bundle.action,
      mode: bundle.mode,
      intent: bundle.intent,
      queries: bundle.queries,
      conflictDetected: bundle.conflictDetected,
      cached: bundle.cached,
      retrievedAt: bundle.retrievedAt,
      connectorIdsUsed: bundle.connectorIdsUsed,
      unavailableReason: bundle.unavailableReason,
      sources: bundle.sources.map((s) => ({
        index: s.index,
        title: s.title,
        url: s.url,
        domain: s.domain,
        snippet: s.snippet,
        publishedAt: s.publishedAt,
        publishedLabel: s.publishedLabel,
        retrievedAt: s.retrievedAt,
        freshness: s.freshness,
        providerLabel: s.providerLabel,
        isOfficial: s.isOfficial,
        pageFetched: Boolean(s.pageFetched),
      })),
    };
  }

  async function runBoundedLiveResearch(params: {
    latestUserText: string;
    requestedMode: import('./server/search/types.ts').ResearchMode;
    bypassCache?: boolean;
    signal: AbortSignal;
    onProgress?: (
      stage: 'deciding' | 'searching' | 'reading',
      decision: import('./server/search/types.ts').SearchDecision
    ) => void;
  }): Promise<ResearchBundle> {
    const researchStartedAt = Date.now();
    const researchController = new AbortController();
    let timedOut = false;
    const onParentAbort = () => researchController.abort(params.signal.reason);
    if (params.signal.aborted) {
      researchController.abort(params.signal.reason);
    } else {
      params.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timeoutBudgetMs =
      params.requestedMode === 'deep' ||
      params.requestedMode === 'official' ||
      params.requestedMode === 'compare'
        ? 11_500
        : 8_500;
    const timer = setTimeout(() => {
      timedOut = true;
      researchController.abort(new Error('Live research timeout'));
    }, timeoutBudgetMs);

    try {
      const bundle = await runLiveResearch({
        latestUserText: params.latestUserText,
        requestedMode: params.requestedMode,
        bypassCache: params.bypassCache,
        signal: researchController.signal,
        onProgress: params.onProgress,
      });
      if (bundle.performed) {
        serverMetrics.recordResearch(Date.now() - researchStartedAt, bundle.cached);
      }
      return bundle;
    } catch (err: unknown) {
      if (params.signal.aborted) {
        throw err;
      }
      if (timedOut) {
        return {
          performed: true,
          status: 'unavailable',
          action: 'live_search',
          mode: params.requestedMode,
          intent: 'general_knowledge',
          queries: [],
          sources: [],
          conflictDetected: false,
          conflictNote: null,
          cached: false,
          retrievedAt: new Date().toISOString(),
          connectorIdsUsed: [],
          unavailableReason: 'Live web verification timed out; answering from core study knowledge.',
        };
      }
      throw err;
    } finally {
      clearTimeout(timer);
      params.signal.removeEventListener('abort', onParentAbort);
    }
  }

  app.post('/api/pod/chat', async (req, res) => {
    const startedAt = Date.now();
    const activeModel = defaultAIProvider.defaultModel;
    const clientKey = extractClientKey(req.ip, req.headers['x-forwarded-for'] as string | undefined);
    const slot = acquireChatSlot(clientKey);

    if (!slot.allowed) {
      res.setHeader('Retry-After', String(slot.retryAfterSeconds));
      logPodEvent({
        outcome: 'rate_limited',
        status: 429,
        durationMs: Date.now() - startedAt,
        model: activeModel,
        errorCode: 'RATE_LIMITED',
      });
      res.status(429).json({
        error: `Too many requests right now. Please wait ${slot.retryAfterSeconds}s before trying again.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: slot.retryAfterSeconds,
      });
      return;
    }

    const abortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort(new Error('Client disconnected'));
      }
    };
    res.on('close', onClientClose);

    try {
      const validated = validatePodChatRequest(req.body);
      const formattedStudyContext = formatStudyContextForPrompt(validated.studyContext);
      const latestUserMessage = validated.messages[validated.messages.length - 1]?.text ?? '';

      if (!defaultAIProvider.isConfigured()) {
        throw new AIProviderError(
          'API_KEY_MISSING',
          'No AI provider key is configured on the server. Set GEMINI_API_KEY in the Secrets panel to enable Study Buddy AI.',
          503
        );
      }

      // Non-streaming JSON mode (fallback / automated verification)
      if (!validated.stream) {
        const researchBundle = await runBoundedLiveResearch({
          latestUserText: latestUserMessage,
          requestedMode: validated.researchMode,
          bypassCache: validated.bypassCache,
          signal: abortController.signal,
        });

        const understanding = analyzeQueryUnderstanding({
          messages: validated.messages,
          voiceOrigin: validated.voiceOrigin,
          teacherMode: validated.teacherMode,
          researchPerformed: researchBundle.performed && researchBundle.sources.length > 0,
        });
        const researchContext = formatResearchContextForPrompt(researchBundle);
        const systemInstruction = buildStudyBuddySystemInstruction({
          languagePreference: validated.languagePreference,
          detectedLanguage: validated.detectedLanguage,
          languageContinuitySource: validated.languageContinuitySource,
          mixedDevanagariEnglish: validated.mixedDevanagariEnglish,
          formattedStudyContext,
          olderSummaryNote: validated.olderSummaryNote,
          researchContext,
          researchMode: researchBundle.mode,
          understanding,
        });

        const result = await defaultAIProvider.generateChat({
          model: activeModel,
          systemInstruction,
          messages: validated.messages,
          thinkingLevel: understanding.thinkingLevel,
          signal: abortController.signal,
        });
        const totalMs = Date.now() - startedAt;
        serverMetrics.recordChat({
          outcome: 'ok',
          totalMs,
          ttftMs: result.ttftMs,
        });
        logPodEvent({
          outcome: 'ok',
          status: 200,
          durationMs: totalMs,
          model: result.model,
          lang: validated.detectedLanguage,
          turns: validated.messages.length,
          outputChars: result.text.length,
        });
        res.json({
          conversationId: validated.conversationId,
          reply: result.text,
          model: result.model,
          detectedLanguage: validated.detectedLanguage,
          languageContinuitySource: validated.languageContinuitySource,
          truncatedTurns: validated.truncatedTurns,
          redactedSensitiveInput: validated.redactedSensitiveInput,
          research: serializeResearchPayload(researchBundle),
        });
        return;
      }

      // Real SSE streaming mode (live research progress -> citation metadata -> streamed answer)
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const writeEvent = (event: string, payload: Record<string, unknown>) => {
        if (res.writableEnded || res.destroyed) return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      writeEvent('meta', {
        conversationId: validated.conversationId,
        model: activeModel,
        detectedLanguage: validated.detectedLanguage,
        languageContinuitySource: validated.languageContinuitySource,
        truncatedTurns: validated.truncatedTurns,
        redactedSensitiveInput: validated.redactedSensitiveInput,
      });

      const researchBundle = await runBoundedLiveResearch({
        latestUserText: latestUserMessage,
        requestedMode: validated.researchMode,
        bypassCache: validated.bypassCache,
        signal: abortController.signal,
        onProgress: (stage, decision) => {
          if (decision.action !== 'direct' && decision.action !== 'unverifiable') {
            writeEvent('research_progress', {
              stage,
              mode: decision.effectiveMode,
              action: decision.action,
              queries: decision.queries,
            });
          }
        },
      });

      writeEvent('research', serializeResearchPayload(researchBundle));

      const understanding = analyzeQueryUnderstanding({
        messages: validated.messages,
        voiceOrigin: validated.voiceOrigin,
        teacherMode: validated.teacherMode,
        researchPerformed: researchBundle.performed && researchBundle.sources.length > 0,
      });
      const researchContext = formatResearchContextForPrompt(researchBundle);
      const systemInstruction = buildStudyBuddySystemInstruction({
        languagePreference: validated.languagePreference,
        detectedLanguage: validated.detectedLanguage,
        languageContinuitySource: validated.languageContinuitySource,
        mixedDevanagariEnglish: validated.mixedDevanagariEnglish,
        formattedStudyContext,
        olderSummaryNote: validated.olderSummaryNote,
        researchContext,
        researchMode: researchBundle.mode,
        understanding,
      });

      const result = await defaultAIProvider.streamChat(
        {
          model: activeModel,
          systemInstruction,
          messages: validated.messages,
          thinkingLevel: understanding.thinkingLevel,
          signal: abortController.signal,
        },
        {
          onDelta: (text) => {
            writeEvent('delta', { text });
          },
        }
      );

      const totalMs = Date.now() - startedAt;
      serverMetrics.recordChat({
        outcome: 'ok',
        totalMs,
        ttftMs: result.ttftMs,
      });

      writeEvent('done', {
        conversationId: validated.conversationId,
        model: result.model,
        detectedLanguage: validated.detectedLanguage,
        languageContinuitySource: validated.languageContinuitySource,
        finishReason: result.finishReason,
        truncatedTurns: validated.truncatedTurns,
        ttftMs: result.ttftMs,
        totalMs,
      });

      logPodEvent({
        outcome: 'ok',
        status: 200,
        durationMs: totalMs,
        model: result.model,
        lang: validated.detectedLanguage,
        turns: validated.messages.length,
        outputChars: result.outputChars,
      });

      if (!res.writableEnded) {
        res.end();
      }
    } catch (err: unknown) {
      const isAbortErr = err instanceof Error && err.name === 'AbortError';
      const providerErr = isAbortErr
        ? new AIProviderError('ABORTED', 'Generation stopped.', 499)
        : err instanceof AIProviderError
          ? err
          : new AIProviderError(
              'UPSTREAM_ERROR',
              'The AI service encountered an unexpected error. Please retry.',
              502
            );

      const outcome =
        providerErr.code === 'ABORTED'
          ? 'aborted'
          : providerErr.code === 'INVALID_REQUEST' || providerErr.code === 'UNSUPPORTED_LANGUAGE'
            ? 'invalid'
            : 'error';
      const totalMs = Date.now() - startedAt;
      serverMetrics.recordChat({
        outcome: outcome === 'aborted' ? 'aborted' : 'error',
        totalMs,
      });

      logPodEvent({
        outcome,
        status: providerErr.httpStatus,
        durationMs: totalMs,
        model: activeModel,
        errorCode: providerErr.code,
      });

      if (providerErr.code === 'ABORTED') {
        if (!res.writableEnded) res.end();
        return;
      }

      if (!res.headersSent) {
        res.status(providerErr.httpStatus).json({
          error: providerErr.message,
          code: providerErr.code,
        });
      } else if (!res.writableEnded) {
        res.write(
          `event: error\ndata: ${JSON.stringify({
            code: providerErr.code,
            message: providerErr.message,
          })}\n\n`
        );
        res.end();
      }
    } finally {
      res.off('close', onClientClose);
      slot.release();
    }
  });

  app.post('/api/ai', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'No AI provider API key is configured on the server. Set GEMINI_API_KEY in the Secrets panel to enable the AI Study Assistant. All other STUDY OS 2027 features continue to work offline.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const mode = typeof body?.mode === 'string' && ALLOWED_MODES.has(body.mode) ? body.mode : 'free_ask';
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    const contextText = typeof body?.context === 'string' ? body.context.trim().slice(0, 12000) : '';

    if (!prompt && mode === 'free_ask') {
      res.status(400).json({ error: 'Please enter a study question before sending.' });
      return;
    }
    if (prompt.length > 4000) {
      res.status(400).json({ error: 'Prompt is too long. Please keep it under 4,000 characters.' });
      return;
    }

    const modeInstructions: Record<string, string> = {
      explain_chapter:
        'Explain the requested CBSE Class 10 chapter or concept clearly with core definitions, key formulas/points, common board exam mistakes, and a short recap.',
      revision_plan:
        'Create a practical, realistic revision schedule based strictly on the student’s actual progress data provided below.',
      practice_questions:
        'Generate 5–7 CBSE Class 10 board-style practice questions (mix of MCQs, short-answer, and 1 competency-based question) with concise answer hints.',
      study_plan:
        'Build a balanced, realistic daily or weekly study plan tailored to the student’s saved syllabus progress and daily target.',
      weak_topics:
        'Identify weak or under-studied subjects and chapters strictly from the student’s real saved data (low progress, missing PYQs/tests, or low test marks). Never invent records.',
      test_analysis:
        'Analyze the student’s real test marks provided below, highlighting strengths, score gaps, and focused next steps before the next exam.',
      free_ask:
        'Answer the student’s CBSE Class 10 academic question clearly, accurately, and concisely.',
    };

    const systemInstruction = [
      'You are an academic tutor for a CBSE Class 10 student preparing for the 2026–27 board examinations.',
      'Be accurate, concise, encouraging, and structured using clean plain text headings and bullet points.',
      'Never fabricate study statistics, test marks, or completed chapters that are not present in the provided student context.',
      'If syllabus specifics might vary in the latest official CBSE 2026–27 circular, remind the student briefly to cross-check.',
      modeInstructions[mode],
    ].join(' ');

    const combinedInput = [
      contextText ? `Student Academic Context (from local records):\n${contextText}` : '',
      prompt ? `Student Request:\n${prompt}` : `Perform task: ${mode.replace('_', ' ')}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort(new Error('Client disconnected'));
      }
    };
    res.on('close', onClose);

    try {
      const result = await defaultAIProvider.generateChat({
        model: defaultAIProvider.defaultModel,
        systemInstruction,
        messages: [{ role: 'user', text: combinedInput }],
        signal: abortController.signal,
      });

      res.json({ reply: result.text, model: result.model });
    } catch (err: unknown) {
      if (err instanceof AIProviderError) {
        if (err.code === 'ABORTED') {
          if (!res.writableEnded) res.end();
          return;
        }
        res.status(err.httpStatus).json({ error: err.message, code: err.code });
        return;
      }
      const message = err instanceof Error ? err.message : 'Unexpected upstream AI error.';
      res.status(502).json({
        error: `AI request failed: ${message}`,
        code: 'UPSTREAM_ERROR',
      });
    } finally {
      res.off('close', onClose);
    }
  });

  if (!IS_PROD) {
    // Neutralize any stale dev-mode PWA requests cached by an older dev SW.
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send('export default function registerDevSW() {}\n');
    });

    const selfDestructSW = `self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('workbox-precache'))
          .map((key) => caches.delete(key))
      );
    } catch {}
    await self.clients.claim();
    await self.registration.unregister();
  })());
});
`;
    app.get(['/dev-sw.js', '/sw.js', '/registerSW.js'], (req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      if (req.path === '/registerSW.js') {
        res.send('// Dev mode: offline SW disabled\n');
        return;
      }
      res.send(selfDestructSW);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`STUDY OS 2027 running at http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
