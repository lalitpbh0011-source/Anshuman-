import type { NavRoute } from '../types/study';
import type { PodResearchMode } from '../components/pod/podAiClient';
import type { PodPanelTab } from '../components/pod/PodStateManager';

export interface ActiveWorkspaceItem {
  kind:
    | 'subject'
    | 'chapter'
    | 'question'
    | 'mock_test'
    | 'note'
    | 'mistake'
    | 'planner_day'
    | 'revision'
    | 'analytics'
    | 'focus';
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterName?: string;
  title?: string;
  topic?: string;
  snippet?: string;
  statusLabel?: string;
  revealAnswerRequested?: boolean;
  updatedAt: number;
}

export interface PodAskDispatch {
  id: number;
  prompt: string;
  teacherMode?: boolean;
  researchMode?: PodResearchMode;
  autoSend?: boolean;
  openTab?: PodPanelTab;
  activeItemOverride?: Omit<ActiveWorkspaceItem, 'updatedAt'>;
}

export interface PodTabDispatch {
  id: number;
  tab: PodPanelTab;
}

let activeItem: ActiveWorkspaceItem | null = null;
let dispatchCounter = 1;

const itemListeners = new Set<(item: ActiveWorkspaceItem | null) => void>();
const askListeners = new Set<(req: PodAskDispatch) => void>();
const tabListeners = new Set<(req: PodTabDispatch) => void>();

export function setPodActiveItem(
  item: Omit<ActiveWorkspaceItem, 'updatedAt'> | null
): void {
  activeItem = item ? { ...item, updatedAt: Date.now() } : null;
  for (const listener of itemListeners) {
    listener(activeItem);
  }
}

export function getPodActiveItem(): ActiveWorkspaceItem | null {
  return activeItem;
}

export function subscribePodActiveItem(
  listener: (item: ActiveWorkspaceItem | null) => void
): () => void {
  itemListeners.add(listener);
  return () => {
    itemListeners.delete(listener);
  };
}

export function requestPodAsk(params: {
  prompt: string;
  teacherMode?: boolean;
  researchMode?: PodResearchMode;
  autoSend?: boolean;
  openTab?: PodPanelTab;
  activeItemOverride?: Omit<ActiveWorkspaceItem, 'updatedAt'>;
}): void {
  if (params.activeItemOverride) {
    setPodActiveItem(params.activeItemOverride);
  }
  const req: PodAskDispatch = {
    id: dispatchCounter++,
    prompt: params.prompt,
    teacherMode: params.teacherMode,
    researchMode: params.researchMode,
    autoSend: params.autoSend ?? true,
    openTab: params.openTab ?? 'chat',
    activeItemOverride: params.activeItemOverride,
  };
  for (const listener of askListeners) {
    listener(req);
  }
}

export function subscribePodAsk(listener: (req: PodAskDispatch) => void): () => void {
  askListeners.add(listener);
  return () => {
    askListeners.delete(listener);
  };
}

export function requestPodOpenTab(tab: PodPanelTab): void {
  const req: PodTabDispatch = {
    id: dispatchCounter++,
    tab,
  };
  for (const listener of tabListeners) {
    listener(req);
  }
}

export function subscribePodOpenTab(listener: (req: PodTabDispatch) => void): () => void {
  tabListeners.add(listener);
  return () => {
    tabListeners.delete(listener);
  };
}

export function formatRouteDisplayName(route: NavRoute): string {
  const map: Record<NavRoute, string> = {
    dashboard: 'Dashboard',
    profile: 'Profile',
    focus: 'Concentration Studio',
    planner: 'Study Planner',
    subjects: 'Subjects & Chapters',
    history: 'Study History',
    analytics: 'Analytics',
    revisions: 'Revision Centre',
    exams: 'Exam Countdown',
    arena: 'Study Arena',
    mock_tests: 'Mock Tests',
    notebooks: 'Digital Notes',
    mistakes: 'Mistake Tracker',
    questions: 'Question Bank',
    knowledge: 'Knowledge Centre',
    journal: 'Study Journal',
    resources: 'Resources',
    goals: 'Goals',
    settings: 'Settings',
    assistant: 'AI Study Assistant',
  };
  return map[route] ?? route;
}
