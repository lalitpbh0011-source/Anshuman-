import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { NavRoute } from '../../types/study';
import {
  createWelcomeMessage,
  POD_IDLE_SLEEP_MS,
  type PodChatMessage,
  type PodFocusBridge,
  type PodMode,
  type PodState,
} from './PodAnimation';
import {
  fetchPodHealth,
  PodChatError,
  retryPodVoiceQuota,
  streamPodChat,
  type PodApiMessage,
  type PodDetectedLanguage,
  type PodLanguagePreference,
  type PodResearchMode,
  type PodVoiceHealthInfo,
} from './podAiClient';
import { buildReadOnlyStudyContext, prewarmStudyContext } from './podContextBuilder';
import {
  DEFAULT_VOICE_ID,
  DEFAULT_VOICES,
  PodVoiceEngine,
  type MicCaptureSnapshot,
  type VoiceId,
  type VoiceOption,
  type VoicePlaybackSnapshot,
  type VoiceProviderChoice,
} from './podVoiceEngine';
import { extractReadySpeechChunks } from './podVoiceText';

export type PodPanelTab = 'chat' | 'shortcuts' | 'intelligence';

interface PodHealthState {
  checked: boolean;
  aiConfigured: boolean;
  model: string;
  liveSearchEnabled: boolean;
  voice?: PodVoiceHealthInfo;
}

export interface PodVoicePrefs {
  autoSpeak: boolean;
  voiceId: VoiceId;
  speechRate: number;
  speechVolume: number;
  voiceProvider: VoiceProviderChoice;
}

const VOICE_PREFS_STORAGE_KEY = 'study_os_2027_pod_voice_prefs';
const LANGUAGE_PREF_STORAGE_KEY = 'study_os_2027_pod_language_pref';

function loadLanguagePref(): PodLanguagePreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(LANGUAGE_PREF_STORAGE_KEY);
    if (raw === 'auto' || raw === 'en' || raw === 'hi' || raw === 'hinglish') {
      return raw;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

function saveLanguagePref(lang: PodLanguagePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_PREF_STORAGE_KEY, lang);
  } catch {
    // Storage quota or private mode ignored safely
  }
}

const VALID_PROVIDER_CHOICES = new Set<VoiceProviderChoice>([
  'auto',
  'gemini',
  'openai',
  'elevenlabs',
  'browser',
  'none',
]);

function loadVoicePrefs(): PodVoicePrefs {
  const defaults: PodVoicePrefs = {
    autoSpeak: true,
    voiceId: DEFAULT_VOICE_ID,
    speechRate: 1.0,
    speechVolume: 0.92,
    voiceProvider: 'auto',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PodVoicePrefs>;
    const validVoiceIds = new Set(DEFAULT_VOICES.map((v) => v.id));
    return {
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : defaults.autoSpeak,
      voiceId:
        typeof parsed.voiceId === 'string' && validVoiceIds.has(parsed.voiceId as VoiceId)
          ? (parsed.voiceId as VoiceId)
          : defaults.voiceId,
      speechRate:
        typeof parsed.speechRate === 'number' && parsed.speechRate >= 0.8 && parsed.speechRate <= 1.4
          ? parsed.speechRate
          : defaults.speechRate,
      speechVolume:
        typeof parsed.speechVolume === 'number' &&
        parsed.speechVolume >= 0 &&
        parsed.speechVolume <= 1
          ? parsed.speechVolume
          : defaults.speechVolume,
      voiceProvider:
        typeof parsed.voiceProvider === 'string' &&
        VALID_PROVIDER_CHOICES.has(parsed.voiceProvider as VoiceProviderChoice)
          ? (parsed.voiceProvider as VoiceProviderChoice)
          : defaults.voiceProvider,
    };
  } catch {
    return defaults;
  }
}

function saveVoicePrefs(prefs: PodVoicePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage quota or private mode ignored safely
  }
}

interface PodAudioLevelsValue {
  speechLevel: number | undefined;
  micLevel: number;
}

const PodAudioLevelsContext = createContext<PodAudioLevelsValue>({
  speechLevel: undefined,
  micLevel: 0,
});

export function usePodAudioLevels(): PodAudioLevelsValue {
  return useContext(PodAudioLevelsContext);
}

interface PodContextValue {
  podState: PodState;
  podMode: PodMode;
  isOpen: boolean;
  activeTab: PodPanelTab;
  messages: PodChatMessage[];
  reducedMotion: boolean;
  focusBridge: PodFocusBridge | null;
  conversationId: string;
  language: PodLanguagePreference;
  researchMode: PodResearchMode;
  isGenerating: boolean;
  truncatedTurnsNotice: number;
  health: PodHealthState;
  voicePrefs: PodVoicePrefs;
  voiceCatalog: readonly VoiceOption[];
  playback: VoicePlaybackSnapshot;
  mic: MicCaptureSnapshot;
  voiceAutoTranscript: { id: number; text: string } | null;
  consumeVoiceAutoTranscript: () => void;
  openPanel: (mode?: Exclude<PodMode, 'compact'>, tab?: PodPanelTab) => void;
  setPodMode: (mode: PodMode) => void;
  closePanel: () => void;
  togglePanel: () => void;
  setActiveTab: (tab: PodPanelTab) => void;
  setLanguage: (lang: PodLanguagePreference) => void;
  setResearchMode: (mode: PodResearchMode) => void;
  setAutoSpeak: (enabled: boolean) => void;
  setVoiceId: (voice: VoiceId) => void;
  setVoiceProvider: (provider: VoiceProviderChoice) => void;
  retryVoiceConnection: () => Promise<boolean>;
  setSpeechRate: (rate: number) => void;
  setSpeechVolume: (volume: number) => void;
  playMessageVoice: (msgId: string, text: string, detectedLang?: PodDetectedLanguage) => Promise<void>;
  pauseVoice: () => void;
  resumeVoice: () => void;
  stopVoice: () => void;
  startMicListening: () => Promise<void>;
  stopMicListening: () => Promise<string | null>;
  cancelMicListening: () => void;
  clearVoiceErrors: () => void;
  selectState: (next: PodState, options?: { autoRevertMs?: number }) => void;
  wakeUp: () => void;
  sendMessage: (text: string, currentRoute: NavRoute, origin?: 'text' | 'voice') => Promise<void>;
  stopGenerating: () => void;
  regenerateLastResponse: (currentRoute: NavRoute) => Promise<void>;
  retryMessage: (errorMsgId: string, currentRoute: NavRoute) => Promise<void>;
  newConversation: () => void;
  clearSessionChat: () => void;
  reactBriefly: (next: PodState, durationMs?: number) => void;
}

const PodStateContext = createContext<PodContextValue | null>(null);

function makeConversationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pod-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `pod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function usePrefersReducedMotion(settingOverride: boolean): boolean {
  const [osReduced, setOsReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setOsReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setOsReduced(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return settingOverride || osReduced;
}

function toApiHistory(items: PodChatMessage[]): PodApiMessage[] {
  return items
    .filter((m) => !m.isNotice && !m.isError && !m.isStreaming && m.text.trim().length > 0)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      text: m.text,
    }));
}

interface PodStateProviderProps {
  reducedMotionSetting: boolean;
  focusBridge?: PodFocusBridge | null;
  children: React.ReactNode;
}

export const PodStateProvider: React.FC<PodStateProviderProps> = ({
  reducedMotionSetting,
  focusBridge = null,
  children,
}) => {
  const [podState, setPodState] = useState<PodState>('idle');
  const [podMode, setPodModeState] = useState<PodMode>('compact');
  const [activeTab, setActiveTab] = useState<PodPanelTab>('chat');
  const [messages, setMessages] = useState<PodChatMessage[]>(() => [createWelcomeMessage()]);
  const [conversationId, setConversationId] = useState<string>(() => makeConversationId());
  const [language, setLanguageState] = useState<PodLanguagePreference>(() => loadLanguagePref());
  const [researchMode, setResearchModeState] = useState<PodResearchMode>('auto');
  const [isGenerating, setIsGenerating] = useState(false);
  const [truncatedTurnsNotice, setTruncatedTurnsNotice] = useState(0);
  const [health, setHealth] = useState<PodHealthState>({
    checked: false,
    aiConfigured: true,
    model: 'gemini-3.5-flash-lite',
    liveSearchEnabled: true,
  });
  const [lastInteractionTick, setLastInteractionTick] = useState(() => Date.now());
  const [voicePrefs, setVoicePrefs] = useState<PodVoicePrefs>(() => loadVoicePrefs());
  const [playback, setPlayback] = useState<VoicePlaybackSnapshot>(() => ({
    status: 'idle',
    activeMessageId: null,
    lipSyncSupported: true,
    errorMessage: null,
    activeProvider: 'gemini',
    statusMode: 'ready',
    statusExplanation: 'Voice ready (Gemini Neural TTS).',
    retryAfterSeconds: 0,
    browserSpeechAvailable:
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined',
  }));
  const [mic, setMic] = useState<MicCaptureSnapshot>({
    status: 'idle',
    errorMessage: null,
  });
  const [audioLevels, setAudioLevels] = useState<PodAudioLevelsValue>({
    speechLevel: undefined,
    micLevel: 0,
  });
  const [voiceAutoTranscript, setVoiceAutoTranscript] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const autoTranscriptSeqRef = useRef(0);

  const reducedMotion = usePrefersReducedMotion(reducedMotionSetting);
  const isOpen = podMode !== 'compact';

  const sequenceTimersRef = useRef<number[]>([]);
  const sleepTimerRef = useRef<number | null>(null);
  const msgCounterRef = useRef(1);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isTurnInFlightRef = useRef<boolean>(false);
  const messagesRef = useRef<PodChatMessage[]>(messages);
  const conversationIdRef = useRef<string>(conversationId);
  const languageRef = useRef<PodLanguagePreference>(language);
  const researchModeRef = useRef<PodResearchMode>(researchMode);
  const voicePrefsRef = useRef<PodVoicePrefs>(voicePrefs);
  const isGeneratingRef = useRef<boolean>(isGenerating);
  const playbackRef = useRef<VoicePlaybackSnapshot>(playback);
  const micRef = useRef<MicCaptureSnapshot>(mic);
  const prevFocusStatusRef = useRef<string>(focusBridge?.status ?? 'idle');
  const prevCompletedIdRef = useRef<string | null>(focusBridge?.completedSummaryId ?? null);

  messagesRef.current = messages;
  conversationIdRef.current = conversationId;
  languageRef.current = language;
  researchModeRef.current = researchMode;
  voicePrefsRef.current = voicePrefs;
  isGeneratingRef.current = isGenerating;
  playbackRef.current = playback;
  micRef.current = mic;

  const clearSequenceTimers = useCallback(() => {
    for (const id of sequenceTimersRef.current) {
      window.clearTimeout(id);
    }
    sequenceTimersRef.current = [];
  }, []);

  const clearSleepTimer = useCallback(() => {
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
  }, []);

  const bumpInteraction = useCallback(() => {
    setLastInteractionTick(Date.now());
  }, []);

  const getFallbackIdleState = useCallback((): PodState => {
    return focusBridge?.status === 'running' && focusBridge.isStudyPhase ? 'listening' : 'idle';
  }, [focusBridge?.status, focusBridge?.isStudyPhase]);

  const fallbackIdleRef = useRef(getFallbackIdleState);
  fallbackIdleRef.current = getFallbackIdleState;

  const voiceEngineRef = useRef<PodVoiceEngine | null>(null);
  if (!voiceEngineRef.current && typeof window !== 'undefined') {
    voiceEngineRef.current = new PodVoiceEngine({
      onPlaybackChange: (snapshot) => {
        setPlayback(snapshot);
        if (snapshot.status === 'playing') {
          setPodState('speaking');
        } else if (snapshot.status === 'buffering') {
          setPodState('thinking');
        } else if (
          snapshot.status === 'paused' &&
          !isGeneratingRef.current &&
          micRef.current.status === 'idle'
        ) {
          setPodState(fallbackIdleRef.current());
        } else if (
          snapshot.status === 'idle' &&
          snapshot.errorMessage &&
          snapshot.statusMode !== 'daily_exhausted' &&
          snapshot.statusMode !== 'rate_limited' &&
          snapshot.statusMode !== 'text_only' &&
          !isGeneratingRef.current
        ) {
          setPodState('alert');
          const t = window.setTimeout(() => {
            if (playbackRef.current.status === 'idle' && !isGeneratingRef.current) {
              setPodState(fallbackIdleRef.current());
            }
          }, 2200);
          sequenceTimersRef.current.push(t);
        }
      },
      onMicChange: (snapshot) => {
        setMic(snapshot);
        if (snapshot.status === 'requesting' || snapshot.status === 'listening') {
          setPodState('listening');
        } else if (snapshot.status === 'transcribing') {
          setPodState('thinking');
        } else if (snapshot.status === 'idle' && !isGeneratingRef.current) {
          setPodState(snapshot.errorMessage ? 'alert' : fallbackIdleRef.current());
          if (snapshot.errorMessage) {
            const t = window.setTimeout(() => {
              if (!isGeneratingRef.current && micRef.current.status === 'idle') {
                setPodState(fallbackIdleRef.current());
              }
            }, 2200);
            sequenceTimersRef.current.push(t);
          }
        }
      },
      onSpeechLevelChange: (speechLevel) => {
        setAudioLevels((prev) =>
          prev.speechLevel === speechLevel ? prev : { ...prev, speechLevel }
        );
      },
      onMicLevelChange: (micLevel) => {
        setAudioLevels((prev) => (prev.micLevel === micLevel ? prev : { ...prev, micLevel }));
      },
      onMicAutoStop: () => {
        const engine = voiceEngineRef.current;
        if (!engine) return;
        void engine.stopAndTranscribe(languageRef.current).then((transcript) => {
          if (transcript && transcript.trim()) {
            setVoiceAutoTranscript({
              id: ++autoTranscriptSeqRef.current,
              text: transcript.trim(),
            });
          }
        });
      },
      onSpeechFinished: () => {
        if (isGeneratingRef.current || micRef.current.status !== 'idle') return;
        clearSequenceTimers();
        setPodState('happy');
        const settleTimer = window.setTimeout(() => {
          if (
            playbackRef.current.status === 'idle' &&
            !isGeneratingRef.current &&
            micRef.current.status === 'idle'
          ) {
            setPodState(fallbackIdleRef.current());
          }
        }, 1500);
        sequenceTimersRef.current.push(settleTimer);
      },
    });
  }

  // Sync persisted voice preferences into engine
  useEffect(() => {
    const engine = voiceEngineRef.current;
    if (!engine) return;
    engine.setVoice(voicePrefs.voiceId);
    engine.setRate(voicePrefs.speechRate);
    engine.setVolume(voicePrefs.speechVolume);
    engine.setProviderPreference(voicePrefs.voiceProvider);
    engine.setAutoSpeakEnabled(voicePrefs.autoSpeak);
    saveVoicePrefs(voicePrefs);
  }, [voicePrefs]);

  // Pre-warm study context snapshot & server health when Pod opens
  useEffect(() => {
    if (!isOpen) return;
    prewarmStudyContext();
    if (health.checked) return;
    let cancelled = false;
    fetchPodHealth().then((result) => {
      if (cancelled) return;
      setHealth({
        checked: true,
        aiConfigured: result.aiConfigured,
        model: result.model,
        liveSearchEnabled: result.liveSearchEnabled,
        voice: result.voice,
      });
      if (result.voice?.status) {
        voiceEngineRef.current?.syncServerVoiceStatus(result.voice.status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, health.checked]);

  useEffect(() => {
    return () => {
      clearSequenceTimers();
      clearSleepTimer();
      abortControllerRef.current?.abort();
      voiceEngineRef.current?.dispose();
    };
  }, [clearSequenceTimers, clearSleepTimer]);

  useEffect(() => {
    if (!focusBridge) return;

    const prevStatus = prevFocusStatusRef.current;
    const prevCompletedId = prevCompletedIdRef.current;
    const voiceBusy = playback.status === 'playing' || playback.status === 'buffering';
    const micBusy = mic.status !== 'idle';

    if (
      focusBridge.completedSummaryId &&
      focusBridge.completedSummaryId !== prevCompletedId
    ) {
      prevCompletedIdRef.current = focusBridge.completedSummaryId;
      if (!isGenerating && !voiceBusy && !micBusy) {
        clearSequenceTimers();
        setPodState('happy');
        const timerId = window.setTimeout(() => {
          setPodState('idle');
        }, 4200);
        sequenceTimersRef.current.push(timerId);
      }
    } else if (focusBridge.status !== prevStatus && !isGenerating && !voiceBusy && !micBusy) {
      if (focusBridge.status === 'running' && focusBridge.isStudyPhase) {
        clearSequenceTimers();
        setPodState('listening');
      } else if (focusBridge.status === 'paused' && prevStatus === 'running') {
        clearSequenceTimers();
        setPodState('idle');
      } else if (
        focusBridge.status === 'idle' &&
        prevStatus === 'running' &&
        !focusBridge.completedSummaryId
      ) {
        setPodState('idle');
      }
    }

    prevFocusStatusRef.current = focusBridge.status;
  }, [focusBridge, isGenerating, playback.status, mic.status, clearSequenceTimers]);

  useEffect(() => {
    clearSleepTimer();
    const voiceBusy = playback.status === 'playing' || playback.status === 'buffering';
    const micBusy = mic.status !== 'idle';
    if (
      podState !== 'idle' ||
      isGenerating ||
      voiceBusy ||
      micBusy ||
      focusBridge?.status === 'running'
    ) {
      return;
    }
    sleepTimerRef.current = window.setTimeout(() => {
      setPodState('sleeping');
    }, POD_IDLE_SLEEP_MS);
    return clearSleepTimer;
  }, [
    podState,
    isGenerating,
    playback.status,
    mic.status,
    lastInteractionTick,
    focusBridge?.status,
    clearSleepTimer,
  ]);

  const selectState = useCallback(
    (next: PodState, options?: { autoRevertMs?: number }) => {
      voiceEngineRef.current?.stopPlayback();
      clearSequenceTimers();
      bumpInteraction();
      setPodState(next);

      if (options?.autoRevertMs && options.autoRevertMs > 0) {
        const timerId = window.setTimeout(() => {
          setPodState('idle');
        }, options.autoRevertMs);
        sequenceTimersRef.current.push(timerId);
      }
    },
    [bumpInteraction, clearSequenceTimers]
  );

  const reactBriefly = useCallback(
    (next: PodState, durationMs = 2200) => {
      if (
        isGenerating ||
        playbackRef.current.status === 'playing' ||
        playbackRef.current.status === 'buffering' ||
        micRef.current.status !== 'idle'
      ) {
        return;
      }
      clearSequenceTimers();
      bumpInteraction();
      setPodState(next);
      const timerId = window.setTimeout(() => {
        setPodState(getFallbackIdleState());
      }, durationMs);
      sequenceTimersRef.current.push(timerId);
    },
    [bumpInteraction, clearSequenceTimers, getFallbackIdleState, isGenerating]
  );

  const wakeUp = useCallback(() => {
    clearSequenceTimers();
    bumpInteraction();
    setPodState((prev) => (prev === 'sleeping' ? 'happy' : prev));
    const timerId = window.setTimeout(() => {
      setPodState((prev) => (prev === 'happy' ? 'idle' : prev));
    }, 1400);
    sequenceTimersRef.current.push(timerId);
  }, [bumpInteraction, clearSequenceTimers]);

  const setPodMode = useCallback(
    (nextMode: PodMode) => {
      bumpInteraction();
      setPodModeState(nextMode);
      if (nextMode !== 'compact' && podState === 'sleeping') {
        clearSequenceTimers();
        setPodState('happy');
        const timerId = window.setTimeout(() => setPodState('idle'), 1400);
        sequenceTimersRef.current.push(timerId);
      }
    },
    [bumpInteraction, clearSequenceTimers, podState]
  );

  const openPanel = useCallback(
    (mode: Exclude<PodMode, 'compact'> = 'assistant', tab?: PodPanelTab) => {
      voiceEngineRef.current?.unlockAudioFromGesture();
      if (tab) setActiveTab(tab);
      setPodMode(mode);
    },
    [setPodMode]
  );

  const closePanel = useCallback(() => {
    bumpInteraction();
    voiceEngineRef.current?.stopPlayback();
    voiceEngineRef.current?.cancelListening();
    setPodModeState('compact');
  }, [bumpInteraction]);

  const togglePanel = useCallback(() => {
    if (podMode === 'compact') {
      openPanel('assistant');
    } else {
      closePanel();
    }
  }, [closePanel, openPanel, podMode]);

  const setLanguage = useCallback(
    (lang: PodLanguagePreference) => {
      bumpInteraction();
      setLanguageState(lang);
      saveLanguagePref(lang);
    },
    [bumpInteraction]
  );

  const setResearchMode = useCallback(
    (mode: PodResearchMode) => {
      bumpInteraction();
      setResearchModeState(mode);
    },
    [bumpInteraction]
  );

  const setAutoSpeak = useCallback(
    (enabled: boolean) => {
      bumpInteraction();
      if (enabled) {
        voiceEngineRef.current?.unlockAudioFromGesture();
      } else {
        voiceEngineRef.current?.stopPlayback();
        if (!isGeneratingRef.current && micRef.current.status === 'idle') {
          setPodState(getFallbackIdleState());
        }
      }
      voiceEngineRef.current?.setAutoSpeakEnabled(enabled);
      setVoicePrefs((prev) => ({ ...prev, autoSpeak: enabled }));
    },
    [bumpInteraction, getFallbackIdleState]
  );

  const setVoiceId = useCallback(
    (voiceId: VoiceId) => {
      bumpInteraction();
      voiceEngineRef.current?.setVoice(voiceId);
      setVoicePrefs((prev) => ({ ...prev, voiceId }));
    },
    [bumpInteraction]
  );

  const setVoiceProvider = useCallback(
    (voiceProvider: VoiceProviderChoice) => {
      bumpInteraction();
      voiceEngineRef.current?.setProviderPreference(voiceProvider);
      if (voiceProvider === 'none') {
        if (!isGeneratingRef.current && micRef.current.status === 'idle') {
          setPodState(getFallbackIdleState());
        }
      }
      setVoicePrefs((prev) => ({ ...prev, voiceProvider }));
    },
    [bumpInteraction, getFallbackIdleState]
  );

  const retryVoiceConnection = useCallback(async (): Promise<boolean> => {
    bumpInteraction();
    const res = await retryPodVoiceQuota();
    if (!res) return false;
    setHealth((prev) => ({
      ...prev,
      voice: prev.voice ? { ...prev.voice, status: res.status } : prev.voice,
    }));
    voiceEngineRef.current?.syncServerVoiceStatus(res.status);
    voiceEngineRef.current?.clearErrors();
    return res.resetAllowed;
  }, [bumpInteraction]);

  const setSpeechRate = useCallback(
    (speechRate: number) => {
      bumpInteraction();
      const clamped = Math.min(1.35, Math.max(0.85, Number(speechRate.toFixed(2))));
      voiceEngineRef.current?.setRate(clamped);
      setVoicePrefs((prev) => ({ ...prev, speechRate: clamped }));
    },
    [bumpInteraction]
  );

  const setSpeechVolume = useCallback(
    (speechVolume: number) => {
      bumpInteraction();
      const clamped = Math.min(1, Math.max(0, Number(speechVolume.toFixed(2))));
      voiceEngineRef.current?.setVolume(clamped);
      setVoicePrefs((prev) => ({ ...prev, speechVolume: clamped }));
    },
    [bumpInteraction]
  );

  const playMessageVoice = useCallback(
    async (msgId: string, text: string, detectedLang?: PodDetectedLanguage) => {
      bumpInteraction();
      clearSequenceTimers();
      const engine = voiceEngineRef.current;
      if (!engine) return;
      engine.unlockAudioFromGesture();
      const effectiveLang: PodLanguagePreference =
        languageRef.current !== 'auto'
          ? languageRef.current
          : detectedLang ?? 'auto';
      await engine.playFullMessage(msgId, text, effectiveLang);
    },
    [bumpInteraction, clearSequenceTimers]
  );

  const pauseVoice = useCallback(() => {
    bumpInteraction();
    voiceEngineRef.current?.pause();
  }, [bumpInteraction]);

  const resumeVoice = useCallback(() => {
    bumpInteraction();
    voiceEngineRef.current?.unlockAudioFromGesture();
    voiceEngineRef.current?.resume();
  }, [bumpInteraction]);

  const stopVoice = useCallback(() => {
    bumpInteraction();
    voiceEngineRef.current?.stopPlayback();
    if (!isGeneratingRef.current && micRef.current.status === 'idle') {
      setPodState(getFallbackIdleState());
    }
  }, [bumpInteraction, getFallbackIdleState]);

  const startMicListening = useCallback(async () => {
    bumpInteraction();
    clearSequenceTimers();
    // Interrupt any active AI generation and speech playback seamlessly when user taps Mic
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setVoiceAutoTranscript(null);
    await voiceEngineRef.current?.startListening();
  }, [bumpInteraction, clearSequenceTimers]);

  const consumeVoiceAutoTranscript = useCallback(() => {
    setVoiceAutoTranscript(null);
  }, []);

  const stopMicListening = useCallback(async (): Promise<string | null> => {
    bumpInteraction();
    return (await voiceEngineRef.current?.stopAndTranscribe(languageRef.current)) ?? null;
  }, [bumpInteraction]);

  const cancelMicListening = useCallback(() => {
    bumpInteraction();
    voiceEngineRef.current?.cancelListening();
    if (!isGeneratingRef.current) {
      setPodState(getFallbackIdleState());
    }
  }, [bumpInteraction, getFallbackIdleState]);

  const clearVoiceErrors = useCallback(() => {
    voiceEngineRef.current?.clearErrors();
  }, []);

  const stopGenerating = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    voiceEngineRef.current?.stopPlayback();
  }, []);

  const executeStreamTurn = useCallback(
    async (
      baseMessages: PodChatMessage[],
      currentRoute: NavRoute,
      bypassCache = false,
      origin: 'text' | 'voice' = 'text'
    ) => {
      abortControllerRef.current?.abort();
      voiceEngineRef.current?.stopPlayback();

      const controller = new AbortController();
      abortControllerRef.current = controller;

      clearSequenceTimers();
      bumpInteraction();

      const podMsgId = `p-${msgCounterRef.current++}`;
      const placeholderMsg: PodChatMessage = {
        id: podMsgId,
        role: 'pod',
        text: '',
        timestamp: Date.now(),
        isStreaming: true,
      };

      setMessages([...baseMessages, placeholderMsg]);
      setIsGenerating(true);
      setPodState('thinking');

      const apiHistory = toApiHistory(baseMessages);

      const autoSpeakEnabled = voicePrefsRef.current.autoSpeak;
      const voiceEngine = voiceEngineRef.current;
      let speechSessionToken: number | null = null;
      let speechTextAccum = '';
      let emittedFirstSpeechChunk = false;
      let streamSpeechLang: PodLanguagePreference = languageRef.current;

      // Coalesce rapid SSE deltas to 1 React commit per animation frame while streaming TTS immediately
      let pendingUiDelta = '';
      let deltaRafId: number | null = null;
      const flushUiDelta = () => {
        if (deltaRafId !== null) {
          window.cancelAnimationFrame(deltaRafId);
          deltaRafId = null;
        }
        if (!pendingUiDelta) return;
        const chunkToAppend = pendingUiDelta;
        pendingUiDelta = '';
        setMessages((prev) =>
          prev.map((m) => (m.id === podMsgId ? { ...m, text: m.text + chunkToAppend } : m))
        );
      };

      if (autoSpeakEnabled && voiceEngine && voicePrefsRef.current.voiceProvider !== 'none') {
        const startedToken = voiceEngine.beginStreamingSession(podMsgId);
        if (startedToken >= 0) {
          speechSessionToken = startedToken;
        }
      }

      try {
        const studyContext = await buildReadOnlyStudyContext({
          currentRoute,
          focusBridge,
        });

        await streamPodChat({
          conversationId: conversationIdRef.current,
          messages: apiHistory,
          language: languageRef.current,
          researchMode: researchModeRef.current,
          bypassCache,
          origin,
          studyContext,
          signal: controller.signal,
          onMeta: (meta) => {
            if (languageRef.current === 'auto') {
              streamSpeechLang = meta.detectedLanguage;
            }
            if (meta.truncatedTurns > 0) {
              setTruncatedTurnsNotice(meta.truncatedTurns);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === podMsgId
                  ? { ...m, model: meta.model, detectedLanguage: meta.detectedLanguage }
                  : m
              )
            );
          },
          onResearchProgress: (progress) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === podMsgId ? { ...m, researchProgress: progress } : m))
            );
          },
          onResearch: (research) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === podMsgId ? { ...m, research, researchProgress: undefined } : m
              )
            );
          },
          onDelta: (delta) => {
            pendingUiDelta += delta;
            if (deltaRafId === null) {
              deltaRafId = window.requestAnimationFrame(flushUiDelta);
            }

            if (speechSessionToken !== null && voicePrefsRef.current.autoSpeak && voiceEngine) {
              speechTextAccum += delta;
              const extracted = extractReadySpeechChunks(
                speechTextAccum,
                !emittedFirstSpeechChunk
              );
              speechTextAccum = extracted.remainder;
              for (const chunk of extracted.chunks) {
                emittedFirstSpeechChunk = true;
                voiceEngine.enqueueStreamChunk(speechSessionToken, chunk, streamSpeechLang);
              }
            }
          },
          onDone: (doneMeta) => {
            flushUiDelta();
            if (languageRef.current === 'auto') {
              streamSpeechLang = doneMeta.detectedLanguage;
            }
            if (doneMeta.truncatedTurns > 0) {
              setTruncatedTurnsNotice(doneMeta.truncatedTurns);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === podMsgId
                  ? {
                      ...m,
                      isStreaming: false,
                      researchProgress: undefined,
                      model: doneMeta.model,
                      detectedLanguage: doneMeta.detectedLanguage,
                    }
                  : m
              )
            );
          },
        });

        flushUiDelta();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === podMsgId ? { ...m, isStreaming: false, researchProgress: undefined } : m
          )
        );

        if (speechSessionToken !== null && voicePrefsRef.current.autoSpeak && voiceEngine) {
          const tail = speechTextAccum.trim();
          if (tail) {
            voiceEngine.enqueueStreamChunk(speechSessionToken, tail, streamSpeechLang);
          }
          voiceEngine.markStreamComplete(speechSessionToken);

          if (voiceEngine.isActiveOrPending()) {
            // Keep Pod in thinking while buffering or speaking when actual audio plays
            setPodState(playbackRef.current.status === 'playing' ? 'speaking' : 'thinking');
          } else {
            setPodState('happy');
            const settleTimer = window.setTimeout(() => {
              if (!voiceEngine.isActiveOrPending() && !isGeneratingRef.current) {
                setPodState(getFallbackIdleState());
              }
            }, 1500);
            sequenceTimersRef.current.push(settleTimer);
          }
        } else {
          if (speechSessionToken !== null) {
            voiceEngine?.stopPlayback();
          }
          setPodState('happy');
          const settleTimer = window.setTimeout(() => {
            setPodState(getFallbackIdleState());
          }, 1600);
          sequenceTimersRef.current.push(settleTimer);
        }
      } catch (err: unknown) {
        flushUiDelta();
        voiceEngine?.stopPlayback();

        if (err instanceof PodChatError && err.code === 'ABORTED') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === podMsgId
                ? {
                    ...m,
                    isStreaming: false,
                    researchProgress: undefined,
                    aborted: true,
                    text: m.text.trim() ? m.text : 'Response stopped before completion.',
                  }
                : m
            )
          );
          setPodState(getFallbackIdleState());
          return;
        }

        const errorCode = err instanceof PodChatError ? err.code : 'UPSTREAM_ERROR';
        const errorMessage =
          err instanceof PodChatError
            ? err.message
            : 'Could not complete this response. Please try again.';

        if (errorCode === 'API_KEY_MISSING' || errorCode === 'API_KEY_INVALID') {
          setHealth((prev) => ({ ...prev, checked: true, aiConfigured: false }));
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === podMsgId
              ? {
                  ...m,
                  isStreaming: false,
                  researchProgress: undefined,
                  isError: true,
                  errorCode,
                  text: errorMessage,
                }
              : m
          )
        );
        setPodState('alert');
        const revertTimer = window.setTimeout(() => {
          setPodState(getFallbackIdleState());
        }, 3200);
        sequenceTimersRef.current.push(revertTimer);
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        isTurnInFlightRef.current = false;
        setIsGenerating(false);
        bumpInteraction();
      }
    },
    [bumpInteraction, clearSequenceTimers, focusBridge, getFallbackIdleState]
  );

  const sendMessage = useCallback(
    async (rawText: string, currentRoute: NavRoute, origin: 'text' | 'voice' = 'text') => {
      const trimmed = rawText.trim();
      if (!trimmed || isGenerating || isTurnInFlightRef.current) return;
      isTurnInFlightRef.current = true;

      voiceEngineRef.current?.unlockAudioFromGesture();
      voiceEngineRef.current?.stopPlayback();

      const userMsg: PodChatMessage = {
        id: `u-${msgCounterRef.current++}`,
        role: 'user',
        text: trimmed,
        timestamp: Date.now(),
      };

      const nextBase = [...messagesRef.current, userMsg];
      try {
        await executeStreamTurn(nextBase, currentRoute, false, origin);
      } finally {
        isTurnInFlightRef.current = false;
      }
    },
    [executeStreamTurn, isGenerating]
  );

  const regenerateLastResponse = useCallback(
    async (currentRoute: NavRoute) => {
      if (isGenerating || isTurnInFlightRef.current) return;
      isTurnInFlightRef.current = true;
      voiceEngineRef.current?.unlockAudioFromGesture();
      const list = messagesRef.current;
      let lastUserIndex = -1;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].role === 'user') {
          lastUserIndex = i;
          break;
        }
      }
      if (lastUserIndex === -1) {
        isTurnInFlightRef.current = false;
        return;
      }
      const baseMessages = list.slice(0, lastUserIndex + 1);
      try {
        await executeStreamTurn(baseMessages, currentRoute, true);
      } finally {
        isTurnInFlightRef.current = false;
      }
    },
    [executeStreamTurn, isGenerating]
  );

  const retryMessage = useCallback(
    async (errorMsgId: string, currentRoute: NavRoute) => {
      if (isGenerating || isTurnInFlightRef.current) return;
      isTurnInFlightRef.current = true;
      voiceEngineRef.current?.unlockAudioFromGesture();
      const list = messagesRef.current;
      const idx = list.findIndex((m) => m.id === errorMsgId);
      if (idx === -1) {
        isTurnInFlightRef.current = false;
        return;
      }
      let lastUserIndex = -1;
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (list[i].role === 'user') {
          lastUserIndex = i;
          break;
        }
      }
      if (lastUserIndex === -1) {
        isTurnInFlightRef.current = false;
        return;
      }
      const baseMessages = list.slice(0, lastUserIndex + 1);
      try {
        await executeStreamTurn(baseMessages, currentRoute, true);
      } finally {
        isTurnInFlightRef.current = false;
      }
    },
    [executeStreamTurn, isGenerating]
  );

  const resetThread = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    voiceEngineRef.current?.stopPlayback();
    voiceEngineRef.current?.cancelListening();
    clearSequenceTimers();
    bumpInteraction();
    setIsGenerating(false);
    setTruncatedTurnsNotice(0);
    setConversationId(makeConversationId());
    setMessages([createWelcomeMessage()]);
    setPodState(getFallbackIdleState());
  }, [bumpInteraction, clearSequenceTimers, getFallbackIdleState]);

  const newConversation = resetThread;
  const clearSessionChat = resetThread;

  const voiceCatalog = health.voice?.voices ?? DEFAULT_VOICES;

  const value = useMemo<PodContextValue>(
    () => ({
      podState,
      podMode,
      isOpen,
      activeTab,
      messages,
      reducedMotion,
      focusBridge,
      conversationId,
      language,
      researchMode,
      isGenerating,
      truncatedTurnsNotice,
      health,
      voicePrefs,
      voiceCatalog,
      playback,
      mic,
      voiceAutoTranscript,
      consumeVoiceAutoTranscript,
      openPanel,
      setPodMode,
      closePanel,
      togglePanel,
      setActiveTab,
      setLanguage,
      setResearchMode,
      setAutoSpeak,
      setVoiceId,
      setVoiceProvider,
      retryVoiceConnection,
      setSpeechRate,
      setSpeechVolume,
      playMessageVoice,
      pauseVoice,
      resumeVoice,
      stopVoice,
      startMicListening,
      stopMicListening,
      cancelMicListening,
      clearVoiceErrors,
      selectState,
      wakeUp,
      sendMessage,
      stopGenerating,
      regenerateLastResponse,
      retryMessage,
      newConversation,
      clearSessionChat,
      reactBriefly,
    }),
    [
      podState,
      podMode,
      isOpen,
      activeTab,
      messages,
      reducedMotion,
      focusBridge,
      conversationId,
      language,
      researchMode,
      isGenerating,
      truncatedTurnsNotice,
      health,
      voicePrefs,
      voiceCatalog,
      playback,
      mic,
      voiceAutoTranscript,
      consumeVoiceAutoTranscript,
      openPanel,
      setPodMode,
      closePanel,
      togglePanel,
      setActiveTab,
      setLanguage,
      setResearchMode,
      setAutoSpeak,
      setVoiceId,
      setVoiceProvider,
      retryVoiceConnection,
      setSpeechRate,
      setSpeechVolume,
      playMessageVoice,
      pauseVoice,
      resumeVoice,
      stopVoice,
      startMicListening,
      stopMicListening,
      cancelMicListening,
      clearVoiceErrors,
      selectState,
      wakeUp,
      sendMessage,
      stopGenerating,
      regenerateLastResponse,
      retryMessage,
      newConversation,
      clearSessionChat,
      reactBriefly,
    ]
  );

  return (
    <PodStateContext.Provider value={value}>
      <PodAudioLevelsContext.Provider value={audioLevels}>
        {children}
      </PodAudioLevelsContext.Provider>
    </PodStateContext.Provider>
  );
};

export function usePodState(): PodContextValue {
  const ctx = useContext(PodStateContext);
  if (!ctx) {
    throw new Error('usePodState must be used within a PodStateProvider');
  }
  return ctx;
}
