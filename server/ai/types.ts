import type { ResearchMode } from '../search/types.ts';

export type ChatRole = 'user' | 'assistant';

export type PodLanguagePreference = 'auto' | 'en' | 'hi' | 'hinglish';

export type DetectedLanguage = 'en' | 'hi' | 'hinglish';

export type LanguageContinuitySource =
  | 'manual_preference'
  | 'explicit_command'
  | 'current_message'
  | 'conversation_memory'
  | 'default';

export interface PodMessageInput {
  role: ChatRole;
  text: string;
}

export interface StudyFocusSnapshot {
  status: 'idle' | 'running' | 'paused';
  isStudyPhase: boolean;
  subjectName?: string;
  chapterName?: string;
  remainingLabel?: string;
  activeMinutesElapsed?: number;
}

export interface StudySubjectSnapshot {
  name: string;
  code?: string;
  progressPct?: number;
  chaptersDone?: number;
  chaptersTotal?: number;
}

export interface StudyExamSnapshot {
  title: string;
  date: string;
  subjectName?: string;
}

export interface StudyActiveItemSnapshot {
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
  subjectName?: string;
  chapterName?: string;
  title?: string;
  topic?: string;
  snippet?: string;
  statusLabel?: string;
  revealAnswerRequested?: boolean;
}

export interface StudyIntelligenceSnapshot {
  weakTopics?: string[];
  repeatedMistakes?: string[];
  dueRevisions?: string[];
  improvingAreas?: string[];
  weeklyMinutes?: number;
  weeklyDeltaPct?: number | null;
  lastMockSummary?: string;
}

export interface StudyMemorySnapshot {
  category: string;
  content: string;
  subjectName?: string;
}

export interface StudyContextSnapshot {
  currentRoute?: string;
  academicSession?: string;
  todayStudyMinutes?: number;
  dailyTargetMinutes?: number;
  pendingTasksCount?: number;
  dueRevisionsCount?: number;
  focus?: StudyFocusSnapshot;
  subjects?: StudySubjectSnapshot[];
  upcomingExams?: StudyExamSnapshot[];
  recentTestSummary?: string;
  activeItem?: StudyActiveItemSnapshot;
  intelligenceSummary?: StudyIntelligenceSnapshot;
  memories?: StudyMemorySnapshot[];
}

export interface ValidatedPodChatRequest {
  conversationId: string;
  messages: PodMessageInput[];
  languagePreference: PodLanguagePreference;
  detectedLanguage: DetectedLanguage;
  languageContinuitySource: LanguageContinuitySource;
  mixedDevanagariEnglish: boolean;
  stream: boolean;
  researchMode: ResearchMode;
  bypassCache: boolean;
  teacherMode: boolean;
  studyContext: StudyContextSnapshot | null;
  truncatedTurns: number;
  olderSummaryNote: string | null;
  redactedSensitiveInput: boolean;
  voiceOrigin: boolean;
}

export type AIErrorCode =
  | 'API_KEY_MISSING'
  | 'API_KEY_INVALID'
  | 'QUOTA_EXCEEDED'
  | 'INVALID_REQUEST'
  | 'UNSUPPORTED_LANGUAGE'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'EMPTY_RESPONSE'
  | 'UPSTREAM_ERROR';

export interface AIStreamCallbacks {
  onDelta: (text: string) => void;
}

export interface AIStreamResult {
  finishReason: string;
  model: string;
  outputChars: number;
  ttftMs: number;
}

export interface AIProviderRequest {
  model: string;
  systemInstruction: string;
  messages: PodMessageInput[];
  signal: AbortSignal;
  thinkingLevel?: 'minimal' | 'low';
}

export interface AIProvider {
  readonly name: string;
  readonly defaultModel: string;
  isConfigured(): boolean;
  prewarm?(): void;
  streamChat(request: AIProviderRequest, callbacks: AIStreamCallbacks): Promise<AIStreamResult>;
  generateChat(request: AIProviderRequest): Promise<{ text: string; model: string; ttftMs?: number }>;
}

export class AIProviderError extends Error {
  readonly code: AIErrorCode;
  readonly httpStatus: number;

  constructor(code: AIErrorCode, message: string, httpStatus: number) {
    super(message);
    this.name = 'AIProviderError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}
