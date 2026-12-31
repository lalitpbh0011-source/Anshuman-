import { VoiceServiceError, type VoiceId } from './types.ts';

export type ServerTtsProviderId = 'gemini' | 'openai' | 'elevenlabs';

export interface TtsProviderInfo {
  id: ServerTtsProviderId;
  label: string;
  configured: boolean;
  priority: number;
  detail: string;
}

const OPENAI_KEY_RE = /^sk-[A-Za-z0-9_-]{20,}$/;
const ELEVENLABS_KEY_RE = /^(?:sk_[A-Za-z0-9]{20,}|[A-Za-z0-9]{24,})$/;

const OPENAI_VOICE_MAP: Record<VoiceId, string> = {
  Charon: 'onyx',
  Puck: 'echo',
  Fenrir: 'ash',
  Kore: 'nova',
  Zephyr: 'shimmer',
};

const DEFAULT_ELEVENLABS_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb'; // George (warm male voice)

function hasValidGeminiKey(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  return key.length >= 16 && !/^MY_/i.test(key);
}

function getValidOpenAIKey(): string | null {
  const key = process.env.OPENAI_API_KEY?.trim() ?? '';
  if (!key || /^MY_/i.test(key) || !OPENAI_KEY_RE.test(key)) return null;
  return key;
}

function getValidElevenLabsKey(): string | null {
  const key = process.env.ELEVENLABS_API_KEY?.trim() ?? '';
  if (!key || /^MY_/i.test(key) || !ELEVENLABS_KEY_RE.test(key)) return null;
  return key;
}

export function listConfiguredServerTtsProviders(): TtsProviderInfo[] {
  const providers: TtsProviderInfo[] = [
    {
      id: 'gemini',
      label: 'Gemini Neural Voice',
      configured: hasValidGeminiKey(),
      priority: 1,
      detail: 'gemini-3.8-flash-lite-tts / gemini-3.8-flash-tts',
    },
  ];

  const openaiKey = getValidOpenAIKey();
  if (openaiKey) {
    providers.push({
      id: 'openai',
      label: 'OpenAI Speech Fallback',
      configured: true,
      priority: 2,
      detail: process.env.OPENAI_TTS_MODEL?.trim() || 'gpt-4o-mini-tts',
    });
  }

  const elevenKey = getValidElevenLabsKey();
  if (elevenKey) {
    providers.push({
      id: 'elevenlabs',
      label: 'ElevenLabs Speech Fallback',
      configured: true,
      priority: 3,
      detail: 'eleven_multilingual_v2',
    });
  }

  return providers;
}

export async function synthesizeWithFallbackServerProvider(params: {
  provider: Exclude<ServerTtsProviderId, 'gemini'>;
  text: string;
  voice: VoiceId;
  signal?: AbortSignal;
}): Promise<{ audioBuffer: Buffer; mimeType: 'audio/wav' | 'audio/mpeg'; model: string }> {
  if (params.provider === 'openai') {
    const apiKey = getValidOpenAIKey();
    if (!apiKey) {
      throw new VoiceServiceError(
        'PROVIDER_UNAVAILABLE',
        'OpenAI fallback speech provider is not configured.',
        503
      );
    }
    const model = process.env.OPENAI_TTS_MODEL?.trim() || 'gpt-4o-mini-tts';
    const mappedVoice = OPENAI_VOICE_MAP[params.voice] ?? 'onyx';

    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        voice: mappedVoice,
        input: params.text,
        response_format: 'wav',
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new VoiceServiceError(
          'API_KEY_INVALID',
          'OpenAI fallback voice credentials were rejected.',
          res.status
        );
      }
      if (res.status === 429) {
        throw new VoiceServiceError(
          'RATE_LIMITED',
          'OpenAI fallback voice provider is temporarily rate limited.',
          429
        );
      }
      throw new VoiceServiceError(
        'UPSTREAM_ERROR',
        'OpenAI fallback voice provider could not synthesize audio.',
        502
      );
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 44) {
      throw new VoiceServiceError('EMPTY_AUDIO', 'OpenAI fallback returned empty audio.', 502);
    }
    return { audioBuffer: buf, mimeType: 'audio/wav', model };
  }

  // ElevenLabs fallback
  const apiKey = getValidElevenLabsKey();
  if (!apiKey) {
    throw new VoiceServiceError(
      'PROVIDER_UNAVAILABLE',
      'ElevenLabs fallback speech provider is not configured.',
      503
    );
  }
  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_ELEVENLABS_VOICE_ID;
  const modelId = 'eleven_multilingual_v2';
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: params.text,
        model_id: modelId,
      }),
      signal: params.signal,
    }
  );

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new VoiceServiceError(
        'API_KEY_INVALID',
        'ElevenLabs fallback credentials were rejected.',
        res.status
      );
    }
    if (res.status === 429) {
      throw new VoiceServiceError(
        'RATE_LIMITED',
        'ElevenLabs fallback voice provider is rate limited.',
        429
      );
    }
    throw new VoiceServiceError(
      'UPSTREAM_ERROR',
      'ElevenLabs fallback voice provider could not synthesize audio.',
      502
    );
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength < 128) {
    throw new VoiceServiceError('EMPTY_AUDIO', 'ElevenLabs fallback returned empty audio.', 502);
  }
  return { audioBuffer: buf, mimeType: 'audio/mpeg', model: modelId };
}
