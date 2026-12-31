import React, { Component, useMemo } from 'react';
import { usePomodoro } from '../../context/PomodoroContext';
import { formatClockSeconds } from '../../lib/dateUtils';
import { getSubjectColor } from '../../lib/subjectTheme';
import type { NavRoute, Subject } from '../../types/study';
import { POD_STATE_META, type PodFocusBridge } from './PodAnimation';
import { PodAssistantPanel } from './PodAssistantPanel';
import { PodFaceLive } from './PodFace';
import { PodStateProvider, usePodState } from './PodStateManager';
import { POD_CLASSES } from './PodStyles';

interface DigitalPodProps {
  currentRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  reducedMotion?: boolean;
  subjects?: Subject[];
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class PodErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

const DigitalPodShell: React.FC<{
  currentRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
}> = ({ currentRoute, onNavigate }) => {
  const { podState, isOpen, reducedMotion, focusBridge, openPanel } = usePodState();
  const meta = POD_STATE_META[podState];
  const isFocusing = focusBridge?.status === 'running' && focusBridge.isStudyPhase;

  if (isOpen) {
    return <PodAssistantPanel currentRoute={currentRoute} onNavigate={onNavigate} />;
  }

  return (
    <div className="pod-trigger-enter fixed right-4 bottom-4 z-30 flex items-center gap-2 sm:right-5 sm:bottom-5">
      {isFocusing && currentRoute !== 'focus' && focusBridge && (
        <button
          type="button"
          onClick={() => onNavigate('focus')}
          aria-label={`Return to active focus session: ${focusBridge.subjectName} ${focusBridge.remainingLabel}`}
          className="btn-press hidden items-center gap-2 rounded-xl border border-white/14 bg-[#070b14]/92 px-3 py-2 text-xs text-zinc-100 shadow-lg backdrop-blur-xl hover:border-cyan-400/45 sm:inline-flex"
        >
          <span className="max-w-[110px] truncate font-medium">{focusBridge.subjectName}</span>
          <span className="font-mono font-semibold text-cyan-300 tabular-nums">
            {focusBridge.remainingLabel}
          </span>
        </button>
      )}

      <button
        type="button"
        onClick={() => openPanel('assistant')}
        aria-label={`Open Study Buddy AI Digital Pod (${meta.label})`}
        aria-expanded={false}
        aria-haspopup="dialog"
        title={`Study Buddy · ${meta.label}`}
        className={POD_CLASSES.triggerButton}
      >
        <PodFaceLive
          state={podState}
          size="compact"
          reducedMotion={reducedMotion}
          focusActive={isFocusing}
          focusProgress={focusBridge?.progress ?? 0}
          focusAccentColor={focusBridge?.subjectColor}
        />

        {/* Hover label on desktop */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-full mr-2.5 hidden whitespace-nowrap rounded-xl border border-white/12 bg-[#070b14]/95 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:opacity-100 sm:block"
        >
          Study Buddy · {meta.label}
        </span>
      </button>
    </div>
  );
};

export const DigitalPod: React.FC<DigitalPodProps> = ({
  currentRoute,
  onNavigate,
  reducedMotion = false,
  subjects = [],
}) => {
  const { timer, remainingMs, elapsedActiveMs, lastCompletedSummary, isFocusFullscreen } =
    usePomodoro();

  const focusBridge = useMemo<PodFocusBridge>(() => {
    const isStopwatch = timer.mode === 'stopwatch';
    const isStudyPhase = timer.mode !== 'pomodoro' || timer.phase === 'focus';
    const subj = subjects.find((s) => s.id === timer.lockedSubjectId);
    const progress = isStopwatch
      ? (elapsedActiveMs % 60000) / 60000
      : timer.targetDurationMs > 0
        ? Math.min(1, Math.max(0, elapsedActiveMs / timer.targetDurationMs))
        : 0;
    const displaySecs = isStopwatch
      ? Math.floor(elapsedActiveMs / 1000)
      : Math.ceil(remainingMs / 1000);

    return {
      status: timer.status,
      isStudyPhase,
      subjectName: subj?.shortName ?? 'Study Session',
      subjectColor: getSubjectColor(subj, timer.lockedSubjectId),
      chapterName: lastCompletedSummary?.chapterName ?? '',
      progress,
      remainingLabel: formatClockSeconds(displaySecs),
      activeSecondsElapsed: Math.floor(elapsedActiveMs / 1000),
      completedSummaryId: lastCompletedSummary?.id ?? null,
      completedDurationLabel: lastCompletedSummary
        ? formatClockSeconds(lastCompletedSummary.durationSeconds)
        : null,
    };
  }, [timer, remainingMs, elapsedActiveMs, lastCompletedSummary, subjects]);

  if (isFocusFullscreen) {
    return null;
  }

  return (
    <PodErrorBoundary>
      <PodStateProvider reducedMotionSetting={reducedMotion} focusBridge={focusBridge}>
        <DigitalPodShell currentRoute={currentRoute} onNavigate={onNavigate} />
      </PodStateProvider>
    </PodErrorBoundary>
  );
};

export default DigitalPod;
