import type { GoogleGenAI } from '@google/genai';
import { detectSingleTextLanguage } from '../ai/language.ts';
import type { DetectedLanguage } from '../ai/types.ts';
import { classifyVoiceError, getAudioGenAIClient } from './ttsService.ts';
import { VoiceServiceError, type VoiceLanguage } from './types.ts';

export const STT_MODEL = 'gemini-3.5-transcribe';
const MAX_AUDIO_BYTES = 6 * 1024 * 1024;
const STT_TIMEOUT_MS = 15_000;

const ALLOWED_BASE_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
]);

function normalizeAudioMime(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_BASE_MIMES.has(base)) return null;
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base;
}

export interface SttRequestInput {
  audioBase64?: unknown;
  audioBuffer?: Buffer;
  mimeType: unknown;
  language?: unknown;
  signal?: AbortSignal;
}

export interface SttResult {
  transcript: string;
  model: string;
  detectedLanguage: DetectedLanguage;
}

export async function transcribeSpeechAudio(input: SttRequestInput): Promise<SttResult> {
  const client = getAudioGenAIClient();
  if (!client) {
    throw new VoiceServiceError(
      'API_KEY_MISSING',
      'No AI service key is configured on the server for speech recognition.',
      503
    );
  }

  const hasBuffer = Buffer.isBuffer(input.audioBuffer) && input.audioBuffer.byteLength > 0;
  const hasBase64 = typeof input.audioBase64 === 'string' && input.audioBase64.trim().length > 0;
  if (!hasBuffer && !hasBase64) {
    throw new VoiceServiceError('INVALID_REQUEST', 'No microphone audio was received.', 400);
  }

  const mime = normalizeAudioMime(input.mimeType);
  if (!mime) {
    throw new VoiceServiceError(
      'INVALID_REQUEST',
      'Unsupported microphone audio format for transcription.',
      400
    );
  }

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
        `Unsupported transcription language "${String(input.language)}". Use auto, en, hi, or hinglish.`,
        400
      );
    }
  }

  let decodedBytes: Buffer;
  let base64ForApi: string;
  if (hasBuffer && input.audioBuffer) {
    decodedBytes = input.audioBuffer;
    base64ForApi = decodedBytes.toString('base64');
  } else {
    const cleanedBase64 = String(input.audioBase64)
      .replace(/^data:audio\/[^;]+;base64,/i, '')
      .trim();
    decodedBytes = Buffer.from(cleanedBase64, 'base64');
    base64ForApi = cleanedBase64;
  }

  if (decodedBytes.byteLength < 128) {
    throw new VoiceServiceError(
      'EMPTY_TRANSCRIPT',
      'Recording was too short or silent to recognize speech.',
      400
    );
  }

  if (decodedBytes.byteLength > MAX_AUDIO_BYTES) {
    throw new VoiceServiceError(
      'TOO_LARGE',
      'Audio recording exceeds the 6 MB limit. Try a shorter voice message.',
      413
    );
  }

  const languageNote =
    langHint === 'hi'
      ? 'Use Hindi Devanagari script for Hindi speech, while keeping standard English technical terms (e.g., photosynthesis, electricity, Python) spelled accurately.'
      : langHint === 'hinglish'
        ? 'The student speaks Hinglish (mixed Hindi + English). Preserve the exact natural code-mixed wording faithfully in Latin Hinglish or mixed Devanagari-English without translating.'
        : langHint === 'en'
          ? 'Transcribe accurately in natural English, preserving technical terms and numbers.'
          : 'Auto-detect English, Hindi (Devanagari), or mixed Hinglish accurately in the speaker’s original language without translating between languages.';

  let lastErr: VoiceServiceError | null = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const attemptController = new AbortController();
    const onParentAbort = () => attemptController.abort(input.signal?.reason);
    if (input.signal?.aborted) {
      attemptController.abort(input.signal.reason);
    } else {
      input.signal?.addEventListener('abort', onParentAbort, { once: true });
    }
    const timer = setTimeout(() => {
      attemptController.abort(new Error('STT timeout'));
    }, STT_TIMEOUT_MS);

    try {
      const interaction = await client.interactions.create(
        {
          model: STT_MODEL,
          input: [
            {
              type: 'audio',
              data: base64ForApi,
              mime_type: mime,
            },
            {
              type: 'text',
              text: `Transcribe the spoken student query accurately. ${languageNote} Return ONLY the verbatim transcript without quotes or commentary. If no intelligible speech is present, return an empty string.`,
            },
          ],
          store: false,
        },
        {
          signal: attemptController.signal,
          maxRetries: 0,
        } as Parameters<GoogleGenAI['interactions']['create']>[1]
      );

      const rawTranscript = (interaction as unknown as { output_text?: string }).output_text ?? '';
      const transcript = rawTranscript.trim();

      if (!transcript) {
        throw new VoiceServiceError(
          'EMPTY_TRANSCRIPT',
          'No clear speech was detected. Try speaking a bit closer to your microphone or switching language mode.',
          422
        );
      }

      const detectedLanguage =
        langHint === 'auto' ? detectSingleTextLanguage(transcript) : langHint;

      return {
        transcript,
        model: STT_MODEL,
        detectedLanguage,
      };
    } catch (err: unknown) {
      if (input.signal?.aborted) {
        throw classifyVoiceError(err, input.signal);
      }
      const classified = classifyVoiceError(err, input.signal);
      lastErr = classified;
      if (
        classified.code === 'EMPTY_TRANSCRIPT' ||
        classified.code === 'API_KEY_INVALID' ||
        classified.code === 'QUOTA_EXCEEDED' ||
        classified.code === 'ABORTED'
      ) {
        throw classified;
      }
      // Retry once on transient network/502 error
      if (attempt === 0) {
        continue;
      }
      throw classified;
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw (
    lastErr ??
    new VoiceServiceError(
      'UPSTREAM_ERROR',
      'Could not transcribe microphone audio right now.',
      502
    )
  );
}
