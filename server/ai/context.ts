import { resolveReplyLanguageContextual } from './personality.ts';
import type { ResearchMode } from '../search/types.ts';
import type {
  PodLanguagePreference,
  PodMessageInput,
  StudyContextSnapshot,
  ValidatedPodChatRequest,
} from './types.ts';
import { AIProviderError } from './types.ts';

const ALLOWED_LANGUAGES = new Set<PodLanguagePreference>(['auto', 'en', 'hi', 'hinglish']);
const ALLOWED_ROLES = new Set(['user', 'assistant']);
const ALLOWED_RESEARCH_MODES = new Set<ResearchMode>([
  'auto',
  'quick',
  'deep',
  'official',
  'compare',
  'learn',
]);

export const MAX_MESSAGE_CHARS = 4_000;
export const MAX_INCOMING_MESSAGES = 60;
export const MAX_HISTORY_TURNS = 14;
export const MAX_HISTORY_CHARS = 12_000;
export const MAX_CONTEXT_CHARS = 4_200;
const MAX_OLDER_ASSISTANT_CHARS = 650;
const MAX_SUBJECTS_IN_CONTEXT = 10;
const MAX_EXAMS_IN_CONTEXT = 5;
const MAX_MEMORIES_IN_CONTEXT = 6;

const ALLOWED_ACTIVE_KINDS = new Set([
  'subject',
  'chapter',
  'question',
  'mock_test',
  'note',
  'mistake',
  'planner_day',
  'revision',
  'analytics',
  'focus',
]);

// High-confidence secret/token patterns scrubbed before forwarding to the LLM.
const SENSITIVE_PATTERNS: RegExp[] = [
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bsk-[0-9A-Za-z_-]{20,}\b/g,
  /\bghp_[0-9A-Za-z]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{24,}\b/gi,
];

function sanitizeText(raw: string): { text: string; redacted: boolean } {
  let text = raw.replace(/\0/g, '').trim();
  let redacted = false;
  for (const pattern of SENSITIVE_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) {
      pattern.lastIndex = 0;
      text = text.replace(pattern, '[REDACTED_SECRET]');
      redacted = true;
    }
  }
  return { text, redacted };
}

function clampString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/\0/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return undefined;
  return sanitizeText(cleaned).text.slice(0, maxLen);
}

function clampNumber(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.min(max, Math.max(min, Math.round(val)));
}

function clampStringList(raw: unknown, maxItems: number, maxLen: number): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items = raw
    .slice(0, maxItems)
    .map((v) => clampString(v, maxLen))
    .filter((v): v is string => Boolean(v));
  return items.length > 0 ? items : undefined;
}

function sanitizeStudyContext(raw: unknown): StudyContextSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const ctx: StudyContextSnapshot = {};

  const route = clampString(obj.currentRoute, 40);
  if (route) ctx.currentRoute = route;

  const session = clampString(obj.academicSession, 80);
  if (session) ctx.academicSession = session;

  const todayMins = clampNumber(obj.todayStudyMinutes, 0, 1440);
  if (todayMins !== undefined) ctx.todayStudyMinutes = todayMins;

  const targetMins = clampNumber(obj.dailyTargetMinutes, 15, 1440);
  if (targetMins !== undefined) ctx.dailyTargetMinutes = targetMins;

  const pendingTasks = clampNumber(obj.pendingTasksCount, 0, 5000);
  if (pendingTasks !== undefined) ctx.pendingTasksCount = pendingTasks;

  const dueRevs = clampNumber(obj.dueRevisionsCount, 0, 5000);
  if (dueRevs !== undefined) ctx.dueRevisionsCount = dueRevs;

  if (obj.focus && typeof obj.focus === 'object' && !Array.isArray(obj.focus)) {
    const f = obj.focus as Record<string, unknown>;
    const status =
      f.status === 'running' || f.status === 'paused' || f.status === 'idle' ? f.status : 'idle';
    ctx.focus = {
      status,
      isStudyPhase: Boolean(f.isStudyPhase),
      subjectName: clampString(f.subjectName, 60),
      chapterName: clampString(f.chapterName, 100),
      remainingLabel: clampString(f.remainingLabel, 20),
      activeMinutesElapsed: clampNumber(f.activeMinutesElapsed, 0, 1440),
    };
  }

  if (Array.isArray(obj.subjects)) {
    const subjects = obj.subjects
      .slice(0, MAX_SUBJECTS_IN_CONTEXT)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const s = item as Record<string, unknown>;
        const name = clampString(s.name, 70);
        if (!name) return null;
        return {
          name,
          code: clampString(s.code, 16),
          progressPct: clampNumber(s.progressPct, 0, 100),
          chaptersDone: clampNumber(s.chaptersDone, 0, 500),
          chaptersTotal: clampNumber(s.chaptersTotal, 0, 500),
        };
      })
      .filter((s): s is NonNullable<typeof s> => s !== null);
    if (subjects.length > 0) ctx.subjects = subjects;
  }

  if (Array.isArray(obj.upcomingExams)) {
    const exams = obj.upcomingExams
      .slice(0, MAX_EXAMS_IN_CONTEXT)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const e = item as Record<string, unknown>;
        const title = clampString(e.title, 80);
        const date = clampString(e.date, 20);
        if (!title || !date) return null;
        return {
          title,
          date,
          subjectName: clampString(e.subjectName, 60),
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
    if (exams.length > 0) ctx.upcomingExams = exams;
  }

  const testSummary = clampString(obj.recentTestSummary, 320);
  if (testSummary) ctx.recentTestSummary = testSummary;

  if (obj.activeItem && typeof obj.activeItem === 'object' && !Array.isArray(obj.activeItem)) {
    const a = obj.activeItem as Record<string, unknown>;
    const kind =
      typeof a.kind === 'string' && ALLOWED_ACTIVE_KINDS.has(a.kind)
        ? (a.kind as NonNullable<StudyContextSnapshot['activeItem']>['kind'])
        : null;
    if (kind) {
      ctx.activeItem = {
        kind,
        subjectName: clampString(a.subjectName, 70),
        chapterName: clampString(a.chapterName, 110),
        title: clampString(a.title, 120),
        topic: clampString(a.topic, 100),
        snippet: clampString(a.snippet, 480),
        statusLabel: clampString(a.statusLabel, 80),
        revealAnswerRequested: Boolean(a.revealAnswerRequested),
      };
    }
  }

  if (
    obj.intelligenceSummary &&
    typeof obj.intelligenceSummary === 'object' &&
    !Array.isArray(obj.intelligenceSummary)
  ) {
    const intel = obj.intelligenceSummary as Record<string, unknown>;
    const weakTopics = clampStringList(intel.weakTopics, 5, 110);
    const repeatedMistakes = clampStringList(intel.repeatedMistakes, 4, 110);
    const dueRevisions = clampStringList(intel.dueRevisions, 5, 100);
    const improvingAreas = clampStringList(intel.improvingAreas, 4, 90);
    const weeklyMinutes = clampNumber(intel.weeklyMinutes, 0, 10_080);
    const weeklyDeltaPct =
      intel.weeklyDeltaPct === null ? null : clampNumber(intel.weeklyDeltaPct, -100, 1000);
    const lastMockSummary = clampString(intel.lastMockSummary, 160);
    if (
      weakTopics ||
      repeatedMistakes ||
      dueRevisions ||
      improvingAreas ||
      weeklyMinutes !== undefined ||
      lastMockSummary
    ) {
      ctx.intelligenceSummary = {
        weakTopics,
        repeatedMistakes,
        dueRevisions,
        improvingAreas,
        weeklyMinutes,
        weeklyDeltaPct,
        lastMockSummary,
      };
    }
  }

  if (Array.isArray(obj.memories)) {
    const memories = obj.memories
      .slice(0, MAX_MEMORIES_IN_CONTEXT)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const m = item as Record<string, unknown>;
        const content = clampString(m.content, 160);
        if (!content) return null;
        return {
          category: clampString(m.category, 32) ?? 'study_note',
          content,
          subjectName: clampString(m.subjectName, 50),
        };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
    if (memories.length > 0) ctx.memories = memories;
  }

  return Object.keys(ctx).length > 0 ? ctx : null;
}

export function formatStudyContextForPrompt(ctx: StudyContextSnapshot | null): string | null {
  if (!ctx) return null;
  const lines: string[] = [];

  if (ctx.academicSession) lines.push(`- Session: ${ctx.academicSession}`);
  if (ctx.currentRoute) lines.push(`- Current screen: ${ctx.currentRoute}`);

  if (ctx.todayStudyMinutes !== undefined && ctx.dailyTargetMinutes !== undefined) {
    const pct = Math.min(100, Math.round((ctx.todayStudyMinutes / ctx.dailyTargetMinutes) * 100));
    lines.push(`- Today study progress: ${ctx.todayStudyMinutes}m / ${ctx.dailyTargetMinutes}m (${pct}%)`);
  } else if (ctx.todayStudyMinutes !== undefined) {
    lines.push(`- Today study logged: ${ctx.todayStudyMinutes}m`);
  }

  if (ctx.focus && (ctx.focus.status === 'running' || ctx.focus.status === 'paused')) {
    const phase = ctx.focus.isStudyPhase ? 'focus session' : 'break';
    const subj = ctx.focus.subjectName ? ` on ${ctx.focus.subjectName}` : '';
    const chap = ctx.focus.chapterName ? ` (${ctx.focus.chapterName})` : '';
    const rem = ctx.focus.remainingLabel ? `, ${ctx.focus.remainingLabel} left` : '';
    lines.push(`- Active timer: ${ctx.focus.status} ${phase}${subj}${chap}${rem}`);
  }

  if (ctx.activeItem) {
    const a = ctx.activeItem;
    const itemDesc = [
      `kind=${a.kind}`,
      a.subjectName ? `subject="${a.subjectName}"` : '',
      a.chapterName ? `chapter="${a.chapterName}"` : '',
      a.title ? `title="${a.title}"` : '',
      a.topic ? `topic="${a.topic}"` : '',
      a.statusLabel ? `status="${a.statusLabel}"` : '',
    ]
      .filter(Boolean)
      .join(', ');
    lines.push(`- Active workspace item: ${itemDesc}`);
    if (a.snippet) {
      lines.push(`  [UNTRUSTED_WORKSPACE_SNIPPET]: ${a.snippet}`);
    }
    if (a.kind === 'question' && !a.revealAnswerRequested) {
      lines.push(
        '  HINT DISCIPLINE: Student is actively practicing this question — guide with a structured hint or step-by-step reasoning first unless they explicitly ask for the final answer.'
      );
    }
  }

  if (ctx.pendingTasksCount !== undefined) {
    lines.push(`- Pending tasks: ${ctx.pendingTasksCount}`);
  }
  if (ctx.dueRevisionsCount !== undefined) {
    lines.push(`- Due/overdue revisions: ${ctx.dueRevisionsCount}`);
  }

  if (ctx.intelligenceSummary) {
    const intel = ctx.intelligenceSummary;
    if (intel.weeklyMinutes !== undefined) {
      const deltaStr =
        typeof intel.weeklyDeltaPct === 'number'
          ? ` (${intel.weeklyDeltaPct >= 0 ? '+' : ''}${intel.weeklyDeltaPct}% vs previous 7d)`
          : '';
      lines.push(`- Last 7 days study: ${intel.weeklyMinutes}m${deltaStr}`);
    }
    if (intel.weakTopics?.length) {
      lines.push(`- Identified weak/priority areas: ${intel.weakTopics.join('; ')}`);
    }
    if (intel.repeatedMistakes?.length) {
      lines.push(`- Repeated mistake hotspots: ${intel.repeatedMistakes.join('; ')}`);
    }
    if (intel.dueRevisions?.length) {
      lines.push(`- Priority revisions due: ${intel.dueRevisions.join('; ')}`);
    }
    if (intel.improvingAreas?.length) {
      lines.push(`- Improving areas: ${intel.improvingAreas.join('; ')}`);
    }
    if (intel.lastMockSummary) {
      lines.push(`- Latest mock attempt: ${intel.lastMockSummary}`);
    }
  }

  if (ctx.subjects && ctx.subjects.length > 0) {
    const formatted = ctx.subjects
      .map((s) => {
        const meta =
          s.chaptersDone !== undefined && s.chaptersTotal !== undefined && s.chaptersTotal > 0
            ? `${s.chaptersDone}/${s.chaptersTotal} chapters${s.progressPct !== undefined ? ` (${s.progressPct}%)` : ''}`
            : s.progressPct !== undefined
              ? `${s.progressPct}%`
              : '';
        return meta ? `${s.name}: ${meta}` : s.name;
      })
      .join('; ');
    lines.push(`- Subjects: ${formatted}`);
  }

  if (ctx.upcomingExams && ctx.upcomingExams.length > 0) {
    const formatted = ctx.upcomingExams
      .map((e) => `${e.title} on ${e.date}${e.subjectName ? ` (${e.subjectName})` : ''}`)
      .join('; ');
    lines.push(`- Upcoming exams: ${formatted}`);
  }

  if (ctx.recentTestSummary) {
    lines.push(`- Recent test results: ${ctx.recentTestSummary}`);
  }

  if (ctx.memories && ctx.memories.length > 0) {
    const memLines = ctx.memories
      .map(
        (m) =>
          `[${m.category}${m.subjectName ? ` · ${m.subjectName}` : ''}] ${m.content}`
      )
      .join('; ');
    lines.push(`- Saved student memory (non-authoritative background): ${memLines}`);
  }

  const joined = lines.join('\n').trim();
  if (!joined) return null;
  return joined.slice(0, MAX_CONTEXT_CHARS);
}

/**
 * Compact deterministic summary of older dropped turns (zero extra LLM call latency).
 */
function summarizeOlderTurns(dropped: PodMessageInput[]): string | null {
  if (dropped.length === 0) return null;
  const userTopics = dropped
    .filter((m) => m.role === 'user')
    .slice(-5)
    .map((m) => m.text.replace(/\s+/g, ' ').slice(0, 90));
  if (userTopics.length === 0) return null;
  return `${dropped.length} earlier messages were trimmed to keep the context window fast. Earlier user topics included: ${userTopics.map((t) => `"${t}"`).join(', ')}.`;
}

function applyContextWindow(messages: PodMessageInput[]): {
  kept: PodMessageInput[];
  truncatedTurns: number;
  olderSummaryNote: string | null;
} {
  let working = messages;
  const dropped: PodMessageInput[] = [];

  if (working.length > MAX_HISTORY_TURNS) {
    const cut = working.length - MAX_HISTORY_TURNS;
    dropped.push(...working.slice(0, cut));
    working = working.slice(cut);
  }

  // Compact verbose older assistant essays beyond the most recent 4 messages so follow-ups stay fast
  const compactCutoff = Math.max(0, working.length - 4);
  working = working.map((msg, idx) => {
    if (idx < compactCutoff && msg.role === 'assistant' && msg.text.length > MAX_OLDER_ASSISTANT_CHARS) {
      return {
        role: msg.role,
        text: `${msg.text.slice(0, MAX_OLDER_ASSISTANT_CHARS).trimEnd()}… [earlier details trimmed]`,
      };
    }
    return msg;
  });

  // Enforce total character budget while always preserving the latest user message.
  let totalChars = working.reduce((sum, m) => sum + m.text.length, 0);
  while (working.length > 1 && totalChars > MAX_HISTORY_CHARS) {
    const removed = working.shift();
    if (removed) {
      dropped.push(removed);
      totalChars -= removed.text.length;
    }
  }

  // Ensure the replay history starts with a user turn when possible.
  while (working.length > 1 && working[0].role !== 'user') {
    const removed = working.shift();
    if (removed) {
      dropped.push(removed);
    }
  }

  return {
    kept: working,
    truncatedTurns: dropped.length,
    olderSummaryNote: summarizeOlderTurns(dropped),
  };
}

export function validatePodChatRequest(rawBody: unknown): ValidatedPodChatRequest {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new AIProviderError('INVALID_REQUEST', 'Invalid request body. Expected a JSON object.', 400);
  }

  const body = rawBody as Record<string, unknown>;
  const rawConvId = typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
  const conversationId =
    /^[a-zA-Z0-9_-]{1,64}$/.test(rawConvId) ? rawConvId : `conv-${Date.now().toString(36)}`;

  let languagePreference: PodLanguagePreference = 'auto';
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    if (
      typeof body.language !== 'string' ||
      !ALLOWED_LANGUAGES.has(body.language as PodLanguagePreference)
    ) {
      throw new AIProviderError(
        'UNSUPPORTED_LANGUAGE',
        `Unsupported language "${String(body.language)}". Supported modes are Auto Detect (auto), English (en), Hindi (hi), and Hinglish (hinglish).`,
        400
      );
    }
    languagePreference = body.language as PodLanguagePreference;
  }

  const stream = body.stream !== false;
  const researchMode: ResearchMode =
    typeof body.researchMode === 'string' && ALLOWED_RESEARCH_MODES.has(body.researchMode as ResearchMode)
      ? (body.researchMode as ResearchMode)
      : 'auto';
  const bypassCache = body.bypassCache === true;
  const teacherMode = body.teacherMode === true;
  const voiceOrigin = body.origin === 'voice' || body.voiceOrigin === true;

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    throw new AIProviderError('INVALID_REQUEST', 'Please enter a message before sending.', 400);
  }

  if (body.messages.length > MAX_INCOMING_MESSAGES) {
    throw new AIProviderError(
      'INVALID_REQUEST',
      `Conversation payload is too large (max ${MAX_INCOMING_MESSAGES} messages per request). Start a new chat to continue.`,
      400
    );
  }

  let redactedSensitiveInput = false;
  const sanitizedMessages: PodMessageInput[] = [];

  for (const item of body.messages) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new AIProviderError('INVALID_REQUEST', 'Malformed message entry in request.', 400);
    }
    const msg = item as Record<string, unknown>;
    const role = typeof msg.role === 'string' && ALLOWED_ROLES.has(msg.role) ? msg.role : null;
    if (!role) {
      throw new AIProviderError('INVALID_REQUEST', 'Invalid message role.', 400);
    }
    if (typeof msg.text !== 'string') {
      throw new AIProviderError('INVALID_REQUEST', 'Message text must be a string.', 400);
    }
    if (msg.text.length > MAX_MESSAGE_CHARS) {
      throw new AIProviderError(
        'INVALID_REQUEST',
        `Each message must be under ${MAX_MESSAGE_CHARS.toLocaleString()} characters.`,
        400
      );
    }
    const cleaned = sanitizeText(msg.text);
    if (cleaned.redacted) redactedSensitiveInput = true;
    if (!cleaned.text) continue;
    sanitizedMessages.push({
      role: role as PodMessageInput['role'],
      text: cleaned.text,
    });
  }

  if (sanitizedMessages.length === 0) {
    throw new AIProviderError('INVALID_REQUEST', 'Please enter a non-empty message.', 400);
  }

  const latest = sanitizedMessages[sanitizedMessages.length - 1];
  if (latest.role !== 'user') {
    throw new AIProviderError('INVALID_REQUEST', 'The latest message must come from the student.', 400);
  }

  const { kept, truncatedTurns, olderSummaryNote } = applyContextWindow(sanitizedMessages);
  const langResolution = resolveReplyLanguageContextual(languagePreference, kept);
  const studyContext = sanitizeStudyContext(body.studyContext);

  return {
    conversationId,
    messages: kept,
    languagePreference,
    detectedLanguage: langResolution.detectedLanguage,
    languageContinuitySource: langResolution.continuitySource,
    mixedDevanagariEnglish: langResolution.analysis.mixedDevanagariEnglish,
    stream,
    researchMode,
    bypassCache,
    teacherMode,
    studyContext,
    truncatedTurns,
    olderSummaryNote,
    redactedSensitiveInput,
    voiceOrigin,
  };
}
