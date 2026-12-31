import type {
  PodDetectedLanguage,
  PodLanguagePreference,
  PodVoiceProviderInfo,
  PodVoiceServerStatus,
  ServerTtsProviderId,
} from './podAiClient';
import { podPerf } from './podPerf';
import {
  inferChunkSpeechLanguage,
  sanitizeChunkForDisplayOrSpeech,
  splitFullMessageIntoSpeechChunks,
} from './podVoiceText';

export type VoiceId = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';

export interface VoiceOption {
  id: VoiceId;
  label: string;
  gender: 'male' | 'female';
  tone: string;
}

export const DEFAULT_VOICE_ID: VoiceId = 'Charon';

export const DEFAULT_VOICES: readonly VoiceOption[] = [
  { id: 'Charon', label: 'Charon', gender: 'male', tone: 'Warm, calm male voice' },
  { id: 'Puck', label: 'Puck', gender: 'male', tone: 'Friendly, expressive male voice' },
  { id: 'Fenrir', label: 'Fenrir', gender: 'male', tone: 'Deep, grounded male voice' },
  { id: 'Kore', label: 'Kore', gender: 'female', tone: 'Clear, natural female voice' },
  { id: 'Zephyr', label: 'Zephyr', gender: 'female', tone: 'Light, crisp female voice' },
] as const;

export type PlaybackStatus = 'idle' | 'buffering' | 'playing' | 'paused';
export type MicStatus = 'idle' | 'requesting' | 'listening' | 'transcribing';

export type VoiceProviderChoice = 'auto' | ServerTtsProviderId | 'browser' | 'none';
export type ActiveVoiceProvider = ServerTtsProviderId | 'browser' | 'none';
export type VoiceStatusIndicatorState =
  | 'ready'
  | 'generating'
  | 'rate_limited'
  | 'daily_exhausted'
  | 'fallback_active'
  | 'text_only';

export interface VoicePlaybackSnapshot {
  status: PlaybackStatus;
  activeMessageId: string | null;
  lipSyncSupported: boolean;
  errorMessage: string | null;
  activeProvider: ActiveVoiceProvider;
  statusMode: VoiceStatusIndicatorState;
  statusExplanation: string;
  retryAfterSeconds: number;
  browserSpeechAvailable: boolean;
}

export interface MicCaptureSnapshot {
  status: MicStatus;
  errorMessage: string | null;
  lastDetectedLanguage?: PodDetectedLanguage;
}

interface QueuedChunk {
  text: string;
  language: PodLanguagePreference;
  voice: VoiceId;
}

const CLIENT_WAV_CACHE_MAX = 48;
const COALESCE_MAX_CHARS = 950;
const REPLAY_DEBOUNCE_MS = 350;
const PCM_SAMPLE_RATE = 24_000;
const VAD_WARMUP_MS = 380;
const VAD_SILENCE_STOP_MS = 1_550;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function isAbortLikeError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error) {
    if (err.name === 'AbortError') return true;
    const lower = err.message.toLowerCase();
    if (lower.includes('aborted') || lower.includes('abort')) return true;
  }
  return false;
}

function buildWavFromPcmParts(parts: Uint8Array[], totalPcmBytes: number): ArrayBuffer {
  const out = new Uint8Array(44 + totalPcmBytes);
  const view = new DataView(out.buffer);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      out[offset + i] = str.charCodeAt(i);
    }
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + totalPcmBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, PCM_SAMPLE_RATE, true);
  view.setUint32(28, PCM_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, totalPcmBytes, true);

  let offset = 44;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out.buffer;
}

function hasBrowserSpeechSupport(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'speechSynthesis' in window &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export class PodVoiceEngine {
  private audioCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private activeStreamingSources = new Set<AudioBufferSourceNode>();
  private currentBuffer: AudioBuffer | null = null;
  private htmlAudio: HTMLAudioElement | null = null;
  private htmlAudioUrl: string | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private browserStartGuardTimer: number | null = null;

  private sessionId = 0;
  private status: PlaybackStatus = 'idle';
  private activeMessageId: string | null = null;
  private streamClosed = true;
  private queue: QueuedChunk[] = [];
  private activeFetchControllers = new Set<AbortController>();
  private isPlayingLoopActive = false;
  private playbackSessionStartedAt = 0;
  private recordedFirstAudioForSession = false;

  // Replay deduplication guard
  private lastPlayAttempt: { key: string; atMs: number } | null = null;

  // Lookahead prefetch (disabled for Gemini to preserve daily quota)
  private prefetchEntry: {
    key: string;
    controller: AbortController;
    promise: Promise<ArrayBuffer>;
  } | null = null;

  private voice: VoiceId = DEFAULT_VOICE_ID;
  private rate = 1.0;
  private volume = 0.92;
  private autoSpeakEnabled = true;
  private providerPreference: VoiceProviderChoice = 'auto';
  private lipSyncSupported = true;
  private errorMessage: string | null = null;

  // Server quota & provider tracking
  private geminiConfigured = true;
  private serverFallbackProviders: PodVoiceProviderInfo[] = [];
  private serverQuotaState: 'ready' | 'rate_limited' | 'daily_exhausted' = 'ready';
  private serverQuotaBlockedUntilMs = 0;
  private serverQuotaExplanation = 'Gemini neural voice is ready.';
  private lastRuntimeProvider: ActiveVoiceProvider | null = null;
  private browserSpeechAvailable = false;
  private browserVoicesListenerAttached = false;

  private chunkStartedAtCtxTime = 0;
  private chunkPausedOffsetSec = 0;
  private currentChunkDoneResolver: ((reason: 'ended' | 'paused' | 'stopped') => void) | null =
    null;

  private rafId: number | null = null;
  private smoothedLevel = 0;
  private clientAudioCache = new Map<string, { buffer: ArrayBuffer; mimeType: string }>();

  // Mic state
  private micStatus: MicStatus = 'idle';
  private micStream: MediaStream | null = null;
  private micRecorder: MediaRecorder | null = null;
  private micChunks: Blob[] = [];
  private micMimeType = 'audio/webm';
  private micSourceNode: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micRafId: number | null = null;
  private micAutoStopTimer: number | null = null;
  private micSttController: AbortController | null = null;
  private micErrorMessage: string | null = null;
  private micLastDetectedLanguage: PodDetectedLanguage | undefined = undefined;
  private sttInFlight = false;
  private vadTriggered = false;

  private onPlaybackChange: (snapshot: VoicePlaybackSnapshot) => void;
  private onMicChange: (snapshot: MicCaptureSnapshot) => void;
  private onSpeechLevelChange?: (level: number | undefined) => void;
  private onMicLevelChange?: (level: number) => void;
  private onMicAutoStop?: () => void;
  private onSpeechFinished?: (messageId: string | null) => void;

  constructor(callbacks: {
    onPlaybackChange: (snapshot: VoicePlaybackSnapshot) => void;
    onMicChange: (snapshot: MicCaptureSnapshot) => void;
    onSpeechLevelChange?: (level: number | undefined) => void;
    onMicLevelChange?: (level: number) => void;
    onMicAutoStop?: () => void;
    onSpeechFinished?: (messageId: string | null) => void;
  }) {
    this.onPlaybackChange = callbacks.onPlaybackChange;
    this.onMicChange = callbacks.onMicChange;
    this.onSpeechLevelChange = callbacks.onSpeechLevelChange;
    this.onMicLevelChange = callbacks.onMicLevelChange;
    this.onMicAutoStop = callbacks.onMicAutoStop;
    this.onSpeechFinished = callbacks.onSpeechFinished;
    this.refreshBrowserSpeechCapability();
  }

  private refreshBrowserSpeechCapability(): void {
    if (!hasBrowserSpeechSupport()) {
      this.browserSpeechAvailable = false;
      return;
    }
    try {
      const voices = window.speechSynthesis.getVoices();
      this.browserSpeechAvailable = Array.isArray(voices) && voices.length > 0;
      if (!this.browserVoicesListenerAttached && 'addEventListener' in window.speechSynthesis) {
        this.browserVoicesListenerAttached = true;
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          const updated = window.speechSynthesis.getVoices();
          const next = Array.isArray(updated) && updated.length > 0;
          if (next !== this.browserSpeechAvailable) {
            this.browserSpeechAvailable = next;
            this.emitPlayback();
          }
        });
      }
    } catch {
      this.browserSpeechAvailable = false;
    }
  }

  private getEffectiveQuotaState(): {
    state: 'ready' | 'rate_limited' | 'daily_exhausted';
    retryAfterSeconds: number;
  } {
    if (this.serverQuotaState === 'ready') {
      return { state: 'ready', retryAfterSeconds: 0 };
    }
    const remainingMs = this.serverQuotaBlockedUntilMs - Date.now();
    if (remainingMs <= 0) {
      return { state: 'ready', retryAfterSeconds: 0 };
    }
    return {
      state: this.serverQuotaState,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  private resolveTargetProvider(): ActiveVoiceProvider {
    if (this.providerPreference === 'none') return 'none';

    const quota = this.getEffectiveQuotaState();
    const geminiReady = this.geminiConfigured && quota.state === 'ready';

    if (this.providerPreference === 'gemini') {
      return geminiReady ? 'gemini' : 'none';
    }
    if (this.providerPreference === 'openai' || this.providerPreference === 'elevenlabs') {
      const ok = this.serverFallbackProviders.some(
        (p) => p.id === this.providerPreference && p.configured
      );
      return ok ? this.providerPreference : 'none';
    }
    if (this.providerPreference === 'browser') {
      return this.browserSpeechAvailable ? 'browser' : 'none';
    }

    // 'auto' cascade: Gemini -> configured server fallback -> verified browser voice -> none
    if (geminiReady) return 'gemini';
    const serverFallback = this.serverFallbackProviders.find((p) => p.configured);
    if (serverFallback) return serverFallback.id;
    if (this.browserSpeechAvailable) return 'browser';
    return 'none';
  }

  private computeStatusSummary(): {
    activeProvider: ActiveVoiceProvider;
    statusMode: VoiceStatusIndicatorState;
    statusExplanation: string;
    retryAfterSeconds: number;
  } {
    const quota = this.getEffectiveQuotaState();
    const targetProvider = this.resolveTargetProvider();
    const activeProvider =
      this.status === 'playing' && this.lastRuntimeProvider
        ? this.lastRuntimeProvider
        : targetProvider;

    if (this.providerPreference === 'none' || !this.autoSpeakEnabled && this.status === 'idle' && activeProvider === 'none') {
      if (this.providerPreference === 'none') {
        return {
          activeProvider: 'none',
          statusMode: 'text_only',
          statusExplanation: 'Text-only mode selected. AI chat replies work without audio.',
          retryAfterSeconds: 0,
        };
      }
    }

    if (this.status === 'buffering') {
      return {
        activeProvider,
        statusMode: 'generating',
        statusExplanation:
          activeProvider === 'gemini'
            ? 'Generating Gemini voice…'
            : activeProvider === 'browser'
              ? 'Preparing device fallback voice…'
              : `Generating speech (${activeProvider})…`,
        retryAfterSeconds: 0,
      };
    }

    if (activeProvider !== 'gemini' && activeProvider !== 'none') {
      const providerName =
        activeProvider === 'browser'
          ? 'Device Browser Voice'
          : activeProvider === 'openai'
            ? 'OpenAI Speech'
            : 'ElevenLabs Speech';
      const reason =
        quota.state === 'daily_exhausted'
          ? 'Gemini daily quota reached; using '
          : quota.state === 'rate_limited'
            ? 'Gemini temporarily rate limited; using '
            : 'Using ';
      return {
        activeProvider,
        statusMode: 'fallback_active',
        statusExplanation: `${reason}${providerName}.`,
        retryAfterSeconds: quota.retryAfterSeconds,
      };
    }

    if (quota.state === 'daily_exhausted') {
      return {
        activeProvider: 'none',
        statusMode: 'daily_exhausted',
        statusExplanation:
          'Daily Gemini voice quota (10/day Free Tier) reached. Chat continues in Text-Only Mode; add a billing-enabled GEMINI_API_KEY for higher voice quota.',
        retryAfterSeconds: quota.retryAfterSeconds,
      };
    }

    if (quota.state === 'rate_limited') {
      return {
        activeProvider: 'none',
        statusMode: 'rate_limited',
        statusExplanation: `Gemini voice hit a temporary rate limit. Retry available in ${quota.retryAfterSeconds}s.`,
        retryAfterSeconds: quota.retryAfterSeconds,
      };
    }

    if (!this.autoSpeakEnabled && this.status === 'idle') {
      return {
        activeProvider,
        statusMode: 'text_only',
        statusExplanation: 'Automatic speaking is muted. Click any message speaker icon to listen on demand.',
        retryAfterSeconds: 0,
      };
    }

    if (activeProvider === 'none') {
      return {
        activeProvider: 'none',
        statusMode: 'text_only',
        statusExplanation: 'No active voice provider configured. Continuing in Text-Only Mode.',
        retryAfterSeconds: 0,
      };
    }

    return {
      activeProvider: 'gemini',
      statusMode: 'ready',
      statusExplanation: this.serverQuotaExplanation || 'Voice ready (Gemini Neural TTS).',
      retryAfterSeconds: 0,
    };
  }

  public syncServerVoiceStatus(serverStatus: PodVoiceServerStatus | null | undefined): void {
    if (!serverStatus) return;
    this.geminiConfigured = serverStatus.geminiConfigured;
    this.serverFallbackProviders = serverStatus.fallbackProviders ?? [];
    this.serverQuotaState = serverStatus.quota.state;
    this.serverQuotaExplanation = serverStatus.quota.explanation;
    this.serverQuotaBlockedUntilMs =
      serverStatus.quota.state !== 'ready' && serverStatus.quota.retryAfterSeconds > 0
        ? Date.now() + serverStatus.quota.retryAfterSeconds * 1000
        : 0;
    this.refreshBrowserSpeechCapability();
    this.emitPlayback();
  }

  public setProviderPreference(pref: VoiceProviderChoice): void {
    if (this.providerPreference === pref) return;
    this.providerPreference = pref;
    if (pref === 'none') {
      this.stopPlayback();
      return;
    }
    this.emitPlayback();
  }

  public setAutoSpeakEnabled(enabled: boolean): void {
    this.autoSpeakEnabled = enabled;
    this.emitPlayback();
  }

  public isGeminiBlocked(): boolean {
    const q = this.getEffectiveQuotaState();
    return q.state !== 'ready';
  }

  public canSpeakWithCurrentProvider(): boolean {
    return this.resolveTargetProvider() !== 'none';
  }

  private emitPlayback() {
    const summary = this.computeStatusSummary();
    this.onPlaybackChange({
      status: this.status,
      activeMessageId: this.activeMessageId,
      lipSyncSupported: this.lipSyncSupported,
      errorMessage: this.errorMessage,
      activeProvider: summary.activeProvider,
      statusMode: summary.statusMode,
      statusExplanation: summary.statusExplanation,
      retryAfterSeconds: summary.retryAfterSeconds,
      browserSpeechAvailable: this.browserSpeechAvailable,
    });
    if (this.status !== 'playing') {
      this.onSpeechLevelChange?.(undefined);
    }
  }

  private emitMic(level = 0) {
    this.onMicChange({
      status: this.micStatus,
      errorMessage: this.micErrorMessage,
      lastDetectedLanguage: this.micLastDetectedLanguage,
    });
    this.onMicLevelChange?.(level);
  }

  private ensureAudioContext(): AudioContext {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      this.lipSyncSupported = false;
      throw new Error('Web Audio API is unavailable in this browser.');
    }

    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new AudioCtx();
      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = this.volume;

      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.6;

      this.gainNode.connect(this.analyserNode);
      this.analyserNode.connect(this.audioCtx.destination);
    }

    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }

    return this.audioCtx;
  }

  public isActiveOrPending(): boolean {
    return (
      this.status === 'playing' ||
      this.status === 'buffering' ||
      this.queue.length > 0 ||
      !this.streamClosed
    );
  }

  public unlockAudioFromGesture(): void {
    try {
      const ctx = this.ensureAudioContext();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignored cleanly
    }
  }

  public setVoice(voice: VoiceId): void {
    this.voice = voice;
  }

  public setRate(nextRate: number): void {
    const clamped = Math.min(1.4, Math.max(0.8, nextRate));
    this.rate = clamped;
    if (this.currentSource && this.audioCtx) {
      try {
        this.currentSource.playbackRate.setValueAtTime(clamped, this.audioCtx.currentTime);
      } catch {
        this.currentSource.playbackRate.value = clamped;
      }
    }
    for (const src of this.activeStreamingSources) {
      if (this.audioCtx) {
        try {
          src.playbackRate.setValueAtTime(clamped, this.audioCtx.currentTime);
        } catch {
          src.playbackRate.value = clamped;
        }
      }
    }
    if (this.htmlAudio) {
      this.htmlAudio.playbackRate = clamped;
    }
  }

  public setVolume(nextVolume: number): void {
    const clamped = Math.min(1, Math.max(0, nextVolume));
    this.volume = clamped;
    if (this.gainNode && this.audioCtx) {
      try {
        this.gainNode.gain.setValueAtTime(clamped, this.audioCtx.currentTime);
      } catch {
        this.gainNode.gain.value = clamped;
      }
    }
    if (this.htmlAudio) {
      this.htmlAudio.volume = clamped;
    }
  }

  private startAmplitudeLoop(): void {
    this.stopAmplitudeLoop();
    if (!this.analyserNode || !this.lipSyncSupported) return;

    const analyser = this.analyserNode;
    const data = new Uint8Array(analyser.fftSize);

    const tick = () => {
      if (this.status !== 'playing') {
        this.smoothedLevel = 0;
        this.onSpeechLevelChange?.(undefined);
        return;
      }

      analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i += 1) {
        const centered = (data[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / data.length);
      const normalized = Math.min(1, Math.max(0, rms * 3.4));
      this.smoothedLevel = this.smoothedLevel * 0.45 + normalized * 0.55;
      this.onSpeechLevelChange?.(this.smoothedLevel);
      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopAmplitudeLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.smoothedLevel = 0;
    this.onSpeechLevelChange?.(undefined);
  }

  private stopCurrentSourceNode(): void {
    if (this.currentSource) {
      const src = this.currentSource;
      this.currentSource = null;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Ignore
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    if (this.activeStreamingSources.size > 0) {
      for (const src of this.activeStreamingSources) {
        src.onended = null;
        try {
          src.stop();
        } catch {
          // Ignore
        }
        try {
          src.disconnect();
        } catch {
          // Ignore
        }
      }
      this.activeStreamingSources.clear();
    }
  }

  private stopHtmlAudio(): void {
    if (this.htmlAudio) {
      const el = this.htmlAudio;
      this.htmlAudio = null;
      el.onended = null;
      el.onerror = null;
      try {
        el.pause();
      } catch {
        // Ignore
      }
      el.src = '';
    }
    if (this.htmlAudioUrl) {
      URL.revokeObjectURL(this.htmlAudioUrl);
      this.htmlAudioUrl = null;
    }
  }

  private stopBrowserSpeech(): void {
    if (this.browserStartGuardTimer !== null) {
      window.clearTimeout(this.browserStartGuardTimer);
      this.browserStartGuardTimer = null;
    }
    if (this.currentUtterance) {
      this.currentUtterance.onstart = null;
      this.currentUtterance.onend = null;
      this.currentUtterance.onerror = null;
      this.currentUtterance = null;
    }
    if (hasBrowserSpeechSupport()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  private clearPrefetch(): void {
    if (this.prefetchEntry) {
      try {
        this.prefetchEntry.controller.abort();
      } catch {
        // Ignore
      }
      this.prefetchEntry = null;
    }
  }

  public stopPlayback(): void {
    const wasActive = this.status === 'buffering' || this.status === 'playing' || this.status === 'paused';
    this.sessionId += 1;
    this.streamClosed = true;
    this.lastRuntimeProvider = null;

    if (wasActive) {
      podPerf.recordTtsOutcome({ outcome: 'aborted' });
    }

    this.clearPrefetch();
    for (const controller of this.activeFetchControllers) {
      try {
        controller.abort();
      } catch {
        // Ignore
      }
    }
    this.activeFetchControllers.clear();
    this.queue = [];

    this.stopAmplitudeLoop();
    this.stopCurrentSourceNode();
    this.stopHtmlAudio();
    this.stopBrowserSpeech();
    this.currentBuffer = null;
    this.chunkPausedOffsetSec = 0;

    if (this.currentChunkDoneResolver) {
      const resolver = this.currentChunkDoneResolver;
      this.currentChunkDoneResolver = null;
      resolver('stopped');
    }

    this.isPlayingLoopActive = false;
    this.status = 'idle';
    this.activeMessageId = null;
    this.errorMessage = null;
    this.emitPlayback();
  }

  public pause(): void {
    if (this.status === 'buffering') {
      this.status = 'paused';
      this.emitPlayback();
      return;
    }

    if (this.status !== 'playing') return;

    if (this.currentUtterance && hasBrowserSpeechSupport()) {
      try {
        window.speechSynthesis.pause();
      } catch {
        // Ignore
      }
      this.status = 'paused';
      this.emitPlayback();
      return;
    }

    if (this.htmlAudio && !this.htmlAudio.paused) {
      this.htmlAudio.pause();
      this.status = 'paused';
      this.emitPlayback();
      return;
    }

    if (this.activeStreamingSources.size > 0 && !this.currentBuffer) {
      this.stopAmplitudeLoop();
      this.stopCurrentSourceNode();
      this.status = 'paused';
      this.emitPlayback();
      if (this.currentChunkDoneResolver) {
        const resolver = this.currentChunkDoneResolver;
        this.currentChunkDoneResolver = null;
        resolver('paused');
      }
      return;
    }

    if (!this.audioCtx || !this.currentSource) return;

    const elapsedSec = (this.audioCtx.currentTime - this.chunkStartedAtCtxTime) * this.rate;
    this.chunkPausedOffsetSec = Math.max(0, this.chunkPausedOffsetSec + elapsedSec);

    this.stopAmplitudeLoop();
    this.stopCurrentSourceNode();
    this.status = 'paused';
    this.emitPlayback();

    if (this.currentChunkDoneResolver) {
      const resolver = this.currentChunkDoneResolver;
      this.currentChunkDoneResolver = null;
      resolver('paused');
    }
  }

  public resume(): void {
    if (this.status !== 'paused') return;

    if (this.currentUtterance && hasBrowserSpeechSupport()) {
      this.status = 'playing';
      this.emitPlayback();
      try {
        window.speechSynthesis.resume();
      } catch (err) {
        this.handlePlaybackError(err);
      }
      return;
    }

    if (this.htmlAudio) {
      this.status = 'playing';
      this.emitPlayback();
      void this.htmlAudio.play().catch((err) => this.handlePlaybackError(err));
      return;
    }

    if (!this.currentBuffer) {
      this.status = 'buffering';
      this.emitPlayback();
      if (!this.isPlayingLoopActive) {
        void this.runQueueLoop(this.sessionId);
      }
      return;
    }

    const mySession = this.sessionId;
    this.status = 'playing';
    this.emitPlayback();

    void (async () => {
      try {
        const reason = await this.playAudioBuffer(
          this.currentBuffer!,
          this.chunkPausedOffsetSec,
          mySession
        );
        if (mySession !== this.sessionId || reason === 'stopped' || reason === 'paused') {
          return;
        }
        this.currentBuffer = null;
        this.chunkPausedOffsetSec = 0;
        await this.runQueueLoop(mySession);
      } catch (err) {
        if (mySession !== this.sessionId) return;
        this.handlePlaybackError(err);
      }
    })();
  }

  public beginStreamingSession(messageId: string): number {
    this.stopPlayback();
    if (!this.canSpeakWithCurrentProvider()) {
      // Do not enter buffering or fake audio when no provider can speak
      return -1;
    }
    this.unlockAudioFromGesture();
    this.activeMessageId = messageId;
    this.streamClosed = false;
    this.errorMessage = null;
    this.playbackSessionStartedAt = nowMs();
    this.recordedFirstAudioForSession = false;
    this.status = 'buffering';
    this.emitPlayback();
    return this.sessionId;
  }

  public enqueueStreamChunk(
    sessionToken: number,
    rawChunkText: string,
    language: PodLanguagePreference
  ): void {
    if (sessionToken < 0 || sessionToken !== this.sessionId) return;
    if (!this.canSpeakWithCurrentProvider()) return;
    const cleaned = sanitizeChunkForDisplayOrSpeech(rawChunkText);
    if (!cleaned) return;
    this.internalEnqueue(cleaned, language, sessionToken);
  }

  public markStreamComplete(sessionToken: number): void {
    if (sessionToken < 0 || sessionToken !== this.sessionId) return;
    this.streamClosed = true;
    if (
      this.queue.length === 0 &&
      !this.currentSource &&
      !this.currentUtterance &&
      this.activeStreamingSources.size === 0 &&
      this.status === 'buffering'
    ) {
      const finishedMsgId = this.activeMessageId;
      this.status = 'idle';
      this.activeMessageId = null;
      this.lastRuntimeProvider = null;
      this.emitPlayback();
      this.onSpeechFinished?.(finishedMsgId);
    }
  }

  public async playFullMessage(
    messageId: string,
    fullText: string,
    language: PodLanguagePreference
  ): Promise<void> {
    // Debounce rapid duplicate clicks on the exact same message
    const attemptKey = `${messageId}|${this.voice}|${language}|${this.providerPreference}`;
    const now = nowMs();
    if (this.lastPlayAttempt && this.lastPlayAttempt.key === attemptKey && now - this.lastPlayAttempt.atMs < REPLAY_DEBOUNCE_MS) {
      return;
    }
    this.lastPlayAttempt = { key: attemptKey, atMs: now };

    // If same message is already playing/buffering, pause instead of re-synthesizing from scratch
    if (this.activeMessageId === messageId && (this.status === 'playing' || this.status === 'buffering')) {
      this.pause();
      return;
    }

    const targetProvider = this.resolveTargetProvider();
    if (targetProvider === 'none') {
      const summary = this.computeStatusSummary();
      this.errorMessage = summary.statusExplanation;
      this.emitPlayback();
      return;
    }

    const chunks = splitFullMessageIntoSpeechChunks(fullText);
    if (chunks.length === 0) {
      this.errorMessage = 'No speakable text found in this message.';
      this.emitPlayback();
      return;
    }

    const token = this.beginStreamingSession(messageId);
    if (token < 0) return;
    for (const chunk of chunks) {
      this.enqueueStreamChunk(token, chunk, language);
    }
    this.markStreamComplete(token);
  }

  private internalEnqueue(
    cleanedText: string,
    language: PodLanguagePreference,
    token: number
  ): void {
    if (token !== this.sessionId) return;
    const voice = this.voice;
    const chunkLang = inferChunkSpeechLanguage(cleanedText, language);

    const lastQueued = this.queue[this.queue.length - 1];
    if (
      lastQueued &&
      lastQueued.voice === voice &&
      lastQueued.language === chunkLang &&
      lastQueued.text.length + 1 + cleanedText.length <= COALESCE_MAX_CHARS
    ) {
      lastQueued.text = `${lastQueued.text} ${cleanedText}`;
    } else {
      this.queue.push({
        text: cleanedText,
        language: chunkLang,
        voice,
      });
    }

    if (!this.isPlayingLoopActive && this.status !== 'paused') {
      void this.runQueueLoop(token);
    }
  }

  private cacheAudio(key: string, buffer: ArrayBuffer, mimeType: string): void {
    this.clientAudioCache.set(key, { buffer, mimeType });
    if (this.clientAudioCache.size > CLIENT_WAV_CACHE_MAX) {
      const oldestKey = this.clientAudioCache.keys().next().value;
      if (oldestKey) this.clientAudioCache.delete(oldestKey);
    }
  }

  private triggerLookaheadPrefetch(_token: number): void {
    // Intentionally disabled for Gemini to prevent speculative calls from consuming daily TTS quota.
    // Progressive chunked PCM streaming already yields low-latency playback on the active item.
  }

  private recordFirstAudioIfNeeded(): void {
    if (!this.recordedFirstAudioForSession) {
      this.recordedFirstAudioForSession = true;
      podPerf.recordTtsFirstAudio(nowMs() - this.playbackSessionStartedAt);
    }
  }

  private async playViaBrowserSpeech(
    item: QueuedChunk,
    token: number
  ): Promise<'ended' | 'paused' | 'stopped'> {
    if (!this.browserSpeechAvailable || !hasBrowserSpeechSupport()) {
      throw new Error('Browser fallback voice is unavailable in this environment.');
    }

    return await new Promise<'ended' | 'paused' | 'stopped'>((resolve, reject) => {
      if (token !== this.sessionId) {
        resolve('stopped');
        return;
      }

      this.stopBrowserSpeech();
      this.lipSyncSupported = false;

      const utterance = new SpeechSynthesisUtterance(item.text);
      utterance.lang =
        item.language === 'hi' ? 'hi-IN' : item.language === 'hinglish' ? 'en-IN' : 'en-US';
      utterance.rate = this.rate;
      utterance.volume = this.volume;

      const voices = window.speechSynthesis.getVoices();
      const targetPrefix = item.language === 'hi' ? 'hi' : 'en';
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix)) ?? voices[0];
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }

      this.currentUtterance = utterance;
      this.currentChunkDoneResolver = resolve;

      let settled = false;
      let started = false;

      this.browserStartGuardTimer = window.setTimeout(() => {
        if (!started && !settled) {
          settled = true;
          this.stopBrowserSpeech();
          this.browserSpeechAvailable = false;
          if (this.currentChunkDoneResolver === resolve) {
            this.currentChunkDoneResolver = null;
          }
          reject(new Error('Device voice playback did not start; switched to Text-Only Mode.'));
        }
      }, 2_600);

      utterance.onstart = () => {
        if (settled) return;
        if (this.browserStartGuardTimer !== null) {
          window.clearTimeout(this.browserStartGuardTimer);
          this.browserStartGuardTimer = null;
        }
        if (token !== this.sessionId) {
          settled = true;
          this.stopBrowserSpeech();
          resolve('stopped');
          return;
        }
        started = true;
        this.lastRuntimeProvider = 'browser';
        this.status = 'playing';
        this.errorMessage = null;
        this.recordFirstAudioIfNeeded();
        this.emitPlayback();
      };

      utterance.onend = () => {
        if (settled) return;
        settled = true;
        if (this.browserStartGuardTimer !== null) {
          window.clearTimeout(this.browserStartGuardTimer);
          this.browserStartGuardTimer = null;
        }
        if (this.currentUtterance === utterance) {
          this.currentUtterance = null;
        }
        if (this.currentChunkDoneResolver === resolve) {
          this.currentChunkDoneResolver = null;
          resolve('ended');
        }
      };

      utterance.onerror = () => {
        if (settled) return;
        settled = true;
        if (this.browserStartGuardTimer !== null) {
          window.clearTimeout(this.browserStartGuardTimer);
          this.browserStartGuardTimer = null;
        }
        if (this.currentUtterance === utterance) {
          this.currentUtterance = null;
        }
        if (this.currentChunkDoneResolver === resolve) {
          this.currentChunkDoneResolver = null;
        }
        reject(new Error('Browser speech fallback failed on this device.'));
      };

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        if (!settled) {
          settled = true;
          this.stopBrowserSpeech();
          reject(new Error('Browser speech fallback is unavailable.'));
        }
      }
    });
  }

  private async fetchAndPlayChunk(
    item: QueuedChunk,
    token: number
  ): Promise<'ended' | 'paused' | 'stopped'> {
    const targetProvider = this.resolveTargetProvider();
    if (targetProvider === 'none') {
      const summary = this.computeStatusSummary();
      throw new Error(summary.statusExplanation);
    }

    if (targetProvider === 'browser') {
      return await this.playViaBrowserSpeech(item, token);
    }

    const cacheKey = `${item.voice}|${item.language}|${item.text}`;

    // 1. Check local audio cache first (never costs quota)
    const cached = this.clientAudioCache.get(cacheKey);
    if (cached) {
      this.clientAudioCache.delete(cacheKey);
      this.clientAudioCache.set(cacheKey, cached);
      if (token !== this.sessionId || (this.status as PlaybackStatus) === 'paused') {
        return token === this.sessionId ? 'paused' : 'stopped';
      }
      this.lastRuntimeProvider = 'gemini';
      return await this.playAudioBufferOrHtml(cached.buffer, cached.mimeType, token);
    }

    // 2. Request speech from backend server provider ('auto' -> server handles Gemini + OpenAI/ElevenLabs fallback)
    const serverProviderArg =
      this.providerPreference === 'auto' ||
      this.providerPreference === 'gemini' ||
      this.providerPreference === 'openai' ||
      this.providerPreference === 'elevenlabs'
        ? this.providerPreference
        : 'auto';

    const controller = new AbortController();
    this.activeFetchControllers.add(controller);
    let response: Response;
    try {
      response = await fetch('/api/pod/tts-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: item.text,
          voice: item.voice,
          language: item.language,
          provider: serverProviderArg,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let msg = 'Could not generate spoken audio right now.';
        let code = '';
        let serverStatus: PodVoiceServerStatus | undefined;
        let retryAfterSec = Number(response.headers.get('retry-after') ?? 0) || 0;
        try {
          const errPayload = (await response.json()) as {
            error?: string;
            code?: string;
            retryAfterSeconds?: number;
            voiceStatus?: PodVoiceServerStatus;
          };
          if (errPayload?.error) msg = errPayload.error;
          if (errPayload?.code) code = errPayload.code;
          if (errPayload?.retryAfterSeconds) retryAfterSec = errPayload.retryAfterSeconds;
          if (errPayload?.voiceStatus) serverStatus = errPayload.voiceStatus;
        } catch {
          // Keep fallback
        }

        if (serverStatus) {
          this.syncServerVoiceStatus(serverStatus);
        } else if (response.status === 429) {
          this.serverQuotaState =
            code === 'DAILY_QUOTA_EXHAUSTED' ? 'daily_exhausted' : 'rate_limited';
          this.serverQuotaBlockedUntilMs =
            Date.now() + Math.max(5, retryAfterSec || 15) * 1000;
          this.emitPlayback();
        }

        // If 'auto' mode and verified browser fallback is available, speak gracefully via fallback
        if (
          this.providerPreference === 'auto' &&
          this.browserSpeechAvailable &&
          token === this.sessionId
        ) {
          return await this.playViaBrowserSpeech(item, token);
        }

        throw new Error(msg);
      }

      if (token !== this.sessionId || (this.status as PlaybackStatus) === 'paused') {
        controller.abort();
        return token === this.sessionId ? 'paused' : 'stopped';
      }

      const usedProvider = (response.headers.get('x-voice-provider') ?? 'gemini') as ActiveVoiceProvider;
      this.lastRuntimeProvider = usedProvider;
      if (usedProvider === 'gemini' && this.serverQuotaState !== 'ready') {
        this.serverQuotaState = 'ready';
        this.serverQuotaBlockedUntilMs = 0;
      }

      const format = response.headers.get('x-audio-format') ?? '';
      const contentType = response.headers.get('content-type') ?? 'audio/wav';
      if (format === 'wav' || format === 'mpeg' || !format.includes('pcm') || !response.body) {
        const buf = await response.arrayBuffer();
        if (buf.byteLength < 44) throw new Error('Generated speech audio was empty.');
        this.cacheAudio(cacheKey, buf, contentType);
        return await this.playAudioBufferOrHtml(buf, contentType, token);
      }

      return await this.playProgressivePcmStream(response.body, cacheKey, token, controller);
    } finally {
      this.activeFetchControllers.delete(controller);
    }
  }

  private async playAudioBufferOrHtml(
    audioBytes: ArrayBuffer,
    mimeType: string,
    token: number
  ): Promise<'ended' | 'paused' | 'stopped'> {
    if (token !== this.sessionId || (this.status as PlaybackStatus) === 'paused') {
      return token === this.sessionId ? 'paused' : 'stopped';
    }

    let usedWebAudio = false;
    try {
      const ctx = this.ensureAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state === 'running') {
        const decoded = await ctx.decodeAudioData(audioBytes.slice(0));
        if (token !== this.sessionId || (this.status as PlaybackStatus) === 'paused') {
          return token === this.sessionId ? 'paused' : 'stopped';
        }
        this.lipSyncSupported = true;
        this.currentBuffer = decoded;
        this.chunkPausedOffsetSec = 0;
        usedWebAudio = true;

        const reason = await this.playAudioBuffer(decoded, 0, token);
        if (reason === 'ended') {
          this.currentBuffer = null;
          this.chunkPausedOffsetSec = 0;
        }
        return reason;
      }
    } catch {
      usedWebAudio = false;
    }

    if (!usedWebAudio) {
      if (token !== this.sessionId || (this.status as PlaybackStatus) === 'paused') {
        return token === this.sessionId ? 'paused' : 'stopped';
      }
      return await this.playViaHtmlAudio(audioBytes, mimeType, token);
    }
    return 'ended';
  }

  private async playProgressivePcmStream(
    body: ReadableStream<Uint8Array>,
    cacheKey: string,
    token: number,
    controller: AbortController
  ): Promise<'ended' | 'paused' | 'stopped'> {
    let ctx: AudioContext | null = null;
    try {
      ctx = this.ensureAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
    } catch {
      ctx = null;
    }

    if (!ctx || ctx.state !== 'running' || !this.gainNode) {
      const reader = body.getReader();
      const parts: Uint8Array[] = [];
      let totalBytes = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            parts.push(value);
            totalBytes += value.byteLength;
          }
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // Ignore
        }
      }
      if (token !== this.sessionId || totalBytes < 44) return 'stopped';
      const wavBuf = buildWavFromPcmParts(parts, totalBytes);
      this.cacheAudio(cacheKey, wavBuf, 'audio/wav');
      return await this.playViaHtmlAudio(wavBuf, 'audio/wav', token);
    }

    const reader = body.getReader();
    const collectedParts: Uint8Array[] = [];
    let totalPcmBytes = 0;
    let oddTailByte: number | null = null;
    let nextStartTime = ctx.currentTime + 0.025;
    let startedPlayback = false;
    let streamAbortedOrPaused: 'paused' | 'stopped' | null = null;

    const allEndedPromise = new Promise<'ended' | 'paused' | 'stopped'>((resolve) => {
      this.currentChunkDoneResolver = resolve;
    });

    const checkFinished = (readerCompleted: boolean) => {
      if (streamAbortedOrPaused) return;
      if (readerCompleted && this.activeStreamingSources.size === 0) {
        this.stopAmplitudeLoop();
        if (this.currentChunkDoneResolver) {
          const resolver = this.currentChunkDoneResolver;
          this.currentChunkDoneResolver = null;
          resolver('ended');
        }
      }
    };

    let readerCompleted = false;

    try {
      while (true) {
        if (token !== this.sessionId) {
          streamAbortedOrPaused = 'stopped';
          controller.abort();
          break;
        }
        if ((this.status as PlaybackStatus) === 'paused') {
          streamAbortedOrPaused = 'paused';
          controller.abort();
          break;
        }

        const { value, done } = await reader.read();
        if (done) {
          readerCompleted = true;
          break;
        }
        if (!value || value.byteLength === 0) continue;

        collectedParts.push(value);
        totalPcmBytes += value.byteLength;

        let alignedBytes: Uint8Array;
        if (oddTailByte !== null) {
          alignedBytes = new Uint8Array(value.byteLength + 1);
          alignedBytes[0] = oddTailByte;
          alignedBytes.set(value, 1);
          oddTailByte = null;
        } else {
          alignedBytes = value;
        }

        const usableLen = alignedBytes.byteLength & ~1;
        if (alignedBytes.byteLength % 2 === 1) {
          oddTailByte = alignedBytes[alignedBytes.byteLength - 1];
        }
        if (usableLen < 2) continue;

        const sampleCount = usableLen >> 1;
        const floatSamples = new Float32Array(sampleCount);
        const view = new DataView(
          alignedBytes.buffer,
          alignedBytes.byteOffset,
          usableLen
        );
        for (let i = 0; i < sampleCount; i += 1) {
          floatSamples[i] = view.getInt16(i * 2, true) / 32768;
        }

        const audioBuf = ctx.createBuffer(1, sampleCount, PCM_SAMPLE_RATE);
        audioBuf.copyToChannel(floatSamples, 0);

        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        src.playbackRate.value = this.rate;
        src.connect(this.gainNode);
        this.activeStreamingSources.add(src);

        const scheduleAt = Math.max(ctx.currentTime + 0.015, nextStartTime);
        const scaledDuration = audioBuf.duration / Math.max(0.5, this.rate);
        nextStartTime = scheduleAt + scaledDuration;

        src.onended = () => {
          this.activeStreamingSources.delete(src);
          try {
            src.disconnect();
          } catch {
            // Ignore
          }
          checkFinished(readerCompleted);
        };

        src.start(scheduleAt);

        if (!startedPlayback) {
          startedPlayback = true;
          this.lipSyncSupported = true;
          this.status = 'playing';
          this.errorMessage = null;
          this.recordFirstAudioIfNeeded();
          this.emitPlayback();
          this.startAmplitudeLoop();
        }
      }

      if (!streamAbortedOrPaused && readerCompleted) {
        if (totalPcmBytes >= 256) {
          const wavBuf = buildWavFromPcmParts(collectedParts, totalPcmBytes);
          this.cacheAudio(cacheKey, wavBuf, 'audio/wav');
        }
        this.triggerLookaheadPrefetch(token);
        checkFinished(true);
      } else if (streamAbortedOrPaused) {
        this.stopCurrentSourceNode();
        this.stopAmplitudeLoop();
        if (this.currentChunkDoneResolver) {
          const resolver = this.currentChunkDoneResolver;
          this.currentChunkDoneResolver = null;
          resolver(streamAbortedOrPaused);
        }
      }
    } catch (err) {
      this.stopCurrentSourceNode();
      this.stopAmplitudeLoop();
      if (this.currentChunkDoneResolver) {
        const resolver = this.currentChunkDoneResolver;
        this.currentChunkDoneResolver = null;
        resolver(token === this.sessionId && (this.status as PlaybackStatus) === 'paused' ? 'paused' : 'stopped');
      }
      if (token !== this.sessionId || isAbortLikeError(err)) {
        return token === this.sessionId && (this.status as PlaybackStatus) === 'paused' ? 'paused' : 'stopped';
      }
      throw err;
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore
      }
    }

    return await allEndedPromise;
  }

  private async runQueueLoop(token: number): Promise<void> {
    if (this.isPlayingLoopActive) return;
    this.isPlayingLoopActive = true;

    try {
      while (token === this.sessionId && this.status !== 'paused') {
        const nextItem = this.queue.shift();
        if (!nextItem) {
          if (this.streamClosed) {
            const finishedMsgId = this.activeMessageId;
            podPerf.recordTtsOutcome({
              outcome: 'ok',
              playbackCompleteMs: nowMs() - this.playbackSessionStartedAt,
            });
            this.status = 'idle';
            this.activeMessageId = null;
            this.lastRuntimeProvider = null;
            this.stopAmplitudeLoop();
            this.emitPlayback();
            this.onSpeechFinished?.(finishedMsgId);
            return;
          }
          this.status = 'buffering';
          this.emitPlayback();
          await new Promise((r) => window.setTimeout(r, 55));
          continue;
        }

        if (this.status !== 'playing') {
          this.status = 'buffering';
          this.emitPlayback();
        }

        const reason = await this.fetchAndPlayChunk(nextItem, token);
        if (reason === 'paused' || reason === 'stopped' || token !== this.sessionId) {
          return;
        }
      }
    } catch (err: unknown) {
      if (token !== this.sessionId || isAbortLikeError(err)) return;
      podPerf.recordTtsOutcome({ outcome: 'error' });
      this.handlePlaybackError(err);
    } finally {
      this.isPlayingLoopActive = false;
    }
  }

  private playViaHtmlAudio(
    audioBytes: ArrayBuffer,
    mimeType: string,
    token: number
  ): Promise<'ended' | 'paused' | 'stopped'> {
    return new Promise((resolve, reject) => {
      if (token !== this.sessionId) {
        resolve('stopped');
        return;
      }

      this.stopHtmlAudio();
      this.lipSyncSupported = false;

      const blob = new Blob([audioBytes], { type: mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = this.rate;
      audio.volume = this.volume;

      this.htmlAudio = audio;
      this.htmlAudioUrl = url;
      this.currentChunkDoneResolver = resolve;

      audio.onended = () => {
        if (this.htmlAudio === audio) {
          this.stopHtmlAudio();
        }
        if (this.currentChunkDoneResolver === resolve) {
          this.currentChunkDoneResolver = null;
          resolve('ended');
        }
      };

      audio.onerror = () => {
        if (this.htmlAudio === audio) {
          this.stopHtmlAudio();
        }
        if (this.currentChunkDoneResolver === resolve) {
          this.currentChunkDoneResolver = null;
          reject(new Error('Could not decode or play spoken audio in this browser.'));
        }
      };

      audio
        .play()
        .then(() => {
          if (token !== this.sessionId) {
            this.stopHtmlAudio();
            resolve('stopped');
            return;
          }
          this.status = 'playing';
          this.errorMessage = null;
          this.recordFirstAudioIfNeeded();
          this.emitPlayback();
        })
        .catch(() => {
          this.stopHtmlAudio();
          if (this.currentChunkDoneResolver === resolve) {
            this.currentChunkDoneResolver = null;
          }
          reject(
            new Error('Audio playback was blocked by browser autoplay rules. Click Play to listen.')
          );
        });
    });
  }

  private playAudioBuffer(
    audioBuffer: AudioBuffer,
    offsetSec: number,
    token: number
  ): Promise<'ended' | 'paused' | 'stopped'> {
    return new Promise((resolve) => {
      if (token !== this.sessionId || !this.audioCtx || !this.gainNode) {
        resolve('stopped');
        return;
      }

      this.stopCurrentSourceNode();
      const src = this.audioCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.playbackRate.value = this.rate;
      src.connect(this.gainNode);

      this.currentSource = src;
      this.currentChunkDoneResolver = resolve;
      this.chunkStartedAtCtxTime = this.audioCtx.currentTime;
      this.status = 'playing';
      this.errorMessage = null;
      this.recordFirstAudioIfNeeded();
      this.emitPlayback();
      this.startAmplitudeLoop();

      src.onended = () => {
        if (this.currentSource === src) {
          this.currentSource = null;
        }
        if (this.currentChunkDoneResolver === resolve) {
          this.currentChunkDoneResolver = null;
          this.stopAmplitudeLoop();
          resolve('ended');
        }
      };

      const safeOffset = Math.min(Math.max(0, offsetSec), Math.max(0, audioBuffer.duration - 0.02));
      try {
        src.start(0, safeOffset);
      } catch {
        this.currentSource = null;
        this.currentChunkDoneResolver = null;
        this.stopAmplitudeLoop();
        resolve('stopped');
      }
    });
  }

  private handlePlaybackError(err: unknown): void {
    const message =
      err instanceof Error && err.message.trim()
        ? err.message.trim()
        : 'Voice playback failed. Text chat continues normally.';
    this.stopPlayback();
    this.errorMessage = message;
    this.emitPlayback();
  }

  // =========================================================================
  // MICROPHONE & SPEECH RECOGNITION (EXPLICIT USER CONSENT ONLY)
  // =========================================================================

  public async startListening(): Promise<void> {
    if (this.micStatus !== 'idle') return;

    this.stopPlayback();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      this.micErrorMessage =
        'Microphone recording is not supported in this browser. Type your message instead.';
      this.micStatus = 'idle';
      this.emitMic(0);
      return;
    }

    this.micErrorMessage = null;
    this.micStatus = 'requesting';
    this.vadTriggered = false;
    this.emitMic(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (this.micStatus !== 'requesting') {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.micStream = stream;
      this.micChunks = [];

      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      let chosenMime = '';
      for (const mime of candidates) {
        if (MediaRecorder.isTypeSupported(mime)) {
          chosenMime = mime;
          break;
        }
      }

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      this.micMimeType = recorder.mimeType || chosenMime || 'audio/webm';
      this.micRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.micChunks.push(ev.data);
        }
      };

      recorder.start(160);
      this.micStatus = 'listening';
      this.startMicLevelLoop(stream);
      this.emitMic(0.1);

      this.micAutoStopTimer = window.setTimeout(() => {
        if (this.micStatus === 'listening') {
          this.micErrorMessage = 'Recording reached 45s limit. Click Stop or send to transcribe.';
          this.emitMic(0);
        }
      }, 45_000);
    } catch (err: unknown) {
      this.cleanupMicResources();
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        this.micErrorMessage =
          'Microphone permission was denied. Allow microphone access in browser settings or type below.';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        this.micErrorMessage = 'No microphone was detected on this device.';
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        this.micErrorMessage = 'Your microphone is busy in another application.';
      } else {
        this.micErrorMessage = 'Could not access microphone. Please check permissions.';
      }
      this.micStatus = 'idle';
      this.emitMic(0);
    }
  }

  private startMicLevelLoop(stream: MediaStream): void {
    try {
      const ctx = this.ensureAudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);

      this.micSourceNode = src;
      this.micAnalyser = analyser;
      const data = new Uint8Array(analyser.fftSize);

      const startedAt = nowMs();
      let ambientSum = 0;
      let ambientSamples = 0;
      let speechFrames = 0;
      let hasDetectedSpeech = false;
      let lastSpeechAt = startedAt;

      const tick = () => {
        if (this.micStatus !== 'listening' || !this.micAnalyser) return;
        this.micAnalyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i += 1) {
          const centered = (data[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / data.length);
        this.onMicLevelChange?.(Math.min(1, Math.max(0.05, rms * 4)));

        const elapsed = nowMs() - startedAt;
        if (elapsed <= VAD_WARMUP_MS) {
          ambientSum += rms;
          ambientSamples += 1;
        } else {
          const floor = ambientSamples > 0 ? ambientSum / ambientSamples : 0.01;
          const threshold = Math.max(0.025, floor * 2.4);
          if (rms >= threshold) {
            speechFrames += 1;
            if (speechFrames >= 3) {
              hasDetectedSpeech = true;
              lastSpeechAt = nowMs();
            }
          } else if (
            hasDetectedSpeech &&
            !this.vadTriggered &&
            nowMs() - lastSpeechAt >= VAD_SILENCE_STOP_MS
          ) {
            this.vadTriggered = true;
            this.onMicAutoStop?.();
            return;
          }
        }

        this.micRafId = window.requestAnimationFrame(tick);
      };
      this.micRafId = window.requestAnimationFrame(tick);
    } catch {
      // Optional visual level meter + VAD fails gracefully
    }
  }

  public async stopAndTranscribe(language: PodLanguagePreference): Promise<string | null> {
    if (this.micStatus !== 'listening' || !this.micRecorder || this.sttInFlight) {
      return null;
    }

    this.sttInFlight = true;
    const recorder = this.micRecorder;
    const mimeType = this.micMimeType;

    const blob = await new Promise<Blob>((resolve) => {
      const onStop = () => {
        recorder.removeEventListener('stop', onStop);
        resolve(new Blob(this.micChunks, { type: mimeType }));
      };
      recorder.addEventListener('stop', onStop);
      try {
        recorder.stop();
      } catch {
        resolve(new Blob(this.micChunks, { type: mimeType }));
      }
    });

    this.cleanupMicResources();
    this.micChunks = [];

    if (blob.size < 256) {
      this.sttInFlight = false;
      this.micStatus = 'idle';
      this.micErrorMessage = 'Recording was too short. Hold and speak clearly, then stop.';
      this.emitMic(0);
      return null;
    }

    this.micStatus = 'transcribing';
    this.micErrorMessage = null;
    this.emitMic(0);

    const sttStartedAt = nowMs();
    const controller = new AbortController();
    this.micSttController = controller;

    try {
      const baseMime = mimeType.split(';')[0]?.trim() || 'audio/webm';
      let response: Response | null = null;
      let lastNetErr: unknown = null;

      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          response = await fetch(`/api/pod/stt-raw?language=${encodeURIComponent(language)}`, {
            method: 'POST',
            headers: {
              'Content-Type': baseMime,
              'X-Audio-Mime': baseMime,
              'X-Voice-Language': language,
            },
            body: blob,
            signal: controller.signal,
          });
          if (response.status >= 500 && attempt === 0) {
            continue;
          }
          break;
        } catch (err) {
          if (isAbortLikeError(err)) throw err;
          lastNetErr = err;
          if (attempt === 0) continue;
          throw lastNetErr;
        }
      }

      if (!response) {
        throw lastNetErr ?? new Error('Could not reach speech recognition endpoint.');
      }

      if (!response.ok) {
        let msg = 'Could not transcribe speech right now.';
        try {
          const errPayload = (await response.json()) as { error?: string };
          if (errPayload?.error) msg = errPayload.error;
        } catch {
          // Keep fallback
        }
        throw new Error(msg);
      }

      const data = (await response.json()) as {
        transcript?: string;
        detectedLanguage?: PodDetectedLanguage;
      };
      const transcript = (data.transcript ?? '').trim();
      if (!transcript) {
        throw new Error('No clear speech was recognized. Please try speaking again.');
      }

      podPerf.recordStt({ outcome: 'ok', durationMs: nowMs() - sttStartedAt });
      this.micStatus = 'idle';
      this.micErrorMessage = null;
      this.micLastDetectedLanguage = data.detectedLanguage;
      this.emitMic(0);
      return transcript;
    } catch (err: unknown) {
      const elapsed = nowMs() - sttStartedAt;
      if (isAbortLikeError(err)) {
        podPerf.recordStt({ outcome: 'aborted', durationMs: elapsed });
        this.micStatus = 'idle';
        this.emitMic(0);
        return null;
      }
      podPerf.recordStt({ outcome: 'error', durationMs: elapsed });
      this.micStatus = 'idle';
      this.micErrorMessage =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Speech recognition failed. Please try typing your question.';
      this.emitMic(0);
      return null;
    } finally {
      this.sttInFlight = false;
      if (this.micSttController === controller) {
        this.micSttController = null;
      }
    }
  }

  public cancelListening(): void {
    this.micSttController?.abort();
    this.micSttController = null;
    this.sttInFlight = false;
    this.cleanupMicResources();
    this.micChunks = [];
    this.micStatus = 'idle';
    this.micErrorMessage = null;
    this.emitMic(0);
  }

  public clearErrors(): void {
    this.errorMessage = null;
    this.micErrorMessage = null;
    this.emitPlayback();
    this.emitMic(0);
  }

  private cleanupMicResources(): void {
    if (this.micAutoStopTimer !== null) {
      window.clearTimeout(this.micAutoStopTimer);
      this.micAutoStopTimer = null;
    }
    if (this.micRafId !== null) {
      window.cancelAnimationFrame(this.micRafId);
      this.micRafId = null;
    }
    if (this.micRecorder && this.micRecorder.state !== 'inactive') {
      try {
        this.micRecorder.stop();
      } catch {
        // Ignore
      }
    }
    this.micRecorder = null;

    if (this.micStream) {
      this.micStream.getTracks().forEach((track) => track.stop());
      this.micStream = null;
    }

    if (this.micSourceNode) {
      try {
        this.micSourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.micSourceNode = null;
    }
    this.micAnalyser = null;
  }

  public dispose(): void {
    this.stopPlayback();
    this.cancelListening();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      void this.audioCtx.close().catch(() => {});
    }
    this.audioCtx = null;
    this.gainNode = null;
    this.analyserNode = null;
    this.clientAudioCache.clear();
  }
}
