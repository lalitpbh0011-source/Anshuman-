export type ThemeMode = 'light' | 'dark';
export type AccentColor = 'blue' | 'indigo' | 'teal' | 'emerald' | 'amber' | 'rose';
export type ClockFormat = '12h' | '24h';
export type ChapterStatus = 'not_started' | 'in_progress' | 'completed';
export type TaskPriority = 'high' | 'medium' | 'low';
export type SessionType = 'focus' | 'stopwatch' | 'manual';
export type CompletionStatus = 'completed' | 'partial' | 'interrupted';
export type TimerPhase = 'focus' | 'short_break' | 'long_break';
export type FocusMode = 'pomodoro' | 'stopwatch' | 'custom';
export type RecurrenceRule = 'none' | 'daily' | 'weekdays' | 'weekly';
export type RevisionStatus = 'pending' | 'completed';
export type AnimationQuality = 'low' | 'balanced' | 'high';

export type NavRoute =
  | 'dashboard'
  | 'profile'
  | 'focus'
  | 'planner'
  | 'subjects'
  | 'history'
  | 'analytics'
  | 'revisions'
  | 'exams'
  | 'arena'
  | 'mock_tests'
  | 'notebooks'
  | 'mistakes'
  | 'questions'
  | 'knowledge'
  | 'journal'
  | 'resources'
  | 'goals'
  | 'settings'
  | 'assistant';

export type LivingEnvironmentId =
  | 'peaceful_meadow'
  | 'deep_forest'
  | 'rainy_forest'
  | 'storm_atmosphere'
  | 'mountain_serenity'
  | 'night_forest'
  | 'rain_morning'
  | 'rain_heavy'
  | 'rain_thunderstorm'
  | 'rain_evening'
  | 'rain_night';

export type WallpaperId =
  | 'minimal'
  | 'nordic_forest'
  | 'deep_cosmos'
  | 'calm_lake'
  | 'architectural_light'
  | LivingEnvironmentId;

export interface Subject {
  id: string;
  name: string;
  code: string;
  shortName: string;
  color: string;
  description: string;
  order: number;
}

export interface Chapter {
  id: string;
  subjectId: string;
  name: string;
  order: number;
  status: ChapterStatus;
  ncertDone: boolean;
  notesDone: boolean;
  practiceDone: boolean;
  pyqDone: boolean;
  testDone: boolean;
  personalNotes: string;
  revisionDates: string[]; // YYYY-MM-DD
  /** Permanent timestamp recorded when chapter is explicitly marked completed */
  completedAt?: number | null;
  /** Timestamp of most recent saved focus/manual session linked to this chapter */
  lastStudiedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface RevisionItem {
  id: string;
  subjectId: string;
  chapterId: string;
  scheduledDate: string; // YYYY-MM-DD
  intervalDays: number;
  status: RevisionStatus;
  notes: string;
  completedAt: number | null;
  createdAt: number;
}

export interface StudySession {
  id: string;
  /** Group ID when a session is split across midnight */
  parentSessionId?: string;
  date: string; // Local YYYY-MM-DD
  startTimestamp: number;
  endTimestamp: number;
  /** Actual active study duration in seconds (excludes pauses & breaks) */
  durationSeconds: number;
  /** Time spent paused during this session in seconds (never counted as active study) */
  pausedDurationSeconds?: number;
  subjectId: string;
  subjectName: string;
  chapterId: string | null;
  chapterName: string;
  sessionType: SessionType;
  completionStatus: CompletionStatus;
  notes: string;
  createdAt: number;
}

export interface BreakSession {
  id: string;
  date: string; // Local YYYY-MM-DD
  phase: 'short_break' | 'long_break';
  startTimestamp: number;
  endTimestamp: number;
  /** Break duration in seconds (tracked strictly separately from study time) */
  durationSeconds: number;
  createdAt: number;
}

export interface PlannerTask {
  id: string;
  date: string; // Scheduled YYYY-MM-DD
  dueDate?: string; // Optional due YYYY-MM-DD
  startTime?: string; // Optional HH:MM timetable slot
  title: string;
  subjectId: string;
  chapterId: string | null;
  examId?: string | null;
  priority: TaskPriority;
  plannedMinutes: number;
  recurrence?: RecurrenceRule;
  recurrenceGroupId?: string;
  notes?: string;
  completed: boolean;
  completedAt: number | null;
  createdAt: number;
}

export interface DailyGoal {
  date: string; // PK YYYY-MM-DD
  targetMinutes: number;
}

export interface TestResult {
  id: string;
  date: string; // YYYY-MM-DD
  subjectId: string;
  chapterId: string | null;
  title: string;
  marksObtained: number;
  maxMarks: number;
  notes: string;
  createdAt: number;
}

export type ExamCategory =
  | 'board'
  | 'pre_board'
  | 'school'
  | 'unit_test'
  | 'practical'
  | 'custom';

export interface ExamEvent {
  id: string;
  title: string;
  category?: ExamCategory;
  subjectId: string | null;
  date: string; // YYYY-MM-DD
  time?: string; // Local HH:MM
  isPrimary?: boolean;
  syllabusChapterIds?: string[];
  targetMarks?: number;
  maxMarks?: number;
  notes: string;
  createdAt: number;
  updatedAt?: number;
}

export type MistakeCategory =
  | 'concept'
  | 'calculation'
  | 'misreading'
  | 'formula'
  | 'presentation'
  | 'silly'
  | 'memory'
  | 'time_pressure';

export type MistakeStatus = 'open' | 'reviewed' | 'resolved';
export type MistakeSeverity = 'low' | 'medium' | 'high' | 'critical';
export type MistakePriority = 'low' | 'medium' | 'high';

export interface MistakeReviewLog {
  reviewedAt: number;
  status: MistakeStatus;
  note?: string;
}

export interface MistakeEntry {
  id: string;
  subjectId: string;
  chapterId: string | null;
  topic: string;
  category: MistakeCategory;
  severity?: MistakeSeverity;
  priority?: MistakePriority;
  questionPrompt: string;
  whatWentWrong: string;
  correctApproach: string;
  correctionNotes?: string;
  keyTakeaway?: string;
  status: MistakeStatus;
  reviewCount: number;
  /** Incremented whenever the student catches the same repeated mistake */
  repeatCount?: number;
  nextReviewDate?: string | null;
  reviewHistory?: MistakeReviewLog[];
  lastReviewedAt: number | null;
  createdAt: number;
  updatedAt?: number;
}

export type QuestionType =
  | 'mcq'
  | 'vsa'
  | 'sa'
  | 'la'
  | 'case_based'
  | 'assertion_reason';

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
export type QuestionStatus = 'unsolved' | 'practiced' | 'mastered';

export interface QuestionPracticeLog {
  practicedAt: number;
  outcome: QuestionStatus;
  isCorrect?: boolean | null;
  selectedOptionIndex?: number;
  userResponse?: string;
}

export interface QuestionItem {
  id: string;
  subjectId: string;
  chapterId: string | null;
  questionType?: QuestionType;
  question: string;
  options?: string[];
  correctOptionIndex?: number | null;
  casePassage?: string;
  assertionText?: string;
  reasonText?: string;
  answer: string;
  explanation?: string;
  difficulty: QuestionDifficulty;
  marks?: number;
  source: string;
  tags?: string[];
  status: QuestionStatus;
  starred: boolean;
  important?: boolean;
  practiceHistory?: QuestionPracticeLog[];
  createdAt: number;
  updatedAt?: number;
}

export type KnowledgeNoteType = 'notes' | 'formula' | 'definition' | 'concept' | 'revision';

export interface KnowledgeNote {
  id: string;
  title: string;
  subjectId: string;
  chapterId: string | null;
  noteType?: KnowledgeNoteType;
  tags: string[];
  summary?: string;
  content: string;
  linkedResourceIds?: string[];
  pinned: boolean;
  starred?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type JournalMood = 'focused' | 'calm' | 'energized' | 'tired' | 'stressed';

export interface JournalEntry {
  date: string; // PK YYYY-MM-DD
  mood: JournalMood;
  energy: number; // 1 - 5
  topicsStudied?: string;
  todaysLearning?: string;
  wins: string;
  achievements?: string;
  challenges: string;
  whatToImprove?: string;
  tomorrowFocus: string;
  freeNotes: string;
  createdAt?: number;
  updatedAt: number;
}

export type ResourceType = 'book' | 'pdf' | 'doc' | 'image' | 'video' | 'link' | 'sheet';

export interface ResourceItem {
  id: string;
  title: string;
  subjectId: string;
  chapterId: string | null;
  type: ResourceType;
  category?: string;
  tags?: string[];
  urlOrRef: string;
  notes: string;
  completed: boolean;
  starred?: boolean;
  fileId?: string | null;
  fileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  lastOpenedAt?: number | null;
  openCount?: number;
  createdAt: number;
  updatedAt?: number;
}

export interface StoredResourceFile {
  id: string;
  resourceId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  createdAt: number;
}

export interface PomodoroSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  sessionsBeforeLongBreak: number;
  autoStartBreaks: boolean;
  autoStartFocus: boolean;
}

export interface AudioMixerSettings {
  forest: number; // 0 - 1
  rain: number; // 0 - 1
  wind: number; // 0 - 1
  thunder: number; // 0 - 1
}

export interface AppSettings {
  theme: ThemeMode;
  accentColor: AccentColor;
  clockFormat: ClockFormat;
  clockShowSeconds: boolean;
  defaultDailyTargetMinutes: number;
  weeklyGoalMinutes: number;
  monthlyGoalMinutes: number;
  defaultRevisionIntervalDays: number;
  revisionIntervals: number[];
  sidebarCollapsed: boolean;
  hiddenNavItems: NavRoute[];
  pomodoro: PomodoroSettings;
  soundEnabled: boolean;
  notificationsEnabled: boolean;
  celebrationsEnabled?: boolean;
  wallpaperId: WallpaperId;
  wallpaperBrightness: number; // 0.35 - 1.15
  wallpaperBlur: number; // 0 - 24 px
  ambientMotion: boolean;
  reducedMotion: boolean;
  environmentSoundEnabled: boolean;
  environmentMuted: boolean;
  environmentSoundVolume: number; // 0 - 1
  environmentSpeed: number; // 0.5 - 2.0
  environmentLowPower: boolean;
  environmentQuality: AnimationQuality;
  environmentReflections: boolean;
  audioMixer: AudioMixerSettings;
  studentName: string;
  academicYearLabel: string;
}

export interface StudentProfile {
  /** Stable singleton identifier so profile loads automatically without re-setup */
  id: 'primary_student';
  studentName: string;
  academicSession: string;
  className: string;
  board: string;
  schoolName: string;
  sectionOrRoll: string;
  /** Selected CBSE subject IDs stored stably across sessions */
  enrolledSubjectIds: string[];
  examName: string;
  /** Primary board exam date (YYYY-MM-DD), editable when CBSE date sheet releases */
  examDate: string;
  /** Exam start time in local 24h HH:MM format */
  examTime: string;
  targetPercentage: number;
  dailyGoalMinutes: number;
  preferredStudyTime: 'morning' | 'afternoon' | 'evening' | 'night' | 'flexible';
  studyPreferences: string;
  studyGoals: string;
  /** Set true after initial profile save so app never prompts repeatedly */
  setupCompleted: boolean;
  /** Optional local privacy lock (off by default — never prompts unless enabled) */
  privacyLockEnabled: boolean;
  privacyPinHash: string | null;
  privacyPinSalt: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PersistedTimerState {
  mode: FocusMode;
  phase: TimerPhase;
  status: 'idle' | 'running' | 'paused';
  targetDurationMs: number;
  customDurationMinutes?: number;
  accumulatedActiveMs: number;
  accumulatedPausedMs?: number;
  pausedAt?: number | null;
  segmentStartedAt: number | null;
  sessionStartedAt: number | null;
  lastCheckpointAt?: number | null;
  sessionId: string | null;
  lockedSubjectId: string;
  lockedChapterId: string | null;
  completedFocusInCycle: number;
  updatedAt: number;
  activeIntervals: Array<{ start: number; end: number }>;
  pendingNote: string;
}

export type BackupImportMode = 'merge' | 'replace';

export type ArenaQuestionType =
  | 'mcq'
  | 'assertion_reason'
  | 'vsa'
  | 'sa'
  | 'la'
  | 'case_based'
  | 'competency'
  | 'numerical'
  | 'diagram_based'
  | 'map_based'
  | 'source_based';

export type ArenaQuestionOrigin =
  | 'practice_bank'
  | 'generated_offline'
  | 'generated_ai'
  | 'user_imported_pyq'
  | 'user_custom';

export type VerificationStatus =
  | 'verified_official'
  | 'official_sample'
  | 'licensed_practice'
  | 'ai_generated'
  | 'student_created'
  | 'unverified_import';

export type ContentLanguage = 'en' | 'hi' | 'bilingual';

export type ArenaDiagramKind =
  | 'trig_elevation'
  | 'trig_depression'
  | 'circle_tangent'
  | 'concave_mirror'
  | 'series_parallel_circuit'
  | 'sst_timeline';

export interface ArenaDiagramSpec {
  kind: ArenaDiagramKind;
  labels: Record<string, string>;
  caption: string;
}

export interface ArenaQuestion {
  id: string;
  className: string; // e.g. "Class 10"
  subjectId: string;
  chapterId: string | null;
  chapterName: string;
  topic: string;
  questionType: ArenaQuestionType;
  difficulty: QuestionDifficulty;
  marks: number;
  examYear: number | null; // Only set for user-imported verified PYQs
  origin: ArenaQuestionOrigin;
  sourceLabel: string;
  sourceUrl?: string;
  paperRef?: string;
  paperId?: string;
  paperCode?: string;
  paperSet?: string;
  questionNumber?: string;
  sectionLabel?: string;
  language?: ContentLanguage;
  answerSource?: string;
  verificationStatus?: VerificationStatus;
  question: string;
  passage?: string; // For case-based / reading comprehension
  assertion?: string;
  reason?: string;
  options?: string[];
  correctOptionIndex?: number | null;
  answer: string;
  steps?: string[];
  formula?: string;
  conceptExplanation?: string;
  importantPoints?: string[];
  commonMistakes?: string[];
  alternativeMethod?: string;
  markingScheme?: Array<{ point: string; marks: number }>;
  diagram?: ArenaDiagramSpec;
  tags: string[];
  verifiedKey: boolean;
  createdAt: number;
}

export type PaperTypeCategory =
  | 'Board Exam'
  | 'Sample Question Paper'
  | 'Compartment / Supplementary'
  | 'Additional Practice'
  | 'User Imported Paper';

export interface PyqReferenceEntry {
  id: string;
  subjectId: string;
  year: number;
  paperType: PaperTypeCategory;
  title: string;
  chapterFocus: string;
  marksTotal: number;
  durationMinutes?: number;
  paperCode?: string;
  paperSet?: string;
  language?: ContentLanguage;
  officialUrl: string;
  markingSchemeUrl?: string;
  coverageNote?: string;
  notes: string;
}

/** Persistent Paper Repository record (supports official metadata + authorised local PDFs) */
export interface PaperRepositoryEntry {
  id: string;
  subjectId: string;
  year: number;
  paperType: PaperTypeCategory;
  title: string;
  paperCode: string;
  paperSet: string;
  maxMarks: number;
  durationMinutes: number;
  language: ContentLanguage;
  sourceLabel: string;
  officialUrl: string;
  markingSchemeUrl?: string;
  markingSchemeAvailable: boolean;
  coverageStatus: 'official_link' | 'local_pdf_attached' | 'questions_imported';
  chapterFocus: string;
  notes: string;
  annotations: string;
  bookmarked: boolean;
  hasLocalPdf: boolean;
  localFileName?: string;
  localFileSize?: number;
  downloadPermitted: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Binary Blob stored separately in Dexie so paper lists stay ultra-fast */
export interface StoredPaperFile {
  id: string;
  paperId: string;
  fileName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  uploadedAt: number;
}

/** Custom student PYQ collections */
export interface PyqCollection {
  id: string;
  name: string;
  description: string;
  color: string;
  questionIds: string[];
  createdAt: number;
  updatedAt: number;
}

/** Section inside a custom Mock Examination paper */
export interface MockPaperSection {
  id: string;
  label: string; // e.g. "Section A"
  title: string; // e.g. "Multiple Choice Questions"
  instructions: string;
  questionIds: string[];
}

export type MockPaperPattern =
  | 'cbse_standard_80'
  | 'cbse_it_50'
  | 'cbse_unit_40'
  | 'quick_20'
  | 'custom';

/** Saved custom mock paper created in Advanced Mock Test Maker */
export interface CustomMockPaper {
  id: string;
  title: string;
  subjectId: string | 'mixed';
  chapterIds: string[];
  pattern: MockPaperPattern;
  language: ContentLanguage;
  instructions: string;
  durationMinutes: number;
  targetMarks: number;
  computedMarks: number;
  sections: MockPaperSection[];
  questions: ArenaQuestion[];
  sourceMode: 'pyq_only' | 'practice_only' | 'mixed';
  createdAt: number;
  updatedAt: number;
}

export type SubjectiveEvalStatus = 'pending_review' | 'self_correct' | 'self_partial' | 'self_incorrect';

export interface ArenaAttemptRecord {
  id: string;
  questionId: string;
  subjectId: string;
  chapterId: string | null;
  topic: string;
  questionType: ArenaQuestionType;
  origin: ArenaQuestionOrigin;
  examYear: number | null;
  mode: 'practice' | 'pyq' | 'generator' | 'mock_test' | 'revision';
  sessionId?: string | null;
  selectedOptionIndex?: number | null;
  writtenResponse?: string;
  isObjective: boolean;
  /** True/false ONLY for objectively graded questions or explicit student self-evaluation */
  isCorrect: boolean | null;
  subjectiveEval?: SubjectiveEvalStatus;
  marksAwarded: number | null;
  maxMarks: number;
  timeSpentSeconds: number;
  attemptedAt: number;
  /** Spaced repetition tracking */
  intervalStep: number;
  nextReviewDate: string | null; // YYYY-MM-DD
  correctStreak: number;
  mastered: boolean;
}

export type ArenaBookmarkCategory =
  | 'difficult'
  | 'revise'
  | 'incorrect'
  | 'important_board'
  | 'teacher_assigned'
  | 'favourite';

export interface ArenaBookmark {
  id: string;
  /** Deduplicated per questionId */
  questionId: string;
  subjectId: string;
  chapterId: string | null;
  category: ArenaBookmarkCategory;
  tags: string[];
  personalExplanation: string;
  attachedNoteId: string | null;
  reminderDate: string | null;
  createdAt: number;
  updatedAt: number;
  /** Snapshot of question so user-generated or imported questions remain permanently accessible */
  questionSnapshot: ArenaQuestion;
}

export interface PracticeSetAnswer {
  selectedOptionIndex?: number | null;
  writtenResponse?: string;
  markedForReview?: boolean;
  submitted?: boolean;
  isCorrect?: boolean | null;
  subjectiveEval?: SubjectiveEvalStatus;
  marksAwarded?: number | null;
  timeSpentSeconds?: number;
}

export interface PracticeSetRecord {
  id: string;
  title: string;
  mode: 'practice' | 'pyq' | 'generator' | 'revision';
  subjectId: string | null;
  chapterId: string | null;
  questions: ArenaQuestion[];
  currentIndex: number;
  answers: Record<string, PracticeSetAnswer>;
  timerEnabled: boolean;
  durationSeconds: number;
  elapsedSeconds: number;
  status: 'in_progress' | 'completed';
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
}

export interface MockTestAttemptRecord {
  id: string;
  title: string;
  scope: 'full' | 'subject' | 'chapter' | 'custom';
  subjectId: string | null;
  chapterId: string | null;
  totalMarks: number;
  durationMinutes: number;
  questions: ArenaQuestion[];
  currentIndex: number;
  answers: Record<string, PracticeSetAnswer>;
  elapsedSeconds: number;
  status: 'in_progress' | 'completed';
  objectiveMarksObtained: number;
  objectiveMarksTotal: number;
  subjectiveSelfMarks: number;
  subjectiveMarksTotal: number;
  objectiveCorrect: number;
  objectiveAttempted: number;
  objectiveTotal: number;
  savedToTestResults?: boolean;
  paperId?: string | null;
  sections?: MockPaperSection[];
  language?: ContentLanguage;
  autoSubmittedOnTimeout?: boolean;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
}

export type NotebookCategory =
  | 'formula_book'
  | 'revision_notes'
  | 'important_dates'
  | 'literature'
  | 'grammar'
  | 'pyq_solutions'
  | 'mistake_notebook'
  | 'custom';

export interface NotebookRecord {
  id: string;
  title: string;
  description: string;
  category: NotebookCategory;
  subjectId: string | null;
  color: string;
  pinned: boolean;
  isStarter?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface NotebookNoteVersion {
  savedAt: number;
  title: string;
  content: string;
}

export interface NotebookNoteRecord {
  id: string;
  notebookId: string;
  subjectId: string | null;
  chapterId: string | null;
  folderName: string;
  title: string;
  content: string;
  highlights: string[];
  tags: string[];
  pinned: boolean;
  starred: boolean;
  versions: NotebookNoteVersion[];
  createdAt: number;
  updatedAt: number;
}

export type PodMemoryCategory =
  | 'study_goal'
  | 'weak_topic'
  | 'learning_style'
  | 'exam_target'
  | 'study_note';

export interface PodMemoryEntry {
  id: string;
  profileId: string;
  category: PodMemoryCategory;
  content: string;
  subjectId?: string;
  subjectName?: string;
  pinned: boolean;
  source: 'user' | 'auto_approved';
  createdAt: number;
  updatedAt: number;
}

export interface WeeklyIntelligenceReport {
  id: string;
  weekStartKey: string;
  weekEndKey: string;
  totalMinutes: number;
  prevWeekMinutes: number;
  deltaPct: number | null;
  activeDays: number;
  chaptersCompletedCount: number;
  tasksCompletedCount: number;
  revisionsCompletedCount: number;
  practiceAccuracyPct: number | null;
  topSubjects: Array<{ subjectId: string; subjectName: string; minutes: number }>;
  weakAreas: string[];
  repeatedMistakeTopics: string[];
  improvingAreas: string[];
  recommendedFocus: string[];
  hasSufficientData: boolean;
  createdAt: number;
}

export interface StudyOSBackup {
  schemaVersion: number;
  exportedAt: string;
  app: 'STUDY_OS_2027';
  data: {
    subjects: Subject[];
    chapters: Chapter[];
    sessions: StudySession[];
    tasks: PlannerTask[];
    dailyGoals: DailyGoal[];
    testResults: TestResult[];
    revisions?: RevisionItem[];
    exams?: ExamEvent[];
    mistakes?: MistakeEntry[];
    questions?: QuestionItem[];
    notes?: KnowledgeNote[];
    journals?: JournalEntry[];
    resources?: ResourceItem[];
    breakSessions?: BreakSession[];
    arenaQuestions?: ArenaQuestion[];
    arenaAttempts?: ArenaAttemptRecord[];
    arenaBookmarks?: ArenaBookmark[];
    practiceSets?: PracticeSetRecord[];
    mockAttempts?: MockTestAttemptRecord[];
    notebooks?: NotebookRecord[];
    notebookNotes?: NotebookNoteRecord[];
    paperRepo?: PaperRepositoryEntry[];
    pyqCollections?: PyqCollection[];
    mockPapers?: CustomMockPaper[];
    podMemories?: PodMemoryEntry[];
    intelligenceReports?: WeeklyIntelligenceReport[];
    studentProfile?: StudentProfile;
    settings: AppSettings;
  };
}

export const ACCENT_OPTIONS: Array<{ id: AccentColor; label: string; hex: string }> = [
  { id: 'blue', label: 'Azure', hex: '#3b82f6' },
  { id: 'indigo', label: 'Indigo', hex: '#6366f1' },
  { id: 'teal', label: 'Teal', hex: '#14b8a6' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e' },
];

export const DEFAULT_AUDIO_MIXER: AudioMixerSettings = {
  forest: 0.55,
  rain: 0.75,
  wind: 0.45,
  thunder: 0.5,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  accentColor: 'blue',
  clockFormat: '12h',
  clockShowSeconds: true,
  defaultDailyTargetMinutes: 240,
  weeklyGoalMinutes: 1440,
  monthlyGoalMinutes: 6000,
  defaultRevisionIntervalDays: 7,
  revisionIntervals: [1, 3, 7, 14, 30],
  sidebarCollapsed: false,
  hiddenNavItems: [],
  pomodoro: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    sessionsBeforeLongBreak: 4,
    autoStartBreaks: false,
    autoStartFocus: false,
  },
  soundEnabled: true,
  notificationsEnabled: false,
  celebrationsEnabled: true,
  wallpaperId: 'rain_morning',
  wallpaperBrightness: 0.78,
  wallpaperBlur: 4,
  ambientMotion: true,
  reducedMotion: false,
  environmentSoundEnabled: false,
  environmentMuted: false,
  environmentSoundVolume: 0.35,
  environmentSpeed: 1,
  environmentLowPower: false,
  environmentQuality: 'balanced',
  environmentReflections: true,
  audioMixer: DEFAULT_AUDIO_MIXER,
  studentName: 'Student',
  academicYearLabel: 'CBSE Class 10 · 2026–27',
};
