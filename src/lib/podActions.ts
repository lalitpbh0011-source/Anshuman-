import { db, scheduleRevision } from '../db/database';
import { invalidateStudyContextCache } from '../components/pod/podContextBuilder';
import type { NavRoute, PlannerTask, TaskPriority } from '../types/study';
import { createId, getLocalDateKey, shiftDateKey } from './dateUtils';
import { shiftBlockAvoidingOverlaps } from './planningEngine';
import {
  analyzeStudyIntelligence,
  buildAutonomousDailyPlan,
  loadFullStudyDataset,
  type AutonomousPlanBlock,
} from './studyIntelligence';

export type NaturalCommandType =
  | 'plan_day'
  | 'revise_today'
  | 'weakest_topics'
  | 'weekly_summary'
  | 'create_task'
  | 'schedule_revision'
  | 'navigate';

export interface PodActionCreateTask {
  id: string;
  type: 'create_task';
  title: string;
  subjectId: string;
  subjectName: string;
  chapterId: string | null;
  date: string;
  startTime: string;
  plannedMinutes: number;
  priority: TaskPriority;
  status: 'pending' | 'approved' | 'dismissed';
  resultMessage?: string;
}

export interface PodActionApplyPlan {
  id: string;
  type: 'apply_daily_plan';
  date: string;
  blocks: AutonomousPlanBlock[];
  status: 'pending' | 'approved' | 'dismissed';
  resultMessage?: string;
}

export interface PodActionScheduleRevision {
  id: string;
  type: 'schedule_revision';
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterName: string;
  scheduledDate: string;
  intervalDays: number;
  status: 'pending' | 'approved' | 'dismissed';
  resultMessage?: string;
}

export interface PodActionNavigate {
  id: string;
  type: 'navigate';
  route: NavRoute;
  label: string;
  reason: string;
  status: 'pending' | 'approved' | 'dismissed';
  resultMessage?: string;
}

export type PodPendingAction =
  | PodActionCreateTask
  | PodActionApplyPlan
  | PodActionScheduleRevision
  | PodActionNavigate;

const PLAN_CMD_RE =
  /(?:\b(?:plan\s+my\s+(?:study\s+)?day|schedule\s+my\s+(?:day|study)|make\s+(?:a\s+)?(?:daily\s+)?study\s+plan|aaj\s+ka\s+(?:study\s+)?plan)\b|आज\s+का\s+स्टडी\s+प्लान)/i;
const REVISE_CMD_RE =
  /(?:\b(?:what\s+should\s+i\s+revise|revise\s+today|due\s+revisions?|aaj\s+kya\s+revise\s+karu)\b|आज\s+क्या\s+रिवाइज)/i;
const WEAK_CMD_RE =
  /(?:\b(?:find\s+my\s+weak(?:est)?\s+topics?|weak(?:est)?\s+(?:subjects?|chapters?|topics?)|kahan\s+weak\s+hoon|kamzor\s+topics?)\b)/i;
const WEEKLY_CMD_RE =
  /(?:\b(?:summari[sz]e\s+my\s+weekly\s+progress|weekly\s+(?:progress|summary|report)|is\s+hafte\s+ki\s+padhai)\b)/i;
const CREATE_TASK_RE =
  /^(?:add|create|schedule|make)\s+(?:a\s+)?(?:planner\s+)?task(?:\s+to|\s+for|\s*:)?\s+(.+)$/i;
const SCHEDULE_REV_RE =
  /^(?:schedule|remind\s+me\s+to\s+revise|add\s+revision(?:\s+for)?)\s+(.+)$/i;

function matchSubjectAndChapter<T extends { id: string; name: string; shortName?: string }>(
  query: string,
  items: T[]
): T | undefined {
  const q = query.toLowerCase();
  return items.find(
    (item) =>
      q.includes(item.name.toLowerCase()) ||
      (item.shortName && q.includes(item.shortName.toLowerCase()))
  );
}

/**
 * Inspects a user prompt for Phase 7/8 workspace action commands and builds
 * a confirmation-gated preview card so Dexie is NEVER mutated silently.
 */
export async function buildProposedActionForCommand(
  userText: string,
  datasetOverride?: import('./studyIntelligence').StudyDatasetInput
): Promise<PodPendingAction | null> {
  const trimmed = userText.trim();
  if (!trimmed) return null;

  const dataset = datasetOverride ?? (await loadFullStudyDataset());
  const analysis = analyzeStudyIntelligence(dataset);
  const todayKey = dataset.todayKey ?? getLocalDateKey();

  if (PLAN_CMD_RE.test(trimmed)) {
    const dayTasks = dataset.tasks.filter((t) => t.date === todayKey);
    const remainingBudget = Math.max(
      90,
      analysis.dailyTargetMinutes - analysis.todayMinutes
    );
    const now = new Date();
    const nextHourHHMM = `${String(Math.min(21, Math.max(8, now.getHours() + 1))).padStart(2, '0')}:00`;
    const blocks = buildAutonomousDailyPlan({
      analysis,
      subjects: dataset.subjects,
      chapters: dataset.chapters,
      existingDayTasks: dayTasks,
      availableMinutes: Math.min(240, remainingBudget),
      startTimeHHMM: nextHourHHMM,
      breakMinutes: 10,
    });
    if (blocks.length > 0) {
      return {
        id: createId('act'),
        type: 'apply_daily_plan',
        date: todayKey,
        blocks,
        status: 'pending',
      };
    }
  }

  const taskMatch = trimmed.match(CREATE_TASK_RE);
  if (taskMatch && taskMatch[1]) {
    const rawTitle = taskMatch[1].trim().slice(0, 120);
    const matchedSubj =
      matchSubjectAndChapter(rawTitle, dataset.subjects) ?? dataset.subjects[0];
    const matchedChap = matchedSubj
      ? matchSubjectAndChapter(
          rawTitle,
          dataset.chapters.filter((c) => c.subjectId === matchedSubj.id)
        )
      : undefined;
    if (matchedSubj) {
      const minsMatch = rawTitle.match(/(\d{2,3})\s*(?:m|min|mins|minutes)\b/i);
      const plannedMinutes = minsMatch
        ? Math.min(180, Math.max(15, Number(minsMatch[1])))
        : 45;
      const dayTasks = dataset.tasks.filter((t) => t.date === todayKey);
      const startTime = shiftBlockAvoidingOverlaps(dayTasks, '17:00', plannedMinutes);
      return {
        id: createId('act'),
        type: 'create_task',
        title: rawTitle.replace(/\bfor\s+\d{2,3}\s*(?:m|min|mins|minutes)\b/gi, '').trim() || rawTitle,
        subjectId: matchedSubj.id,
        subjectName: matchedSubj.shortName || matchedSubj.name,
        chapterId: matchedChap?.id ?? null,
        date: todayKey,
        startTime,
        plannedMinutes,
        priority: 'medium',
        status: 'pending',
      };
    }
  }

  const revMatch = trimmed.match(SCHEDULE_REV_RE);
  if (revMatch && revMatch[1]) {
    const query = revMatch[1].trim();
    const matchedChap =
      matchSubjectAndChapter(query, dataset.chapters) ??
      dataset.chapters.find((c) => c.status !== 'not_started') ??
      dataset.chapters[0];
    if (matchedChap) {
      const subj = dataset.subjects.find((s) => s.id === matchedChap.subjectId);
      const tomorrow = /\btomorrow|kal\b/i.test(query);
      const daysMatch = query.match(/in\s+(\d{1,2})\s+days?/i);
      const intervalDays = tomorrow ? 1 : daysMatch ? Math.max(1, Number(daysMatch[1])) : 3;
      return {
        id: createId('act'),
        type: 'schedule_revision',
        subjectId: matchedChap.subjectId,
        subjectName: subj?.shortName ?? 'Subject',
        chapterId: matchedChap.id,
        chapterName: matchedChap.name,
        scheduledDate: shiftDateKey(todayKey, intervalDays),
        intervalDays,
        status: 'pending',
      };
    }
  }

  if (REVISE_CMD_RE.test(trimmed)) {
    return {
      id: createId('act'),
      type: 'navigate',
      route: 'revisions',
      label: 'Open Revision Centre',
      reason:
        analysis.dueRevisionsCount > 0
          ? `${analysis.dueRevisionsCount} revision(s) due right now`
          : 'Review or schedule spaced revisions',
      status: 'pending',
    };
  }

  if (WEAK_CMD_RE.test(trimmed)) {
    return {
      id: createId('act'),
      type: 'navigate',
      route: analysis.repeatedMistakes.length > 0 ? 'mistakes' : 'arena',
      label:
        analysis.repeatedMistakes.length > 0
          ? 'Open Mistake Tracker'
          : 'Practice Priority Topics in Study Arena',
      reason:
        analysis.weakTopics.length > 0
          ? `Top priority: ${analysis.weakTopics[0].subjectName} — ${analysis.weakTopics[0].topic}`
          : 'Open targeted practice to diagnose your weak topics',
      status: 'pending',
    };
  }

  if (WEEKLY_CMD_RE.test(trimmed)) {
    return {
      id: createId('act'),
      type: 'navigate',
      route: 'analytics',
      label: 'View Full Weekly Intelligence Report',
      reason: `${analysis.weeklyMinutes}m studied across ${analysis.activeDaysThisWeek} active day(s) this week`,
      status: 'pending',
    };
  }

  return null;
}

/**
 * Executes a confirmed Pod action safely against Dexie or navigation.
 */
export async function executePodAction(
  action: PodPendingAction,
  onNavigate?: (route: NavRoute) => void
): Promise<string> {
  if (action.type === 'navigate') {
    onNavigate?.(action.route);
    return `Opened ${action.label}.`;
  }

  if (action.type === 'create_task') {
    const dayTasks = await db.tasks.where('date').equals(action.date).toArray();
    const safeStart = shiftBlockAvoidingOverlaps(
      dayTasks,
      action.startTime,
      action.plannedMinutes
    );
    const task: PlannerTask = {
      id: createId('task'),
      title: action.title,
      subjectId: action.subjectId,
      chapterId: action.chapterId,
      date: action.date,
      plannedMinutes: action.plannedMinutes,
      startTime: safeStart,
      priority: action.priority,
      completed: false,
      completedAt: null,
      createdAt: Date.now(),
    };
    await db.tasks.add(task);
    invalidateStudyContextCache();
    return `Added "${task.title}" on ${task.date} at ${safeStart} (${task.plannedMinutes}m).`;
  }

  if (action.type === 'schedule_revision') {
    await scheduleRevision({
      subjectId: action.subjectId,
      chapterId: action.chapterId,
      scheduledDate: action.scheduledDate,
      intervalDays: action.intervalDays,
      notes: 'Scheduled via Study Buddy Pod',
    });
    invalidateStudyContextCache();
    return `Scheduled revision for ${action.chapterName} on ${action.scheduledDate}.`;
  }

  if (action.type === 'apply_daily_plan') {
    const studyBlocks = action.blocks.filter((b) => b.kind !== 'break');
    if (studyBlocks.length === 0) return 'No study blocks to add.';

    const existingTasks = await db.tasks.where('date').equals(action.date).toArray();
    let addedCount = 0;
    const rollingTasks = [...existingTasks];

    for (const block of studyBlocks) {
      if (block.sourceTaskId) {
        const safeStart = shiftBlockAvoidingOverlaps(
          rollingTasks,
          block.startTime,
          block.durationMinutes
        );
        await db.tasks.update(block.sourceTaskId, {
          date: action.date,
          startTime: safeStart,
          plannedMinutes: block.durationMinutes,
        });
        const existingIdx = rollingTasks.findIndex((t) => t.id === block.sourceTaskId);
        if (existingIdx >= 0) {
          rollingTasks[existingIdx] = {
            ...rollingTasks[existingIdx],
            date: action.date,
            startTime: safeStart,
            plannedMinutes: block.durationMinutes,
          };
        } else {
          rollingTasks.push({
            id: block.sourceTaskId,
            title: block.title,
            subjectId: block.subjectId,
            chapterId: block.chapterId,
            date: action.date,
            plannedMinutes: block.durationMinutes,
            startTime: safeStart,
            priority: block.priority,
            completed: false,
            completedAt: null,
            createdAt: Date.now(),
          });
        }
        addedCount += 1;
      } else {
        const safeStart = shiftBlockAvoidingOverlaps(
          rollingTasks,
          block.startTime,
          block.durationMinutes
        );
        const newTask: PlannerTask = {
          id: createId('task'),
          title: block.title,
          subjectId: block.subjectId,
          chapterId: block.chapterId,
          date: action.date,
          plannedMinutes: block.durationMinutes,
          startTime: safeStart,
          priority: block.priority,
          completed: false,
          completedAt: null,
          createdAt: Date.now(),
        };
        await db.tasks.add(newTask);
        rollingTasks.push(newTask);
        addedCount += 1;
      }
    }

    invalidateStudyContextCache();
    return `Applied ${addedCount} balanced study block(s) to your ${action.date} planner.`;
  }

  return 'Action completed.';
}
