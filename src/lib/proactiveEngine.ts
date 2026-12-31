import type { NavRoute } from '../types/study';
import type { PodFocusBridge } from '../components/pod/PodAnimation';
import type { StudyAnalysisReport } from './studyIntelligence';
import { timeToMinutes } from './planningEngine';

export type ProactiveFrequency = 'low' | 'balanced' | 'active';

export interface ProactivePrefs {
  enabled: boolean;
  frequency: ProactiveFrequency;
  quietHoursEnabled: boolean;
  quietStart: string; // HH:MM
  quietEnd: string;   // HH:MM
  sessionCoachEnabled: boolean;
}

export interface ProactiveInsightCard {
  id: string;
  kind: 'revision_due' | 'weak_topic' | 'mistake_hotspot' | 'unfinished_tasks' | 'exam_prep' | 'focus_coach';
  title: string;
  message: string;
  why: string;
  ctaLabel: string;
  actionType: 'navigate' | 'ask_pod';
  targetRoute?: NavRoute;
  askPrompt?: string;
}

const PROACTIVE_PREFS_KEY = 'study_os_2027_proactive_prefs';
const PROACTIVE_STATE_KEY = 'study_os_2027_proactive_state';

interface ProactiveCooldownState {
  dismissedIds: Record<string, number>; // id -> timestamp
  snoozedUntil: number;
  lastShownAt: number;
}

export const DEFAULT_PROACTIVE_PREFS: ProactivePrefs = {
  enabled: true,
  frequency: 'balanced',
  quietHoursEnabled: true,
  quietStart: '22:00',
  quietEnd: '07:00',
  sessionCoachEnabled: true,
};

export function loadProactivePrefs(): ProactivePrefs {
  if (typeof window === 'undefined') return DEFAULT_PROACTIVE_PREFS;
  try {
    const raw = window.localStorage.getItem(PROACTIVE_PREFS_KEY);
    if (!raw) return DEFAULT_PROACTIVE_PREFS;
    const parsed = JSON.parse(raw) as Partial<ProactivePrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PROACTIVE_PREFS.enabled,
      frequency:
        parsed.frequency === 'low' || parsed.frequency === 'balanced' || parsed.frequency === 'active'
          ? parsed.frequency
          : DEFAULT_PROACTIVE_PREFS.frequency,
      quietHoursEnabled:
        typeof parsed.quietHoursEnabled === 'boolean'
          ? parsed.quietHoursEnabled
          : DEFAULT_PROACTIVE_PREFS.quietHoursEnabled,
      quietStart:
        typeof parsed.quietStart === 'string' && /^\d{2}:\d{2}$/.test(parsed.quietStart)
          ? parsed.quietStart
          : DEFAULT_PROACTIVE_PREFS.quietStart,
      quietEnd:
        typeof parsed.quietEnd === 'string' && /^\d{2}:\d{2}$/.test(parsed.quietEnd)
          ? parsed.quietEnd
          : DEFAULT_PROACTIVE_PREFS.quietEnd,
      sessionCoachEnabled:
        typeof parsed.sessionCoachEnabled === 'boolean'
          ? parsed.sessionCoachEnabled
          : DEFAULT_PROACTIVE_PREFS.sessionCoachEnabled,
    };
  } catch {
    return DEFAULT_PROACTIVE_PREFS;
  }
}

export function saveProactivePrefs(prefs: ProactivePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROACTIVE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function loadCooldownState(): ProactiveCooldownState {
  if (typeof window === 'undefined') {
    return { dismissedIds: {}, snoozedUntil: 0, lastShownAt: 0 };
  }
  try {
    const raw = window.localStorage.getItem(PROACTIVE_STATE_KEY);
    if (!raw) return { dismissedIds: {}, snoozedUntil: 0, lastShownAt: 0 };
    const parsed = JSON.parse(raw) as Partial<ProactiveCooldownState>;
    return {
      dismissedIds: parsed.dismissedIds && typeof parsed.dismissedIds === 'object' ? parsed.dismissedIds : {},
      snoozedUntil: typeof parsed.snoozedUntil === 'number' ? parsed.snoozedUntil : 0,
      lastShownAt: typeof parsed.lastShownAt === 'number' ? parsed.lastShownAt : 0,
    };
  } catch {
    return { dismissedIds: {}, snoozedUntil: 0, lastShownAt: 0 };
  }
}

function saveCooldownState(state: ProactiveCooldownState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROACTIVE_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function isWithinQuietHours(
  currentHHMM: string,
  quietStart: string,
  quietEnd: string
): boolean {
  const nowM = timeToMinutes(currentHHMM);
  const startM = timeToMinutes(quietStart);
  const endM = timeToMinutes(quietEnd);
  if (startM === endM) return false;
  if (startM < endM) {
    return nowM >= startM && nowM < endM;
  }
  // Overnight quiet window (e.g., 22:00 -> 07:00)
  return nowM >= startM || nowM < endM;
}

export function getFrequencyCooldownMs(freq: ProactiveFrequency): number {
  if (freq === 'low') return 6 * 60 * 60 * 1000;
  if (freq === 'active') return 15 * 60 * 1000;
  return 60 * 60 * 1000; // balanced = 1 hour
}

export function dismissProactiveInsight(id: string): void {
  const state = loadCooldownState();
  state.dismissedIds[id] = Date.now();
  saveCooldownState(state);
}

export function snoozeProactiveInsights(minutes: number = 120): void {
  const state = loadCooldownState();
  state.snoozedUntil = Date.now() + minutes * 60_000;
  saveCooldownState(state);
}

export function markProactiveShown(): void {
  const state = loadCooldownState();
  state.lastShownAt = Date.now();
  saveCooldownState(state);
}

/**
 * Selects at most ONE high-value, transparent proactive study insight grounded in real data.
 * Respects ON/OFF toggle, quiet hours, snooze, and per-insight dismissal cooldowns.
 */
export function selectNextProactiveInsight(params: {
  analysis: StudyAnalysisReport;
  prefs: ProactivePrefs;
  now?: Date;
  bypassCooldown?: boolean;
}): ProactiveInsightCard | null {
  const { analysis, prefs, now = new Date(), bypassCooldown = false } = params;
  if (!prefs.enabled) return null;

  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (prefs.quietHoursEnabled && isWithinQuietHours(hhmm, prefs.quietStart, prefs.quietEnd)) {
    return null;
  }

  const cooldownState = loadCooldownState();
  const nowMs = now.getTime();
  if (!bypassCooldown && cooldownState.snoozedUntil > nowMs) {
    return null;
  }

  const dismissWindowMs = getFrequencyCooldownMs(prefs.frequency);
  const isDismissedRecently = (id: string): boolean => {
    const ts = cooldownState.dismissedIds[id];
    return typeof ts === 'number' && nowMs - ts < dismissWindowMs;
  };

  const candidates: ProactiveInsightCard[] = [];

  if (analysis.dueRevisionsCount > 0) {
    const top = analysis.dueRevisions[0];
    const id = `rev_${analysis.todayKey}_${top.revision.id}`;
    candidates.push({
      id,
      kind: 'revision_due',
      title: top.isOverdue ? 'Overdue Revision Ready' : 'Spaced Revision Due Today',
      message: `${top.subjectName} — ${top.chapterName} is ready for active recall (${analysis.dueRevisionsCount} due).`,
      why: top.isOverdue
        ? `Appeared because your scheduled revision on ${top.revision.scheduledDate} is ${top.daysOverdue} day(s) overdue.`
        : `Appeared because this chapter is scheduled for spaced revision today (${analysis.todayKey}).`,
      ctaLabel: 'Quiz Me Now',
      actionType: 'ask_pod',
      askPrompt: `Give me 3 quick active-recall check questions (without spoiling answers immediately) for ${top.chapterName} in ${top.subjectName}.`,
    });
  }

  if (analysis.repeatedMistakes.length > 0) {
    const mh = analysis.repeatedMistakes[0];
    const id = `mistake_${analysis.todayKey}_${mh.subjectId}_${mh.topic.slice(0, 20)}`;
    candidates.push({
      id,
      kind: 'mistake_hotspot',
      title: 'Repeated Mistake Pattern',
      message: `${mh.count} unresolved ${mh.topCategory} mistake(s) in ${mh.subjectName}: ${mh.topic}.`,
      why: `Appeared because your Mistake Tracker has ${mh.unresolvedCount} unresolved entry/entries on "${mh.topic}".`,
      ctaLabel: 'Fix Concept Gap',
      actionType: 'ask_pod',
      askPrompt: `Explain the concept behind "${mh.topic}" in ${mh.subjectName} clearly step-by-step and show how to avoid ${mh.topCategory} errors.`,
    });
  }

  if (analysis.upcomingExams.length > 0 && analysis.upcomingExams[0].daysRemaining <= 14) {
    const ex = analysis.upcomingExams[0];
    const id = `exam_${analysis.todayKey}_${ex.exam.id}`;
    candidates.push({
      id,
      kind: 'exam_prep',
      title: `${ex.exam.title} in ${ex.daysRemaining}d`,
      message: `Priority check for ${ex.subjectName} ahead of ${ex.exam.date}.`,
      why: `Appeared because ${ex.exam.title} is ${ex.daysRemaining} day(s) away in your Exam Countdown.`,
      ctaLabel: 'Plan Exam Prep',
      actionType: 'ask_pod',
      askPrompt: `Plan my study day today prioritizing ${ex.subjectName} for ${ex.exam.title} on ${ex.exam.date}.`,
    });
  }

  if (analysis.pendingTasksCount > 0 && analysis.todayMinutes < Math.round(analysis.dailyTargetMinutes * 0.5)) {
    const id = `tasks_${analysis.todayKey}`;
    candidates.push({
      id,
      kind: 'unfinished_tasks',
      title: 'Pending Study Tasks Today',
      message: `${analysis.pendingTasksCount} task(s) remain and ${analysis.todayMinutes}m / ${analysis.dailyTargetMinutes}m logged today.`,
      why: `Appeared because you have ${analysis.pendingTasksCount} incomplete task(s) (${analysis.overdueTasksCount} overdue) and remaining daily study goal time.`,
      ctaLabel: 'Build Daily Plan',
      actionType: 'ask_pod',
      askPrompt: 'Plan my study day based on my pending tasks and due revisions.',
    });
  }

  for (const cand of candidates) {
    if (!isDismissedRecently(cand.id)) {
      return cand;
    }
  }

  return null;
}

/**
 * Generates an honest post-focus-session coach card grounded only in real timer & syllabus state.
 */
export function buildFocusCoachCard(
  focusBridge: PodFocusBridge,
  analysis: StudyAnalysisReport
): ProactiveInsightCard | null {
  if (!focusBridge.completedSummaryId) return null;
  const subj = focusBridge.subjectName || 'Study Session';
  const chap = focusBridge.chapterName ? ` (${focusBridge.chapterName})` : '';
  const dur = focusBridge.completedDurationLabel ?? 'your session';
  const nextStep =
    analysis.dueRevisionsCount > 0
      ? `Next good step: clear a quick 5-minute recall check on ${analysis.dueRevisions[0].chapterName}.`
      : analysis.weakTopics.length > 0
        ? `Next good step: try 3 practice questions on ${analysis.weakTopics[0].topic}.`
        : 'Take a short hydration break before starting your next block.';

  return {
    id: `focus_done_${focusBridge.completedSummaryId}`,
    kind: 'focus_coach',
    title: 'Session Complete — Study Coach',
    message: `Nice consistency logging ${dur} on ${subj}${chap}! ${nextStep}`,
    why: `Appeared because your Concentration Studio timer completed a real ${dur} study block.`,
    ctaLabel: 'Quick Recall Check',
    actionType: 'ask_pod',
    askPrompt: `I just finished ${dur} studying ${subj}${chap}. Give me 2 short recall check questions on this topic.`,
  };
}
