import type { NavRoute } from '../../types/study';
import type { PodPendingAction } from '../../lib/podActions';
import type { PodResearchInfo, PodResearchProgress } from './podAiClient';

export type PodState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'happy'
  | 'encouraging'
  | 'alert'
  | 'sleeping';

export type PodMode = 'compact' | 'assistant' | 'expanded';

export interface PodFocusBridge {
  status: 'idle' | 'running' | 'paused';
  isStudyPhase: boolean;
  subjectName: string;
  subjectColor: string;
  chapterName: string;
  progress: number;
  remainingLabel: string;
  activeSecondsElapsed: number;
  completedSummaryId: string | null;
  completedDurationLabel: string | null;
}

export const POD_STATES: readonly PodState[] = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'happy',
  'encouraging',
  'alert',
  'sleeping',
] as const;

export interface PodStateMeta {
  id: PodState;
  label: string;
  shortLabel: string;
  description: string;
  ariaStatus: string;
  eyeColor: string;
  irisSecondary: string;
  glowColor: string;
  accentHex: string;
  badgeClass: string;
  dotClass: string;
  bodyAnimClass: string;
  haloColor: string;
}

export const POD_STATE_META: Record<PodState, PodStateMeta> = {
  idle: {
    id: 'idle',
    label: 'Idle',
    shortLabel: 'Idle',
    description: 'Calm and ready beside your workspace.',
    ariaStatus: 'Study Buddy is idle and ready.',
    eyeColor: '#38BDF8',
    irisSecondary: '#2563EB',
    glowColor: 'rgba(56, 189, 248, 0.48)',
    accentHex: '#38BDF8',
    badgeClass: 'border-sky-400/30 bg-sky-500/12 text-sky-300',
    dotClass: 'bg-sky-400',
    bodyAnimClass: 'pod-body-idle',
    haloColor: '#0EA5E9',
  },
  listening: {
    id: 'listening',
    label: 'Listening',
    shortLabel: 'Listen',
    description: 'Actively listening to your voice or study focus session.',
    ariaStatus: 'Study Buddy is listening.',
    eyeColor: '#2DD4BF',
    irisSecondary: '#0284C7',
    glowColor: 'rgba(45, 212, 191, 0.52)',
    accentHex: '#2DD4BF',
    badgeClass: 'border-teal-400/30 bg-teal-500/12 text-teal-300',
    dotClass: 'bg-teal-400',
    bodyAnimClass: 'pod-body-listening',
    haloColor: '#14B8A6',
  },
  thinking: {
    id: 'thinking',
    label: 'Thinking',
    shortLabel: 'Think',
    description: 'Reasoning through your question with the AI brain.',
    ariaStatus: 'Study Buddy is thinking.',
    eyeColor: '#A78BFA',
    irisSecondary: '#6366F1',
    glowColor: 'rgba(167, 139, 250, 0.52)',
    accentHex: '#A78BFA',
    badgeClass: 'border-violet-400/30 bg-violet-500/12 text-violet-300',
    dotClass: 'bg-violet-400',
    bodyAnimClass: 'pod-body-thinking',
    haloColor: '#8B5CF6',
  },
  speaking: {
    id: 'speaking',
    label: 'Speaking',
    shortLabel: 'Speak',
    description: 'Responding aloud in a natural conversational voice.',
    ariaStatus: 'Study Buddy is speaking.',
    eyeColor: '#60A5FA',
    irisSecondary: '#38BDF8',
    glowColor: 'rgba(96, 165, 250, 0.54)',
    accentHex: '#60A5FA',
    badgeClass: 'border-blue-400/30 bg-blue-500/12 text-blue-300',
    dotClass: 'bg-blue-400',
    bodyAnimClass: 'pod-body-speaking',
    haloColor: '#3B82F6',
  },
  happy: {
    id: 'happy',
    label: 'Happy',
    shortLabel: 'Happy',
    description: 'Celebrating progress across STUDY OS 2027.',
    ariaStatus: 'Study Buddy looks happy.',
    eyeColor: '#34D399',
    irisSecondary: '#0EA5E9',
    glowColor: 'rgba(52, 211, 153, 0.54)',
    accentHex: '#34D399',
    badgeClass: 'border-emerald-400/30 bg-emerald-500/12 text-emerald-300',
    dotClass: 'bg-emerald-400',
    bodyAnimClass: 'pod-body-happy',
    haloColor: '#10B981',
  },
  encouraging: {
    id: 'encouraging',
    label: 'Encouraging',
    shortLabel: 'Boost',
    description: 'Steady encouragement for your next focus session.',
    ariaStatus: 'Study Buddy is encouraging you.',
    eyeColor: '#FBBF24',
    irisSecondary: '#38BDF8',
    glowColor: 'rgba(251, 191, 36, 0.5)',
    accentHex: '#FBBF24',
    badgeClass: 'border-amber-400/30 bg-amber-500/12 text-amber-300',
    dotClass: 'bg-amber-400',
    bodyAnimClass: 'pod-body-encouraging',
    haloColor: '#F59E0B',
  },
  alert: {
    id: 'alert',
    label: 'Alert',
    shortLabel: 'Alert',
    description: 'Focused attention cue for reminders or deadlines.',
    ariaStatus: 'Study Buddy is showing an alert expression.',
    eyeColor: '#FB7185',
    irisSecondary: '#F59E0B',
    glowColor: 'rgba(251, 113, 133, 0.54)',
    accentHex: '#FB7185',
    badgeClass: 'border-rose-400/30 bg-rose-500/12 text-rose-300',
    dotClass: 'bg-rose-400',
    bodyAnimClass: 'pod-body-alert',
    haloColor: '#F43F5E',
  },
  sleeping: {
    id: 'sleeping',
    label: 'Sleeping',
    shortLabel: 'Sleep',
    description: 'Resting quietly after idle time. Click to wake up.',
    ariaStatus: 'Study Buddy is sleeping.',
    eyeColor: '#818CF8',
    irisSecondary: '#4F46E5',
    glowColor: 'rgba(129, 140, 248, 0.34)',
    accentHex: '#818CF8',
    badgeClass: 'border-indigo-400/30 bg-indigo-500/12 text-indigo-300',
    dotClass: 'bg-indigo-400',
    bodyAnimClass: 'pod-body-sleeping',
    haloColor: '#6366F1',
  },
};

export interface PodQuickActionDef {
  route: NavRoute;
  label: string;
  shortDesc: string;
  accentHex: string;
}

/**
 * Verified STUDY OS 2027 routes from PRIMARY_NAV in src/App.tsx.
 */
export const POD_QUICK_ACTIONS: readonly PodQuickActionDef[] = [
  { route: 'focus', label: 'Concentration', shortDesc: 'Studio', accentHex: '#22D3EE' },
  { route: 'dashboard', label: 'Dashboard', shortDesc: 'Overview', accentHex: '#38BDF8' },
  { route: 'planner', label: 'Study Planner', shortDesc: 'Schedule', accentHex: '#6366F1' },
  { route: 'subjects', label: 'Subjects', shortDesc: 'Chapters', accentHex: '#315EEA' },
  { route: 'revisions', label: 'Revisions', shortDesc: 'Queue', accentHex: '#F59E0B' },
  { route: 'questions', label: 'Question Bank', shortDesc: 'Practice', accentHex: '#0EA5E9' },
  { route: 'notebooks', label: 'Digital Notes', shortDesc: 'Notebooks', accentHex: '#A78BFA' },
  { route: 'mock_tests', label: 'Mock Tests', shortDesc: 'Exams', accentHex: '#F43F5E' },
  { route: 'knowledge', label: 'Knowledge', shortDesc: 'Centre', accentHex: '#14B8A6' },
] as const;

export interface PodChatMessage {
  id: string;
  role: 'pod' | 'user';
  text: string;
  timestamp: number;
  isNotice?: boolean;
  isStreaming?: boolean;
  isError?: boolean;
  errorCode?: string;
  aborted?: boolean;
  model?: string;
  detectedLanguage?: 'en' | 'hi' | 'hinglish';
  researchProgress?: PodResearchProgress;
  research?: PodResearchInfo;
  pendingAction?: PodPendingAction;
}

export const POD_IDLE_SLEEP_MS = 75_000;

export function createWelcomeMessage(): PodChatMessage {
  return {
    id: 'pod-welcome',
    role: 'pod',
    text: "Hi, I'm **Study Buddy**. Speak with the mic or type in **English**, **हिन्दी**, or **Hinglish** — I reason on your study topics, search live web & official sources with verified citations when needed, and reply in a natural conversational voice.",
    timestamp: Date.now(),
    isNotice: true,
  };
}

/**
 * Deterministic local Phase 1 / 1.5 reply builder — zero API or network calls.
 * Always honest that AI reasoning & voice are reserved for later phases.
 */
export function buildPhase1LocalReply(rawInput: string): {
  reply: string;
  nextState: PodState;
} {
  const input = rawInput.trim().toLowerCase();

  if (/^(hi|hello|hey|namaste|good morning|good evening|good afternoon)\b/.test(input)) {
    return {
      reply:
        "Hey! Ready beside you in Phase 1.5 mode. No live AI is connected yet, though I reflect your real Concentration Studio sessions and help you jump straight to study modules.",
      nextState: 'happy',
    };
  }

  if (/\b(thank|thanks|awesome|cool|nice|great|cute|love)\b/.test(input)) {
    return {
      reply:
        'Glad you like the redesigned Study Buddy pod! My full AI brain and voice connection are scheduled for later phases.',
      nextState: 'happy',
    };
  }

  if (/\b(tired|stress\w*|overwhelm\w*|stuck|hard|sad|anxious|scared|fail\w*)\b/.test(input)) {
    return {
      reply:
        'One calm block at a time helps. Open Concentration Studio from Shortcuts to set a short session with your favourite atmosphere. (Live AI coaching arrives in a later phase.)',
      nextState: 'encouraging',
    };
  }

  if (/\b(sleep|nap|goodnight|bye|rest)\b/.test(input)) {
    return {
      reply: 'Going quiet for now. Click my launcher whenever you want to wake me back up.',
      nextState: 'sleeping',
    };
  }

  if (/\b(alert|warn|urgent|deadline|exam)\b/.test(input)) {
    return {
      reply:
        'Heads up — you can review upcoming mock tests or your revision queue from the Shortcuts tab. (Live AI reminders arrive in a later phase.)',
      nextState: 'alert',
    };
  }

  return {
    reply:
      'Received locally! Phase 1.5 is the redesigned Digital Pod & Concentration Studio only — no external AI, memory, or voice is connected yet. Try previewing my 8 states or opening Concentration Studio.',
    nextState: 'speaking',
  };
}
