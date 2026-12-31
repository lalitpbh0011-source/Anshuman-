export type VoiceId = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';

export type VoiceLanguage = 'auto' | 'en' | 'hi' | 'hinglish';

export interface VoiceOptionMeta {
  id: VoiceId;
  label: string;
  gender: 'male' | 'female';
  tone: string;
}

export const DEFAULT_VOICE_ID: VoiceId = 'Charon';

export const VOICE_CATALOG: readonly VoiceOptionMeta[] = [
  {
    id: 'Charon',
    label: 'Charon',
    gender: 'male',
    tone: 'Warm, calm, conversational male voice',
  },
  {
    id: 'Puck',
    label: 'Puck',
    gender: 'male',
    tone: 'Friendly, expressive male voice',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir',
    gender: 'male',
    tone: 'Deep, grounded male voice',
  },
  {
    id: 'Kore',
    label: 'Kore',
    gender: 'female',
    tone: 'Clear, natural female voice',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr',
    gender: 'female',
    tone: 'Light, crisp female voice',
  },
] as const;

export const ALLOWED_VOICE_IDS = new Set<VoiceId>(VOICE_CATALOG.map((v) => v.id));

export type VoiceErrorCode =
  | 'API_KEY_MISSING'
  | 'API_KEY_INVALID'
  | 'QUOTA_EXCEEDED'
  | 'DAILY_QUOTA_EXHAUSTED'
  | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_REQUEST'
  | 'UNSUPPORTED_LANGUAGE'
  | 'TOO_LARGE'
  | 'EMPTY_AUDIO'
  | 'EMPTY_TRANSCRIPT'
  | 'ABORTED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR';

export class VoiceServiceError extends Error {
  readonly code: VoiceErrorCode;
  readonly httpStatus: number;
  readonly retryAfterSeconds?: number;
  readonly quotaScope?: 'none' | 'rpm' | 'daily';
  readonly resetAt?: string | null;

  constructor(
    code: VoiceErrorCode,
    message: string,
    httpStatus: number,
    meta?: {
      retryAfterSeconds?: number;
      quotaScope?: 'none' | 'rpm' | 'daily';
      resetAt?: string | null;
    }
  ) {
    super(message);
    this.name = 'VoiceServiceError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = meta?.retryAfterSeconds;
    this.quotaScope = meta?.quotaScope;
    this.resetAt = meta?.resetAt;
  }
}
