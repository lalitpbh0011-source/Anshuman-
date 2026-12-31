import React, { useEffect } from 'react';
import {
  ArrowUpRight,
  Compass,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import type { NavRoute } from '../../types/study';
import { POD_STATE_META, POD_STATES } from './PodAnimation';
import { PodChatInterface } from './PodChatInterface';
import { PodFaceLive } from './PodFace';
import { PodIntelligenceTab } from './PodIntelligenceTab';
import { PodQuickActions } from './PodQuickActions';
import { usePodState } from './PodStateManager';
import { POD_CLASSES } from './PodStyles';

interface PodAssistantPanelProps {
  currentRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
}

export const PodAssistantPanel: React.FC<PodAssistantPanelProps> = ({
  currentRoute,
  onNavigate,
}) => {
  const {
    podState,
    podMode,
    activeTab,
    reducedMotion,
    focusBridge,
    setActiveTab,
    setPodMode,
    selectState,
    closePanel,
    reactBriefly,
  } = usePodState();

  const meta = POD_STATE_META[podState];
  const isExpanded = podMode === 'expanded';
  const isFocusing = focusBridge?.status === 'running' && focusBridge.isStudyPhase;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      closePanel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closePanel]);

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Study Buddy AI Digital Pod"
      className={isExpanded ? POD_CLASSES.panelExpanded : POD_CLASSES.panelAssistant}
    >
      {/* Clean sleek header */}
      <div className={POD_CLASSES.headerBar}>
        <div className="min-w-0">
          <h2 className="font-display truncate text-xs font-bold tracking-wide text-zinc-50">
            Study Buddy
          </h2>
          <p className="truncate text-[10.5px] text-zinc-400">
            {meta.label} · {isExpanded ? 'Expanded view' : 'Assistant view'}
          </p>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setPodMode(isExpanded ? 'assistant' : 'expanded')}
            aria-label={isExpanded ? 'Switch to assistant view' : 'Switch to expanded view'}
            title={isExpanded ? 'Assistant size' : 'Expand pod'}
            className={POD_CLASSES.iconBtn}
          >
            {isExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.9} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.9} />
            )}
          </button>
          <button
            type="button"
            onClick={closePanel}
            aria-label="Minimize to compact launcher"
            title="Compact mode"
            className={POD_CLASSES.iconBtn}
          >
            <Minus className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={closePanel}
            aria-label="Close Study Buddy panel"
            title="Close"
            className={POD_CLASSES.iconBtn}
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>
      </div>

      {/* Sculpted Character Stage */}
      <div
        className={POD_CLASSES.stageCard}
        style={{
          background: `radial-gradient(circle at 50% 35%, ${meta.accentHex}1F 0%, rgba(7,11,20,0.4) 72%)`,
        }}
      >
        <div
          className={`flex w-full items-center ${
            isExpanded ? 'flex-col justify-center gap-1' : 'justify-between gap-3 px-1'
          }`}
        >
          <button
            type="button"
            onClick={() => reactBriefly(podState === 'sleeping' ? 'happy' : 'encouraging', 1800)}
            aria-label={`Study Buddy expression: ${meta.label}. Click to interact.`}
            className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400"
          >
            <PodFaceLive
              state={podState}
              size={isExpanded ? 'hero' : 'assistant'}
              reducedMotion={reducedMotion}
              focusActive={isFocusing}
              focusProgress={focusBridge?.progress ?? 0}
              focusAccentColor={focusBridge?.subjectColor}
            />
          </button>

          <div className={isExpanded ? 'text-center' : 'min-w-0 flex-1 text-left'} aria-live="polite">
            <p className="font-display text-xs font-semibold text-zinc-100">{meta.label}</p>
            <p className={`mt-0.5 text-[10.5px] leading-snug text-zinc-400 ${isExpanded ? 'max-w-[300px]' : ''}`}>
              {meta.description}
            </p>
            {focusBridge && (focusBridge.status === 'running' || focusBridge.status === 'paused') && (
              <button
                type="button"
                onClick={() => onNavigate('focus')}
                className="btn-press mt-2 inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-medium text-zinc-100 hover:bg-white/[0.12]"
              >
                <Timer className="h-3 w-3 text-cyan-300" strokeWidth={1.85} />
                <span className="truncate max-w-[120px]">{focusBridge.subjectName}</span>
                <span className="font-mono text-cyan-300 tabular-nums">{focusBridge.remainingLabel}</span>
                <ArrowUpRight className="h-3 w-3 text-zinc-400" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>

        {/* Interactive 8-State Expression Switcher */}
        <div
          className="mt-2.5 grid w-full grid-cols-4 gap-1"
          role="group"
          aria-label="Preview Study Buddy expressions"
        >
          {POD_STATES.map((st) => {
            const stMeta = POD_STATE_META[st];
            const active = podState === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => selectState(st)}
                aria-pressed={active}
                className={`btn-press inline-flex items-center justify-center rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                  active
                    ? stMeta.badgeClass
                    : 'border-white/[0.07] bg-white/[0.025] text-zinc-400 hover:border-white/16 hover:bg-white/[0.06] hover:text-zinc-200'
                }`}
              >
                {stMeta.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode Tabs: Chat vs Shortcuts vs Intelligence */}
      <div className="grid grid-cols-3 gap-1 border-b border-white/[0.07] bg-white/[0.015] p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          aria-pressed={activeTab === 'chat'}
          className={`btn-press inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
            activeTab === 'chat'
              ? 'bg-white/[0.11] text-white'
              : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.85} />
          <span>Chat</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('shortcuts')}
          aria-pressed={activeTab === 'shortcuts'}
          className={`btn-press inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
            activeTab === 'shortcuts'
              ? 'bg-white/[0.11] text-white'
              : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
          }`}
        >
          <Compass className="h-3.5 w-3.5" strokeWidth={1.85} />
          <span>Shortcuts</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('intelligence')}
          aria-pressed={activeTab === 'intelligence'}
          className={`btn-press inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
            activeTab === 'intelligence'
              ? 'bg-white/[0.11] text-white'
              : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-cyan-400" strokeWidth={1.85} />
          <span>Intel Hub</span>
        </button>
      </div>

      {/* Active Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3.5">
        {activeTab === 'chat' ? (
          <PodChatInterface currentRoute={currentRoute} />
        ) : activeTab === 'shortcuts' ? (
          <PodQuickActions
            currentRoute={currentRoute}
            onNavigate={onNavigate}
            onActionTriggered={() => reactBriefly('happy', 1500)}
          />
        ) : (
          <PodIntelligenceTab
            currentRoute={currentRoute}
            onNavigate={onNavigate}
            onActionDone={() => reactBriefly('happy', 1500)}
          />
        )}
      </div>
    </div>
  );
};
