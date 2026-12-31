import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  MessageSquarePlus,
  Mic,
  Pause,
  Play,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { NavRoute } from '../../types/study';
import type { PodChatMessage } from './PodAnimation';
import {
  sanitizeExternalHref,
  type PodCitationSource,
  type PodDetectedLanguage,
  type PodFreshnessBadge,
  type PodLanguagePreference,
  type PodResearchInfo,
  type PodResearchMode,
} from './podAiClient';
import {
  PodMarkdown,
} from './PodMarkdown';
import { usePodAudioLevels, usePodState } from './PodStateManager';
import { POD_CLASSES } from './PodStyles';
import type { VoiceProviderChoice, VoiceStatusIndicatorState } from './podVoiceEngine';

function formatRetryCountdown(seconds: number): string {
  if (!seconds || seconds <= 0) return '';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function getVoiceStatusMeta(mode: VoiceStatusIndicatorState): {
  label: string;
  dotCls: string;
  badgeCls: string;
} {
  switch (mode) {
    case 'generating':
      return {
        label: 'Generating Speech',
        dotCls: 'bg-cyan-300 animate-pulse',
        badgeCls: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100',
      };
    case 'rate_limited':
      return {
        label: 'Temporarily Rate Limited',
        dotCls: 'bg-amber-300 animate-pulse',
        badgeCls: 'border-amber-400/30 bg-amber-500/10 text-amber-100',
      };
    case 'daily_exhausted':
      return {
        label: 'Daily Quota Exhausted',
        dotCls: 'bg-amber-400',
        badgeCls: 'border-amber-400/30 bg-amber-500/10 text-amber-100',
      };
    case 'fallback_active':
      return {
        label: 'Fallback Voice Active',
        dotCls: 'bg-sky-300',
        badgeCls: 'border-sky-400/30 bg-sky-500/10 text-sky-100',
      };
    case 'text_only':
      return {
        label: 'Text-Only Mode',
        dotCls: 'bg-zinc-400',
        badgeCls: 'border-white/10 bg-white/[0.04] text-zinc-300',
      };
    default:
      return {
        label: 'Voice Ready',
        dotCls: 'bg-emerald-300',
        badgeCls: 'border-emerald-400/25 bg-emerald-500/8 text-emerald-100',
      };
  }
}

interface PodChatInterfaceProps {
  currentRoute: NavRoute;
}

const LANGUAGE_OPTIONS: ReadonlyArray<{ id: PodLanguagePreference; label: string; title: string }> = [
  { id: 'auto', label: 'Auto', title: 'Auto Detect (English, हिंदी, or Hinglish)' },
  { id: 'en', label: 'English', title: 'Reply in English' },
  { id: 'hi', label: 'हिंदी', title: 'Reply in Hindi (Devanagari)' },
  { id: 'hinglish', label: 'Hinglish', title: 'Reply in Hinglish (Latin script)' },
];

const RESEARCH_MODE_OPTIONS: ReadonlyArray<{
  id: PodResearchMode;
  label: string;
  title: string;
}> = [
  { id: 'auto', label: 'Auto', title: 'Smart Search Decision: search only when live info is needed' },
  { id: 'quick', label: 'Quick', title: 'Quick Search: fast live lookup' },
  { id: 'deep', label: 'Deep', title: 'Deep Research: multi-source synthesis & reading' },
  { id: 'official', label: 'Official', title: 'Official Sources: prioritize CBSE, docs, & primary portals' },
  { id: 'compare', label: 'Compare', title: 'Compare: cross-check multiple sources side-by-side' },
  { id: 'learn', label: 'Learn', title: 'Learn: clear educational explanation with verified references' },
];

function formatMessageTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function getErrorCategoryLabel(errorCode?: string): string {
  switch (errorCode) {
    case 'TIMEOUT':
      return 'Provider Timeout';
    case 'QUOTA_EXCEEDED':
    case 'RATE_LIMITED':
      return 'Rate Limit';
    case 'API_KEY_MISSING':
    case 'API_KEY_INVALID':
      return 'Authentication';
    case 'NETWORK_ERROR':
      return 'Network Error';
    case 'INVALID_REQUEST':
      return 'Request Format';
    case 'UNSUPPORTED_LANGUAGE':
      return 'Language Error';
    case 'EMPTY_RESPONSE':
      return 'Empty Response';
    default:
      return 'Service Error';
  }
}

function getFreshnessMeta(badge: PodFreshnessBadge): { label: string; cls: string } {
  switch (badge) {
    case 'updated_today':
      return { label: 'Updated today', cls: 'border-emerald-400/30 bg-emerald-500/12 text-emerald-300' };
    case 'published_recently':
      return { label: 'Published recently', cls: 'border-sky-400/30 bg-sky-500/12 text-sky-300' };
    case 'historical':
      return { label: 'Historical', cls: 'border-amber-400/30 bg-amber-500/12 text-amber-300' };
    case 'date_unavailable':
      return { label: 'Date unavailable', cls: 'border-white/12 bg-white/[0.04] text-zinc-400' };
    default:
      return { label: 'Retrieved just now', cls: 'border-cyan-400/30 bg-cyan-500/12 text-cyan-300' };
  }
}



const SourcesDrawer: React.FC<{ research: PodResearchInfo }> = ({ research }) => {
  const [expanded, setExpanded] = useState(false);

  if (!research.performed) return null;

  if (research.sources.length === 0) {
    return (
      <div className="mt-2 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
        {research.unavailableReason || 'Live verification returned no matching sources.'}
      </div>
    );
  }

  return (
    <div className="mt-2 border-t border-white/[0.08] pt-1.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="btn-press flex w-full items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-2 py-1 text-[10.5px] text-zinc-300 hover:bg-white/[0.07] hover:text-white"
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <Globe className="h-3 w-3 shrink-0 text-cyan-300" strokeWidth={1.9} />
          <span className="truncate font-medium">
            {research.sources.length} {research.sources.length === 1 ? 'source' : 'sources'}
            {research.cached ? ' · cached' : ' · retrieved just now'}
          </span>
          {research.conflictDetected && (
            <span className="rounded border border-amber-400/35 bg-amber-500/15 px-1 text-[9px] font-semibold text-amber-200">
              Diffs
            </span>
          )}
        </span>
        {expanded ? (
          <ChevronUp className="h-3 w-3 shrink-0 text-zinc-400" strokeWidth={2} />
        ) : (
          <ChevronDown className="h-3 w-3 shrink-0 text-zinc-400" strokeWidth={2} />
        )}
      </button>

      {expanded && (
        <div className="mt-1.5 space-y-1.5">
          {research.queries.length > 0 && (
            <p className="px-0.5 text-[9.5px] text-zinc-500 truncate">
              Queries: {research.queries.join(' · ')}
            </p>
          )}
          {research.sources.map((src: PodCitationSource) => {
            const safeUrl = sanitizeExternalHref(src.url);
            const freshness = getFreshnessMeta(src.freshness);
            if (!safeUrl) return null;

            return (
              <a
                key={src.index}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block rounded-lg border border-white/[0.08] bg-[#060a12]/80 px-2 py-1.5 transition-colors hover:border-cyan-400/40 hover:bg-white/[0.06]"
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded border border-cyan-400/35 bg-cyan-500/15 px-1 text-[9.5px] font-bold text-cyan-200">
                        {src.index}
                      </span>
                      <span className="truncate text-[10.5px] font-semibold text-zinc-100">
                        {src.title}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9.5px] text-zinc-400">
                      <span className="truncate font-mono text-zinc-300">{src.domain}</span>
                      {src.isOfficial && (
                        <span className="inline-flex items-center gap-0.5 rounded border border-emerald-400/30 bg-emerald-500/10 px-1 text-[9px] font-medium text-emerald-300">
                          <ShieldCheck className="h-2.5 w-2.5" strokeWidth={2} />
                          Official
                        </span>
                      )}
                      <span className={`rounded border px-1 text-[9px] font-medium ${freshness.cls}`}>
                        {src.publishedLabel ? `${freshness.label} · ${src.publishedLabel}` : freshness.label}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-zinc-500" strokeWidth={1.8} />
                </div>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
};

const MicPulseDot: React.FC = React.memo(() => {
  const { micLevel } = usePodAudioLevels();
  return (
    <span
      aria-hidden="true"
      className="h-2 w-2 rounded-full bg-teal-300 animate-pulse"
      style={{ transform: `scale(${1 + micLevel * 0.5})` }}
    />
  );
});

interface ChatMessageItemProps {
  msg: PodChatMessage;
  isLastAssistant: boolean;
  isThisPlaying: boolean;
  isThisPaused: boolean;
  isGenerating: boolean;
  voiceUnavailable: boolean;
  copied: boolean;
  currentRoute: NavRoute;
  onRetry: (id: string, route: NavRoute) => void;
  onPlayVoice: (id: string, text: string, lang?: PodDetectedLanguage) => void;
  onPauseVoice: () => void;
  onStopVoice: () => void;
  onResumeVoice: () => void;
  onCopy: (id: string, text: string) => void;
  onRegenerate: (route: NavRoute) => void;
}

const ChatMessageItem: React.FC<ChatMessageItemProps> = React.memo(
  ({
    msg,
    isLastAssistant,
    isThisPlaying,
    isThisPaused,
    isGenerating,
    voiceUnavailable,
    copied,
    currentRoute,
    onRetry,
    onPlayVoice,
    onPauseVoice,
    onStopVoice,
    onResumeVoice,
    onCopy,
    onRegenerate,
  }) => {
    const isUser = msg.role === 'user';
    const isThinkingPlaceholder = !isUser && msg.isStreaming && !msg.text;
    const progress = msg.researchProgress;

    return (
      <div className={`group flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
        {isThinkingPlaceholder ? (
          <div className="inline-flex max-w-[92%] flex-col gap-1 rounded-2xl rounded-bl-sm border border-violet-400/25 bg-violet-500/10 px-3 py-2 text-[11px] text-violet-200">
            <div className="inline-flex items-center gap-1.5">
              {progress ? (
                <BookOpen className="h-3 w-3 shrink-0 text-cyan-300 animate-pulse" strokeWidth={2} />
              ) : (
                <span className="inline-flex gap-1" aria-hidden="true">
                  <span className="pod-think-dot-1 h-1.5 w-1.5 rounded-full bg-violet-300" />
                  <span className="pod-think-dot-2 h-1.5 w-1.5 rounded-full bg-violet-300" />
                  <span className="pod-think-dot-3 h-1.5 w-1.5 rounded-full bg-violet-300" />
                </span>
              )}
              <span>
                {progress?.stage === 'searching'
                  ? `Searching live web (${progress.mode})…`
                  : progress?.stage === 'reading'
                    ? 'Reading retrieved sources…'
                    : msg.research?.performed && msg.research.sources.length > 0
                      ? `Synthesizing ${msg.research.sources.length} sources…`
                      : 'Thinking…'}
              </span>
            </div>
            {progress && progress.queries.length > 0 && (
              <span className="truncate text-[9.5px] text-zinc-400">{progress.queries[0]}</span>
            )}
          </div>
        ) : (
          <div
            className={`max-w-[92%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
              isUser
                ? 'rounded-br-sm border border-cyan-400/28 bg-cyan-500/18 text-cyan-50 whitespace-pre-wrap break-words'
                : msg.isError
                  ? 'rounded-bl-sm border border-rose-400/35 bg-rose-500/12 text-rose-100'
                  : 'rounded-bl-sm border border-white/[0.08] bg-white/[0.055] text-zinc-100'
            }`}
          >
            {isUser ? (
              msg.text
            ) : msg.isError ? (
              <div className="space-y-1.5">
                <div className="flex items-start gap-1.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" strokeWidth={2} />
                  <div className="min-w-0 space-y-0.5">
                    <span className="inline-block rounded border border-rose-300/30 bg-rose-400/15 px-1.5 py-0.2 text-[9px] font-semibold uppercase tracking-wider text-rose-200">
                      {getErrorCategoryLabel(msg.errorCode)}
                    </span>
                    <p className="leading-snug">{msg.text}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRetry(msg.id, currentRoute)}
                  disabled={isGenerating}
                  className="btn-press inline-flex items-center gap-1 rounded-lg border border-rose-300/30 bg-rose-400/12 px-2 py-0.5 text-[10.5px] font-semibold text-rose-100 hover:bg-rose-400/22 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={2} />
                  <span>Retry</span>
                </button>
              </div>
            ) : (
              <>
                <PodMarkdown content={msg.text} sources={msg.research?.sources} />
                {msg.isStreaming && (
                  <span
                    aria-hidden="true"
                    className="ml-0.5 inline-block h-3 w-1.5 animate-pulse rounded-xs bg-cyan-300 align-middle"
                  />
                )}
                {msg.aborted && (
                  <p className="mt-1 text-[10px] text-amber-300/90">Generation stopped.</p>
                )}
                {msg.research && <SourcesDrawer research={msg.research} />}
              </>
            )}
          </div>
        )}

        {!isThinkingPlaceholder && (
          <div className="mt-0.5 flex items-center gap-2 px-1">
            <span className="text-[10px] text-zinc-500 tabular-nums">
              {isUser ? 'You' : 'Study Buddy'}
              {!isUser && msg.detectedLanguage && msg.detectedLanguage !== 'en'
                ? ` · ${msg.detectedLanguage === 'hi' ? 'हिन्दी' : 'Hinglish'}`
                : ''}{' '}
              · {formatMessageTime(msg.timestamp)}
            </span>

            {!isUser && !msg.isError && !msg.isStreaming && !msg.isNotice && (
              <div
                className={`inline-flex items-center gap-1 transition-opacity ${
                  isThisPlaying || isThisPaused
                    ? 'opacity-100'
                    : 'opacity-80 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                }`}
              >
                {isThisPlaying ? (
                  <>
                    <button
                      type="button"
                      onClick={onPauseVoice}
                      aria-label="Pause voice playback"
                      title="Pause speaking"
                      className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-cyan-300 hover:bg-cyan-500/15"
                    >
                      <Pause className="h-2.5 w-2.5" strokeWidth={2.1} />
                    </button>
                    <button
                      type="button"
                      onClick={onStopVoice}
                      aria-label="Stop voice playback"
                      title="Stop speaking"
                      className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/15"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" strokeWidth={2} />
                    </button>
                  </>
                ) : isThisPaused ? (
                  <>
                    <button
                      type="button"
                      onClick={onResumeVoice}
                      aria-label="Resume voice playback"
                      title="Resume speaking"
                      className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-cyan-300 hover:bg-cyan-500/15"
                    >
                      <Play className="h-2.5 w-2.5 fill-current" strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      onClick={onStopVoice}
                      aria-label="Stop voice playback"
                      title="Stop speaking"
                      className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/15"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" strokeWidth={2} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={voiceUnavailable}
                    onClick={() => onPlayVoice(msg.id, msg.text, msg.detectedLanguage)}
                    aria-label="Speak or replay response aloud"
                    title="Play / Replay voice"
                    className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-white/[0.08] hover:text-cyan-200 disabled:opacity-40"
                  >
                    <Volume2 className="h-2.5 w-2.5" strokeWidth={2} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onCopy(msg.id, msg.text)}
                  aria-label="Copy response"
                  title="Copy response"
                  className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
                >
                  {copied ? (
                    <Check className="h-2.5 w-2.5 text-emerald-400" strokeWidth={2.2} />
                  ) : (
                    <Copy className="h-2.5 w-2.5" strokeWidth={1.9} />
                  )}
                </button>

                {isLastAssistant && (
                  <button
                    type="button"
                    onClick={() => onRegenerate(currentRoute)}
                    aria-label="Regenerate response with fresh search"
                    title="Regenerate with fresh lookup"
                    className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
                  >
                    <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.9} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

export const PodChatInterface: React.FC<PodChatInterfaceProps> = ({ currentRoute }) => {
  const {
    messages,
    podMode,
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
    sendMessage,
    stopGenerating,
    regenerateLastResponse,
    retryMessage,
    newConversation,
    clearSessionChat,
  } = usePodState();

  const [draft, setDraft] = useState('');
  const [voiceDraftReady, setVoiceDraftReady] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [retryingVoice, setRetryingVoice] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isNearBottomRef = useRef(true);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceFromBottom < 56;
    isNearBottomRef.current = near;
    setShowScrollBottom(!near);
  };

  useEffect(() => {
    if (isNearBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior: isGenerating ? 'auto' : 'smooth', block: 'end' });
    }
  }, [messages, isGenerating]);

  const scrollToLatest = () => {
    isNearBottomRef.current = true;
    setShowScrollBottom(false);
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  useEffect(() => {
    if (!voiceAutoTranscript) return;
    const text = voiceAutoTranscript.text;
    consumeVoiceAutoTranscript();
    if (!text) return;
    setDraft((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    setVoiceDraftReady(true);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [voiceAutoTranscript, consumeVoiceAutoTranscript]);

  const handleCopy = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1500);
    } catch {
      // Clipboard may be unavailable in restricted iframe contexts.
    }
  }, []);

  const handleRetryMemo = useCallback(
    (id: string, route: NavRoute) => {
      void retryMessage(id, route);
    },
    [retryMessage]
  );

  const handlePlayMemo = useCallback(
    (id: string, text: string, lang?: PodDetectedLanguage) => {
      void playMessageVoice(id, text, lang);
    },
    [playMessageVoice]
  );

  const handleRegenerateMemo = useCallback(
    (route: NavRoute) => {
      void regenerateLastResponse(route);
    },
    [regenerateLastResponse]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isGenerating || mic.status === 'listening' || mic.status === 'transcribing') return;
    const cleaned = draft.trim();
    if (!cleaned) return;
    const origin = voiceDraftReady ? 'voice' : 'text';
    setDraft('');
    setVoiceDraftReady(false);
    setConfirmClear(false);
    setShowVoiceSettings(false);
    isNearBottomRef.current = true;
    void sendMessage(cleaned, currentRoute, origin);
    inputRef.current?.focus();
  };

  const handleMicToggle = async () => {
    setConfirmClear(false);
    if (mic.status === 'listening') {
      const transcript = await stopMicListening();
      if (transcript) {
        setDraft((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        setVoiceDraftReady(true);
        window.requestAnimationFrame(() => inputRef.current?.focus());
      }
      return;
    }
    if (mic.status === 'idle') {
      setVoiceDraftReady(false);
      await startMicListening();
    }
  };

  let lastAssistantId: string | null = null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'pod' && !messages[i].isNotice && !messages[i].isError) {
      lastAssistantId = messages[i].id;
      break;
    }
  }

  const activePlaybackMsg = playback.activeMessageId
    ? messages.find((m) => m.id === playback.activeMessageId) ?? null
    : null;
  const voiceErrorText = mic.errorMessage || playback.errorMessage;
  const voiceUnavailable = Boolean(
    health.checked &&
      health.voice &&
      !health.voice.ttsEnabled &&
      !playback.browserSpeechAvailable
  );
  const voiceStatusMeta = getVoiceStatusMeta(playback.statusMode);
  const serverFallbackProviders = health.voice?.status?.fallbackProviders ?? [];

  const handleRetryVoice = async () => {
    if (retryingVoice) return;
    setRetryingVoice(true);
    try {
      await retryVoiceConnection();
    } finally {
      setRetryingVoice(false);
    }
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Compact language + conversation controls */}
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <div
          className="inline-flex min-w-0 items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5"
          role="group"
          aria-label="Reply language preference"
        >
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = language === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguage(opt.id)}
                title={opt.title}
                aria-label={opt.title}
                aria-pressed={active}
                className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-cyan-500/22 text-cyan-200'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setConfirmClear(false);
            newConversation();
          }}
          title="Start a new conversation"
          aria-label="Start a new conversation"
          className="btn-press inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-cyan-400/35 hover:bg-white/[0.08] hover:text-white"
        >
          <MessageSquarePlus className="h-3 w-3" strokeWidth={1.85} />
          <span>New</span>
        </button>
      </div>

      {/* Compact single-row Research Mode selector */}
      <div
        className="mb-2 flex items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.07] bg-white/[0.025] p-0.5"
        role="group"
        aria-label="Live research mode"
      >
        <Globe className="ml-1 h-3 w-3 shrink-0 text-cyan-300/85" strokeWidth={1.8} />
        {RESEARCH_MODE_OPTIONS.map((opt) => {
          const active = researchMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setResearchMode(opt.id)}
              title={opt.title}
              aria-pressed={active}
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors ${
                active
                  ? 'bg-sky-500/24 text-sky-100'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Honest AI availability notice when server key is missing */}
      {health.checked && !health.aiConfigured && (
        <div className="mb-2 flex items-start gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] leading-snug text-amber-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
          <span>
            AI service key is not configured on the server. Set <code className="font-mono">GEMINI_API_KEY</code> in Secrets to enable replies and voice.
          </span>
        </div>
      )}

      {/* Compact 6-state Voice Status strip */}
      <div
        className={`mb-2 flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1 text-[10px] ${voiceStatusMeta.badgeCls}`}
        title={playback.statusExplanation}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${voiceStatusMeta.dotCls}`} aria-hidden="true" />
          <span className="font-semibold whitespace-nowrap">{voiceStatusMeta.label}</span>
          {playback.retryAfterSeconds > 0 &&
            (playback.statusMode === 'rate_limited' || playback.statusMode === 'daily_exhausted') && (
              <span className="font-mono text-[9.5px] opacity-85 whitespace-nowrap">
                · {formatRetryCountdown(playback.retryAfterSeconds)}
              </span>
            )}
          {playback.statusMode !== 'ready' && (
            <span className="truncate opacity-80 hidden sm:inline">
              · {playback.statusExplanation}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(playback.statusMode === 'rate_limited' || playback.statusMode === 'daily_exhausted') && (
            <>
              <button
                type="button"
                disabled={retryingVoice}
                onClick={() => void handleRetryVoice()}
                title="Check if voice quota is available again"
                className="btn-press inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.08] px-1.5 py-0.5 text-[9.5px] font-semibold hover:bg-white/[0.15] disabled:opacity-50"
              >
                <RotateCcw className={`h-2.5 w-2.5 ${retryingVoice ? 'animate-spin' : ''}`} strokeWidth={2} />
                <span>Retry</span>
              </button>
              {voicePrefs.autoSpeak && (
                <button
                  type="button"
                  onClick={() => setAutoSpeak(false)}
                  title="Switch to Text-Only Mode"
                  className="btn-press rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[9.5px] font-medium hover:bg-white/[0.12]"
                >
                  Text-Only
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {voiceErrorText && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[10.5px] leading-snug text-rose-100">
          <div className="flex items-start gap-1.5 min-w-0">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" strokeWidth={1.9} />
            <span>{voiceErrorText}</span>
          </div>
          <button
            type="button"
            onClick={clearVoiceErrors}
            aria-label="Dismiss voice notification"
            className="shrink-0 rounded p-0.5 text-rose-200/80 hover:bg-rose-400/20 hover:text-white"
          >
            <X className="h-3 w-3" strokeWidth={2} />
          </button>
        </div>
      )}

      {truncatedTurnsNotice > 0 && (
        <p className="mb-1.5 text-[10px] text-zinc-500">
          Keeping recent context fast ({truncatedTurnsNotice} older message{truncatedTurnsNotice === 1 ? '' : 's'} summarized).
        </p>
      )}

      {/* Scrollable conversation stream */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={`relative flex-1 space-y-2.5 overflow-y-auto pr-1 ${
          podMode === 'expanded' ? 'min-h-[190px]' : 'min-h-[115px]'
        }`}
        role="log"
        aria-live="polite"
        aria-label="Study Buddy conversation messages"
      >
        {messages.map((msg) => {
          const isLastAssistant = msg.id === lastAssistantId && !msg.isStreaming && !isGenerating;
          const isThisPlaying =
            playback.activeMessageId === msg.id &&
            (playback.status === 'playing' || playback.status === 'buffering');
          const isThisPaused =
            playback.activeMessageId === msg.id && playback.status === 'paused';

          return (
            <ChatMessageItem
              key={msg.id}
              msg={msg}
              isLastAssistant={isLastAssistant}
              isThisPlaying={isThisPlaying}
              isThisPaused={isThisPaused}
              isGenerating={isGenerating}
              voiceUnavailable={Boolean(voiceUnavailable)}
              copied={copiedId === msg.id}
              currentRoute={currentRoute}
              onRetry={handleRetryMemo}
              onPlayVoice={handlePlayMemo}
              onPauseVoice={pauseVoice}
              onStopVoice={stopVoice}
              onResumeVoice={resumeVoice}
              onCopy={handleCopy}
              onRegenerate={handleRegenerateMemo}
            />
          );
        })}
        <div ref={endRef} />
      </div>

      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToLatest}
          aria-label="Scroll to latest message"
          className="btn-press absolute right-2 bottom-[96px] inline-flex h-6 w-6 items-center justify-center rounded-full border border-cyan-400/35 bg-[#08111f]/95 text-cyan-200 shadow-lg hover:bg-cyan-500/20"
        >
          <ArrowDown className="h-3.5 w-3.5" strokeWidth={2.2} />
        </button>
      )}

      {/* Active playback bar (Pause / Resume / Stop / Replay) */}
      {playback.status !== 'idle' && (
        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 text-[10.5px] text-cyan-100">
          <div className="flex items-center gap-1.5 min-w-0">
            {playback.status === 'buffering' ? (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-cyan-300" strokeWidth={2.2} />
            ) : (
              <Volume2 className="h-3 w-3 shrink-0 text-cyan-300" strokeWidth={2} />
            )}
            <span className="truncate font-medium">
              {playback.status === 'buffering'
                ? 'Preparing voice…'
                : playback.status === 'paused'
                  ? `Paused · ${voicePrefs.voiceId}`
                  : `Speaking · ${voicePrefs.voiceId}`}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {playback.status === 'paused' ? (
              <button
                type="button"
                onClick={resumeVoice}
                aria-label="Resume voice playback"
                className="btn-press inline-flex items-center gap-1 rounded-md bg-cyan-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-400/32"
              >
                <Play className="h-2.5 w-2.5 fill-current" strokeWidth={2} />
                <span>Resume</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={pauseVoice}
                disabled={playback.status !== 'playing'}
                aria-label="Pause voice playback"
                className="btn-press inline-flex items-center gap-1 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100 hover:bg-white/[0.15] disabled:opacity-45"
              >
                <Pause className="h-2.5 w-2.5" strokeWidth={2} />
                <span>Pause</span>
              </button>
            )}

            {activePlaybackMsg && !activePlaybackMsg.isStreaming && (
              <button
                type="button"
                onClick={() =>
                  void playMessageVoice(
                    activePlaybackMsg.id,
                    activePlaybackMsg.text,
                    activePlaybackMsg.detectedLanguage
                  )
                }
                aria-label="Replay spoken message"
                title="Replay from start"
                className="btn-press inline-flex items-center gap-1 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200 hover:bg-white/[0.15]"
              >
                <RotateCcw className="h-2.5 w-2.5" strokeWidth={2} />
              </button>
            )}

            <button
              type="button"
              onClick={stopVoice}
              aria-label="Stop speaking"
              title="Stop speaking"
              className="btn-press inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/32"
            >
              <Square className="h-2.5 w-2.5 fill-current" strokeWidth={2} />
              <span>Stop</span>
            </button>
          </div>
        </div>
      )}

      {/* Compact dark glass Voice Settings popover */}
      {showVoiceSettings && (
        <div
          role="region"
          aria-label="Voice and audio settings"
          className="mt-1.5 space-y-2 rounded-xl border border-white/12 bg-[#0a1120]/98 p-2.5 text-[10.5px] shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-zinc-200">Natural Voice Settings</span>
            <button
              type="button"
              onClick={() => setShowVoiceSettings(false)}
              aria-label="Close voice settings"
              className="rounded p-0.5 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
            >
              <X className="h-3 w-3" strokeWidth={2} />
            </button>
          </div>

          <div>
            <p className="mb-1 text-[9.5px] uppercase tracking-wider text-zinc-400">Voice Provider</p>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'auto', label: 'Auto Failover', enabled: true },
                  { id: 'gemini', label: 'Gemini Neural', enabled: Boolean(health.aiConfigured) },
                  ...serverFallbackProviders.map((p) => ({
                    id: p.id as VoiceProviderChoice,
                    label: p.label,
                    enabled: p.configured,
                  })),
                  ...(playback.browserSpeechAvailable
                    ? [{ id: 'browser' as VoiceProviderChoice, label: 'Device Voice', enabled: true }]
                    : []),
                  { id: 'none', label: 'Text-Only', enabled: true },
                ] as ReadonlyArray<{ id: VoiceProviderChoice; label: string; enabled: boolean }>
              )
                .filter((opt) => opt.enabled)
                .map((opt) => {
                  const selected = voicePrefs.voiceProvider === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setVoiceProvider(opt.id)}
                      aria-pressed={selected}
                      className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        selected
                          ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                          : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
            </div>
            <p className="mt-1 text-[9.5px] leading-snug text-zinc-400">{playback.statusExplanation}</p>
          </div>

          <div>
            <p className="mb-1 text-[9.5px] uppercase tracking-wider text-zinc-400">Voice</p>
            <div className="flex flex-wrap gap-1">
              {voiceCatalog.map((v) => {
                const selected = voicePrefs.voiceId === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVoiceId(v.id)}
                    title={v.tone}
                    aria-pressed={selected}
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      selected
                        ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                        : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200'
                    }`}
                  >
                    {v.label} · {v.gender === 'male' ? 'M' : 'F'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-300">
                <span>Speed</span>
                <span className="font-mono text-cyan-300 tabular-nums">
                  {voicePrefs.speechRate.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.85}
                max={1.35}
                step={0.05}
                value={voicePrefs.speechRate}
                onChange={(e) => setSpeechRate(Number(e.target.value))}
                aria-label="Speaking speed"
                className="h-1.5 w-full cursor-pointer accent-cyan-400"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-300">
                <span>Volume</span>
                <span className="font-mono text-cyan-300 tabular-nums">
                  {Math.round(voicePrefs.speechVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={voicePrefs.speechVolume}
                onChange={(e) => setSpeechVolume(Number(e.target.value))}
                aria-label="Speaking volume"
                className="h-1.5 w-full cursor-pointer accent-cyan-400"
              />
            </label>
          </div>
        </div>
      )}

      {/* Real Voice & Microphone controls + inline Clear confirmation */}
      <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-white/[0.07] pt-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {mic.status === 'listening' ? (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleMicToggle()}
                aria-label="Stop microphone and transcribe speech"
                title="Stop listening and fill input"
                className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-teal-400/50 bg-teal-500/20 px-2 py-1 text-[10.5px] font-semibold text-teal-100 hover:bg-teal-500/30"
              >
                <MicPulseDot />
                <span>Stop Mic</span>
              </button>
              <button
                type="button"
                onClick={cancelMicListening}
                aria-label="Cancel voice recording"
                title="Cancel recording"
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-100"
              >
                <X className="h-3 w-3" strokeWidth={2} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={mic.status === 'requesting' || mic.status === 'transcribing' || Boolean(voiceUnavailable)}
              onClick={() => void handleMicToggle()}
              title="Click to ask using your microphone (explicit user-initiated capture)"
              aria-label="Start microphone voice input"
              className="btn-press inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10.5px] font-medium text-zinc-200 hover:border-teal-400/45 hover:bg-teal-500/12 hover:text-teal-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mic.status === 'requesting' || mic.status === 'transcribing' ? (
                <Loader2 className="h-3 w-3 animate-spin text-teal-300" strokeWidth={2} />
              ) : (
                <Mic className="h-3 w-3 text-teal-300" strokeWidth={1.9} />
              )}
              <span>
                {mic.status === 'requesting'
                  ? 'Mic…'
                  : mic.status === 'transcribing'
                    ? 'Transcribing…'
                    : 'Mic'}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={Boolean(voiceUnavailable)}
            onClick={() => setAutoSpeak(!voicePrefs.autoSpeak)}
            aria-pressed={voicePrefs.autoSpeak}
            aria-label={voicePrefs.autoSpeak ? 'Disable automatic voice output' : 'Enable automatic voice output'}
            title={
              voicePrefs.autoSpeak
                ? 'Auto-speak ON · Click to mute automatic responses'
                : 'Auto-speak OFF · Click to speak replies automatically'
            }
            className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors disabled:opacity-50 ${
              voicePrefs.autoSpeak
                ? 'border-cyan-400/40 bg-cyan-500/16 text-cyan-100 hover:bg-cyan-500/25'
                : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200'
            }`}
          >
            {voicePrefs.autoSpeak ? (
              <Volume2 className="h-3 w-3 text-cyan-300" strokeWidth={1.9} />
            ) : (
              <VolumeX className="h-3 w-3" strokeWidth={1.9} />
            )}
            <span>{voicePrefs.autoSpeak ? 'Voice On' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowVoiceSettings((v) => !v)}
            aria-expanded={showVoiceSettings}
            aria-label="Toggle voice speed, volume, and voice selection settings"
            title="Voice settings (voice, speed, volume)"
            className={`btn-press inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg border transition-colors ${
              showVoiceSettings
                ? 'border-cyan-400/45 bg-cyan-500/18 text-cyan-100'
                : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" strokeWidth={1.9} />
          </button>
        </div>

        {confirmClear ? (
          <div className="inline-flex items-center gap-1 text-[10px]">
            <span className="text-zinc-400">Clear?</span>
            <button
              type="button"
              onClick={() => {
                setConfirmClear(false);
                clearSessionChat();
              }}
              className="rounded px-1.5 py-0.5 font-semibold text-rose-300 hover:bg-rose-500/18"
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="rounded px-1.5 py-0.5 font-medium text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200"
            >
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            title="Clear session conversation"
            aria-label="Clear session conversation"
            className="btn-press inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            <Trash2 className="h-3 w-3" strokeWidth={1.8} />
            <span>Clear</span>
          </button>
        )}
      </div>

      {voiceDraftReady && draft.trim() && (
        <div className="mt-1.5 flex items-center justify-between gap-2 px-0.5 text-[10px] text-teal-300/90">
          <span>
            Voice recognized
            {mic.lastDetectedLanguage
              ? ` (${
                  mic.lastDetectedLanguage === 'hi'
                    ? 'हिंदी'
                    : mic.lastDetectedLanguage === 'hinglish'
                      ? 'Hinglish'
                      : 'English'
                })`
              : ''}
            {' '}· edit before sending
          </span>
          <button
            type="button"
            onClick={() => {
              setDraft('');
              setVoiceDraftReady(false);
            }}
            className="text-zinc-400 hover:text-zinc-200"
          >
            Discard
          </button>
        </div>
      )}

      {/* Message input + Send / Stop button */}
      <form onSubmit={handleSubmit} className="mt-2 flex items-center gap-2">
        <label htmlFor="pod-ai-message-input" className="sr-only">
          Ask Study Buddy AI or search live web
        </label>
        <input
          ref={inputRef}
          id="pod-ai-message-input"
          type="text"
          value={draft}
          onChange={(e) => {
            const next = e.target.value;
            setDraft(next);
            if (!next.trim()) setVoiceDraftReady(false);
          }}
          placeholder={
            mic.status === 'listening'
              ? 'Listening… click Stop Mic when finished'
              : mic.status === 'transcribing'
                ? 'Transcribing your voice…'
                : 'Ask or speak (English / हिंदी / Hinglish)…'
          }
          autoComplete="off"
          maxLength={4000}
          className={POD_CLASSES.chatInput}
        />
        {isGenerating ? (
          <button
            type="button"
            onClick={stopGenerating}
            aria-label="Stop generating response"
            title="Stop generating"
            className="btn-press inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/20 text-rose-100 transition-colors hover:bg-rose-500/32 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400"
          >
            <Square className="h-3.5 w-3.5 fill-current" strokeWidth={2} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!draft.trim() || mic.status === 'listening' || mic.status === 'transcribing'}
            aria-label="Send message to Study Buddy"
            className="btn-press inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl bg-cyan-400 text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-zinc-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          >
            <SendHorizontal className="h-4 w-4" strokeWidth={2} />
          </button>
        )}
      </form>
    </div>
  );
};
