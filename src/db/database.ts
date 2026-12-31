import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  ArenaAttemptRecord,
  ArenaBookmark,
  ArenaBookmarkCategory,
  ArenaQuestion,
  BackupImportMode,
  BreakSession,
  Chapter,
  CustomMockPaper,
  DailyGoal,
  ExamEvent,
  JournalEntry,
  KnowledgeNote,
  MistakeEntry,
  MockTestAttemptRecord,
  NotebookNoteRecord,
  NotebookRecord,
  PaperRepositoryEntry,
  PersistedTimerState,
  PlannerTask,
  PodMemoryEntry,
  PracticeSetRecord,
  PyqCollection,
  QuestionItem,
  ResourceItem,
  RevisionItem,
  SessionType,
  StoredPaperFile,
  StoredResourceFile,
  StudentProfile,
  StudyOSBackup,
  StudySession,
  Subject,
  TestResult,
  WeeklyIntelligenceReport,
} from '../types/study';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_AUDIO_MIXER,
} from '../types/study';
import { createDefaultStudentProfile, PRIMARY_PROFILE_ID } from '../lib/academicProfile';
import { OFFICIAL_PAPER_CATALOG } from '../data/cbsePaperRepository';
import { createId, getLocalDateKey, shiftDateKey, splitIntervalsByLocalDate } from '../lib/dateUtils';
import { mergeOverlappingIntervals } from '../lib/studyMetrics';

export const DB_NAME = 'STUDY_OS_2027_DB';
export const BACKUP_SCHEMA_VERSION = 9;
const TIMER_LS_KEY = 'study_os_2027_timer_state';
const PRE_RESTORE_SNAPSHOT_KEY = 'study_os_2027_pre_restore_snapshot';

export class StudyOSDatabase extends Dexie {
  subjects!: Table<Subject, string>;
  chapters!: Table<Chapter, string>;
  sessions!: Table<StudySession, string>;
  tasks!: Table<PlannerTask, string>;
  dailyGoals!: Table<DailyGoal, string>;
  testResults!: Table<TestResult, string>;
  revisions!: Table<RevisionItem, string>;
  exams!: Table<ExamEvent, string>;
  mistakes!: Table<MistakeEntry, string>;
  questions!: Table<QuestionItem, string>;
  notes!: Table<KnowledgeNote, string>;
  journals!: Table<JournalEntry, string>;
  resources!: Table<ResourceItem, string>;
  resourceFiles!: Table<StoredResourceFile, string>;
  breakSessions!: Table<BreakSession, string>;
  arenaQuestions!: Table<ArenaQuestion, string>;
  arenaAttempts!: Table<ArenaAttemptRecord, string>;
  arenaBookmarks!: Table<ArenaBookmark, string>;
  practiceSets!: Table<PracticeSetRecord, string>;
  mockAttempts!: Table<MockTestAttemptRecord, string>;
  notebooks!: Table<NotebookRecord, string>;
  notebookNotes!: Table<NotebookNoteRecord, string>;
  paperRepo!: Table<PaperRepositoryEntry, string>;
  paperFiles!: Table<StoredPaperFile, string>;
  pyqCollections!: Table<PyqCollection, string>;
  mockPapers!: Table<CustomMockPaper, string>;
  podMemories!: Table<PodMemoryEntry, string>;
  intelligenceReports!: Table<WeeklyIntelligenceReport, string>;
  profile!: Table<StudentProfile, string>;
  settings!: Table<{ key: string; value: AppSettings }, string>;
  timerState!: Table<{ key: string; value: PersistedTimerState }, string>;

  constructor() {
    super(DB_NAME);

    // Version 1 schema (preserved intact for zero-loss upgrades)
    this.version(1).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      settings: 'key',
      timerState: 'key',
    });

    // Version 2 schema: Revision Centre
    this.version(2).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      settings: 'key',
      timerState: 'key',
    });

    // Version 3 schema: Ultimate Edition academic modules (non-destructive)
    this.version(3).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      exams: 'id, subjectId, date',
      mistakes: 'id, subjectId, chapterId, status, category, createdAt',
      questions: 'id, subjectId, chapterId, difficulty, status, starred, createdAt',
      notes: 'id, subjectId, chapterId, pinned, updatedAt',
      journals: 'date',
      resources: 'id, subjectId, chapterId, type, completed, createdAt',
      settings: 'key',
      timerState: 'key',
    });

    // Version 4 schema: Personal Academic Profile & Exam Progress Memory (non-destructive)
    this.version(4).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      exams: 'id, subjectId, date',
      mistakes: 'id, subjectId, chapterId, status, category, createdAt',
      questions: 'id, subjectId, chapterId, difficulty, status, starred, createdAt',
      notes: 'id, subjectId, chapterId, pinned, updatedAt',
      journals: 'date',
      resources: 'id, subjectId, chapterId, type, completed, createdAt',
      profile: 'id',
      settings: 'key',
      timerState: 'key',
    });

    // Version 5 schema: Separate break tracking (never mixed with study sessions)
    this.version(5).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      exams: 'id, subjectId, date',
      mistakes: 'id, subjectId, chapterId, status, category, createdAt',
      questions: 'id, subjectId, chapterId, difficulty, status, starred, createdAt',
      notes: 'id, subjectId, chapterId, pinned, updatedAt',
      journals: 'date',
      resources: 'id, subjectId, chapterId, type, completed, createdAt',
      breakSessions: 'id, date, startTimestamp, phase',
      profile: 'id',
      settings: 'key',
      timerState: 'key',
    });

    // Version 6 schema: Offline resource binary blobs (non-destructive)
    this.version(6).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      exams: 'id, subjectId, date',
      mistakes: 'id, subjectId, chapterId, status, category, createdAt',
      questions: 'id, subjectId, chapterId, difficulty, status, starred, createdAt',
      notes: 'id, subjectId, chapterId, pinned, updatedAt',
      journals: 'date',
      resources: 'id, subjectId, chapterId, type, completed, createdAt',
      resourceFiles: 'id, resourceId',
      breakSessions: 'id, date, startTimestamp, phase',
      profile: 'id',
      settings: 'key',
      timerState: 'key',
    });

    // Version 7 schema: Complete Learning & Practice Ecosystem (additive & non-destructive)
    this.version(7).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      exams: 'id, subjectId, date',
      mistakes: 'id, subjectId, chapterId, status, category, createdAt',
      questions: 'id, subjectId, chapterId, difficulty, status, starred, createdAt',
      notes: 'id, subjectId, chapterId, pinned, updatedAt',
      journals: 'date',
      resources: 'id, subjectId, chapterId, type, completed, createdAt',
      resourceFiles: 'id, resourceId',
      breakSessions: 'id, date, startTimestamp, phase',
      arenaQuestions: 'id, subjectId, chapterId, origin, examYear, questionType, difficulty, createdAt',
      arenaAttempts: 'id, questionId, subjectId, chapterId, mode, isCorrect, attemptedAt, nextReviewDate',
      arenaBookmarks: 'id, &questionId, subjectId, chapterId, category, createdAt',
      practiceSets: 'id, subjectId, chapterId, mode, status, updatedAt',
      mockAttempts: 'id, subjectId, scope, status, startedAt, completedAt',
      notebooks: 'id, subjectId, category, pinned, updatedAt',
      notebookNotes: 'id, notebookId, subjectId, chapterId, pinned, starred, updatedAt',
      profile: 'id',
      settings: 'key',
      timerState: 'key',
    });

    // Version 8 schema: CBSE PYQ Universe + Paper Repository + Collections + Custom Mock Papers (additive)
    this.version(8).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      exams: 'id, subjectId, date',
      mistakes: 'id, subjectId, chapterId, status, category, createdAt',
      questions: 'id, subjectId, chapterId, difficulty, status, starred, createdAt',
      notes: 'id, subjectId, chapterId, pinned, updatedAt',
      journals: 'date',
      resources: 'id, subjectId, chapterId, type, completed, createdAt',
      resourceFiles: 'id, resourceId',
      breakSessions: 'id, date, startTimestamp, phase',
      arenaQuestions: 'id, subjectId, chapterId, origin, examYear, questionType, difficulty, paperId, createdAt',
      arenaAttempts: 'id, questionId, subjectId, chapterId, mode, isCorrect, attemptedAt, nextReviewDate',
      arenaBookmarks: 'id, &questionId, subjectId, chapterId, category, createdAt',
      practiceSets: 'id, subjectId, chapterId, mode, status, updatedAt',
      mockAttempts: 'id, subjectId, scope, status, paperId, startedAt, completedAt',
      notebooks: 'id, subjectId, category, pinned, updatedAt',
      notebookNotes: 'id, notebookId, subjectId, chapterId, pinned, starred, updatedAt',
      paperRepo: 'id, subjectId, year, paperType, bookmarked, language, updatedAt',
      paperFiles: 'id, &paperId',
      pyqCollections: 'id, name, updatedAt',
      mockPapers: 'id, subjectId, pattern, updatedAt',
      profile: 'id',
      settings: 'key',
      timerState: 'key',
    });

    // Version 9 schema: Phase 7/8 Study Memory & Weekly Intelligence Reports (additive & non-destructive)
    this.version(9).stores({
      subjects: 'id, code, order',
      chapters: 'id, subjectId, status, order',
      sessions: 'id, parentSessionId, date, subjectId, chapterId, startTimestamp, sessionType',
      tasks: 'id, date, dueDate, subjectId, chapterId, priority, completed',
      dailyGoals: 'date',
      testResults: 'id, date, subjectId, chapterId',
      revisions: 'id, chapterId, subjectId, scheduledDate, status',
      exams: 'id, subjectId, date',
      mistakes: 'id, subjectId, chapterId, status, category, createdAt',
      questions: 'id, subjectId, chapterId, difficulty, status, starred, createdAt',
      notes: 'id, subjectId, chapterId, pinned, updatedAt',
      journals: 'date',
      resources: 'id, subjectId, chapterId, type, completed, createdAt',
      resourceFiles: 'id, resourceId',
      breakSessions: 'id, date, startTimestamp, phase',
      arenaQuestions: 'id, subjectId, chapterId, origin, examYear, questionType, difficulty, paperId, createdAt',
      arenaAttempts: 'id, questionId, subjectId, chapterId, mode, isCorrect, attemptedAt, nextReviewDate',
      arenaBookmarks: 'id, &questionId, subjectId, chapterId, category, createdAt',
      practiceSets: 'id, subjectId, chapterId, mode, status, updatedAt',
      mockAttempts: 'id, subjectId, scope, status, paperId, startedAt, completedAt',
      notebooks: 'id, subjectId, category, pinned, updatedAt',
      notebookNotes: 'id, notebookId, subjectId, chapterId, pinned, starred, updatedAt',
      paperRepo: 'id, subjectId, year, paperType, bookmarked, language, updatedAt',
      paperFiles: 'id, &paperId',
      pyqCollections: 'id, name, updatedAt',
      mockPapers: 'id, subjectId, pattern, updatedAt',
      podMemories: 'id, profileId, category, subjectId, pinned, updatedAt',
      intelligenceReports: 'id, weekStartKey, createdAt',
      profile: 'id',
      settings: 'key',
      timerState: 'key',
    });
  }
}

export const db = new StudyOSDatabase();

export const DEFAULT_SUBJECTS: Subject[] = [
  {
    id: 'subj_math_041',
    name: 'Mathematics — Standard (041)',
    code: '041',
    shortName: 'Mathematics',
    color: '#315EEA',
    description: 'Editable starter outline. Review against the official CBSE 2026–27 syllabus.',
    order: 1,
  },
  {
    id: 'subj_science_086',
    name: 'Science',
    code: '086',
    shortName: 'Science',
    color: '#159653',
    description: 'Physics, Chemistry, and Biology. Editable starter outline for CBSE 2026–27.',
    order: 2,
  },
  {
    id: 'subj_sst_087',
    name: 'Social Science',
    code: '087',
    shortName: 'Social Science',
    color: '#D97716',
    description: 'History, Geography, Political Science, and Economics. Editable for 2026–27.',
    order: 3,
  },
  {
    id: 'subj_english_184',
    name: 'English',
    code: '184',
    shortName: 'English',
    color: '#C13D7C',
    description: 'Language & Literature. Editable starter outline for CBSE 2026–27.',
    order: 4,
  },
  {
    id: 'subj_hindi_002',
    name: 'Hindi Course A',
    code: '002',
    shortName: 'Hindi A',
    color: '#8051C9',
    description: 'Kshitij, Kritika, grammar, and writing. Editable starter outline for 2026–27.',
    order: 5,
  },
  {
    id: 'subj_it_402',
    name: 'Information Technology (402)',
    code: '402',
    shortName: 'IT 402',
    color: '#078C99',
    description: 'Employability and subject-specific skills. Editable starter outline for 2026–27.',
    order: 6,
  },
];

const STARTER_CHAPTERS: Record<string, string[]> = {
  subj_math_041: [
    'Real Numbers',
    'Polynomials',
    'Pair of Linear Equations in Two Variables',
    'Quadratic Equations',
    'Arithmetic Progressions',
    'Triangles',
    'Coordinate Geometry',
    'Introduction to Trigonometry',
    'Some Applications of Trigonometry',
    'Circles',
    'Areas Related to Circles',
    'Surface Areas and Volumes',
    'Statistics',
    'Probability',
  ],
  subj_science_086: [
    'Chemical Reactions and Equations',
    'Acids, Bases and Salts',
    'Metals and Non-metals',
    'Carbon and its Compounds',
    'Life Processes',
    'Control and Coordination',
    'How do Organisms Reproduce?',
    'Heredity',
    'Light — Reflection and Refraction',
    'The Human Eye and the Colourful World',
    'Electricity',
    'Magnetic Effects of Electric Current',
    'Our Environment',
  ],
  subj_sst_087: [
    'History: The Rise of Nationalism in Europe',
    'History: Nationalism in India',
    'History: The Making of a Global World',
    'History: Print Culture and the Modern World',
    'Geography: Resources and Development',
    'Geography: Forest and Wildlife Resources',
    'Geography: Water Resources',
    'Geography: Agriculture',
    'Geography: Minerals and Energy Resources',
    'Geography: Manufacturing Industries',
    'Civics: Power-sharing',
    'Civics: Federalism',
    'Civics: Gender, Religion and Caste',
    'Civics: Political Parties',
    'Civics: Outcomes of Democracy',
    'Economics: Development',
    'Economics: Sectors of the Indian Economy',
    'Economics: Money and Credit',
    'Economics: Globalisation and the Indian Economy',
  ],
  subj_english_184: [
    'Reading Comprehension & Unseen Passages',
    'Grammar & Writing Skills',
    'Prose: A Letter to God',
    'Prose: Nelson Mandela — Long Walk to Freedom',
    'Prose: Two Stories about Flying',
    'Prose: From the Diary of Anne Frank',
    'Prose: Glimpses of India',
    'Prose: Mijbil the Otter',
    'Prose: Madam Rides the Bus',
    'Prose: The Sermon at Benares',
    'Prose: The Proposal',
    'Poetry & Footprints Without Feet',
  ],
  subj_hindi_002: [
    'क्षितिज: सूरदास के पद',
    'क्षितिज: राम-लक्ष्मण-परशुराम संवाद',
    'क्षितिज: आत्मकथ्य / उत्साह / अट नहीं रही है',
    'क्षितिज: नेताजी का चश्मा',
    'क्षितिज: बालगोबिन भगत',
    'क्षितिज: लखनवी अंदाज़',
    'कृतिका: माता का अँचल / साना-साना हाथ जोड़ि',
    'व्याकरण एवं रचनात्मक लेखन',
  ],
  subj_it_402: [
    'Employability Skills: Communication & Self-Management',
    'Employability Skills: ICT, Entrepreneurial & Green Skills',
    'Digital Documentation (Advanced)',
    'Electronic Spreadsheet (Advanced)',
    'Database Management System',
    'Maintain Healthy, Safe and Secure Working Environment',
  ],
};

function buildStarterChapters(): Chapter[] {
  const now = Date.now();
  const chapters: Chapter[] = [];
  for (const [subjectId, names] of Object.entries(STARTER_CHAPTERS)) {
    names.forEach((name, idx) => {
      chapters.push({
        id: `ch_${subjectId}_${idx + 1}`,
        subjectId,
        name,
        order: idx + 1,
        status: 'not_started',
        ncertDone: false,
        notesDone: false,
        practiceDone: false,
        pyqDone: false,
        testDone: false,
        personalNotes: '',
        revisionDates: [],
        createdAt: now,
        updatedAt: now,
      });
    });
  }
  return chapters;
}

export function mergeAppSettings(raw?: Partial<AppSettings> | null): AppSettings {
  if (!raw) return DEFAULT_APP_SETTINGS;
  return {
    ...DEFAULT_APP_SETTINGS,
    ...raw,
    pomodoro: {
      ...DEFAULT_APP_SETTINGS.pomodoro,
      ...(raw.pomodoro ?? {}),
    },
    audioMixer: {
      ...DEFAULT_AUDIO_MIXER,
      ...(raw.audioMixer ?? {}),
    },
    revisionIntervals:
      Array.isArray(raw.revisionIntervals) && raw.revisionIntervals.length > 0
        ? raw.revisionIntervals
        : DEFAULT_APP_SETTINGS.revisionIntervals,
    hiddenNavItems: Array.isArray(raw.hiddenNavItems) ? raw.hiddenNavItems : [],
    celebrationsEnabled:
      typeof raw.celebrationsEnabled === 'boolean' ? raw.celebrationsEnabled : true,
  };
}

export const STARTER_NOTEBOOKS: Array<Omit<NotebookRecord, 'createdAt' | 'updatedAt'>> = [
  {
    id: 'nb_math_formulas',
    title: 'Mathematics Formula Book',
    description: 'Trigonometry identities, AP, quadratic roots, mensuration, and coordinate formulas.',
    category: 'formula_book',
    subjectId: 'subj_math_041',
    color: '#315EEA',
    pinned: true,
    isStarter: true,
  },
  {
    id: 'nb_science_revision',
    title: 'Science Revision Notes',
    description: 'Balanced chemical equations, ray diagrams, electricity laws, and biology processes.',
    category: 'revision_notes',
    subjectId: 'subj_science_086',
    color: '#159653',
    pinned: true,
    isStarter: true,
  },
  {
    id: 'nb_sst_dates',
    title: 'SST Important Dates',
    description: 'Chronological timelines, nationalist movements, treaties, and key civics/economics facts.',
    category: 'important_dates',
    subjectId: 'subj_sst_087',
    color: '#D97716',
    pinned: false,
    isStarter: true,
  },
  {
    id: 'nb_english_lit',
    title: 'English Literature Notes',
    description: 'Character sketches, chapter themes, poetic devices, and value-based answer points.',
    category: 'literature',
    subjectId: 'subj_english_184',
    color: '#C13D7C',
    pinned: false,
    isStarter: true,
  },
  {
    id: 'nb_hindi_lit',
    title: 'Hindi Literature Notes',
    description: 'क्षितिज एवं कृतिका पाठ सार, भावार्थ, काव्य सौंदर्य और प्रमुख पात्र परिचय।',
    category: 'literature',
    subjectId: 'subj_hindi_002',
    color: '#8051C9',
    pinned: false,
    isStarter: true,
  },
  {
    id: 'nb_grammar',
    title: 'Grammar Notebook',
    description: 'English & Hindi grammar rules, formal letter formats, analytical paragraphs, and exceptions.',
    category: 'grammar',
    subjectId: 'subj_english_184',
    color: '#078C99',
    pinned: false,
    isStarter: true,
  },
  {
    id: 'nb_pyq_solutions',
    title: 'PYQ Solutions',
    description: 'Step-by-step board paper answers, marking-scheme breakdowns, and key pointers.',
    category: 'pyq_solutions',
    subjectId: null,
    color: '#315EEA',
    pinned: false,
    isStarter: true,
  },
  {
    id: 'nb_mistakes',
    title: 'Mistake Notebook',
    description: 'Errors from mock tests and daily practice with corrected approaches to review before exams.',
    category: 'mistake_notebook',
    subjectId: null,
    color: '#DC2626',
    pinned: false,
    isStarter: true,
  },
];

export async function initializeDatabase(): Promise<void> {
  await db.transaction(
    'rw',
    [db.subjects, db.chapters, db.settings, db.profile, db.notebooks, db.paperRepo],
    async () => {
      const subjectCount = await db.subjects.count();
      if (subjectCount === 0) {
        await db.subjects.bulkPut(DEFAULT_SUBJECTS);
      } else {
        // Non-destructively upgrade legacy default subject colours to the new academic palette
        const legacyColorMap: Record<string, { old: string; next: string; shortName?: string }> = {
          subj_math_041: { old: '#3b82f6', next: '#315EEA', shortName: 'Mathematics' },
          subj_science_086: { old: '#14b8a6', next: '#159653' },
          subj_sst_087: { old: '#f59e0b', next: '#D97716' },
          subj_english_184: { old: '#6366f1', next: '#C13D7C' },
          subj_hindi_002: { old: '#f43f5e', next: '#8051C9' },
          subj_it_402: { old: '#64748b', next: '#078C99', shortName: 'IT 402' },
        };
        for (const [id, map] of Object.entries(legacyColorMap)) {
          const existing = await db.subjects.get(id);
          if (existing && (existing.color ?? '').toLowerCase() === map.old.toLowerCase()) {
            await db.subjects.update(id, {
              color: map.next,
              ...(map.shortName ? { shortName: map.shortName } : {}),
            });
          }
        }
      }
      const chapterCount = await db.chapters.count();
      if (chapterCount === 0 && subjectCount === 0) {
        await db.chapters.bulkPut(buildStarterChapters());
      }
      const existingSettings = await db.settings.get('app');
      if (!existingSettings) {
        await db.settings.put({ key: 'app', value: DEFAULT_APP_SETTINGS });
      }
      const existingProfile = await db.profile.get(PRIMARY_PROFILE_ID);
      if (!existingProfile) {
        const currentSubjects = await db.subjects.orderBy('order').toArray();
        const s = existingSettings?.value ?? DEFAULT_APP_SETTINGS;
        await db.profile.put(
          createDefaultStudentProfile({
            studentName: s.studentName && s.studentName !== 'Student' ? s.studentName : '',
            dailyGoalMinutes: s.defaultDailyTargetMinutes,
            enrolledSubjectIds: currentSubjects.map((subj) => subj.id),
          })
        );
      }
      // Seed starter Digital Notebooks non-destructively (only when empty)
      const notebookCount = await db.notebooks.count();
      if (notebookCount === 0) {
        const now = Date.now();
        await db.notebooks.bulkPut(
          STARTER_NOTEBOOKS.map((nb) => ({
            ...nb,
            createdAt: now,
            updatedAt: now,
          }))
        );
      }
      // Seed official verified CBSE Paper Repository metadata non-destructively
      const paperCount = await db.paperRepo.count();
      if (paperCount === 0) {
        await db.paperRepo.bulkPut(OFFICIAL_PAPER_CATALOG);
      }
    }
  );
}

/**
 * Links a question to the matching Digital Notebook without duplicating note data.
 * Uses tag `qid:<question.id>` as a deduplication key.
 */
export async function addQuestionToDigitalNotes(
  question: ArenaQuestion,
  mode: 'solution' | 'formula' | 'concept' = 'solution'
): Promise<{ created: boolean; noteId: string; notebookTitle: string }> {
  const qTag = `qid:${question.id}`;
  const allNotes = await db.notebookNotes.toArray();
  const existing = allNotes.find((n) => n.tags.includes(qTag));
  if (existing) {
    const nb = await db.notebooks.get(existing.notebookId);
    return {
      created: false,
      noteId: existing.id,
      notebookTitle: nb?.title ?? 'Digital Notes',
    };
  }

  const allNotebooks = await db.notebooks.toArray();
  let targetNotebook =
    (mode === 'formula'
      ? allNotebooks.find((n) => n.category === 'formula_book' && (!n.subjectId || n.subjectId === question.subjectId))
      : allNotebooks.find((n) => n.category === 'pyq_solutions' && (!n.subjectId || n.subjectId === question.subjectId))) ??
    allNotebooks.find((n) => n.subjectId === question.subjectId) ??
    allNotebooks[0];

  const now = Date.now();
  if (!targetNotebook) {
    targetNotebook = {
      id: createId('nb'),
      title: 'PYQ Solutions & Concepts',
      description: 'Auto-linked questions, solutions, and formulas from Study Arena.',
      category: 'pyq_solutions',
      subjectId: question.subjectId,
      color: '#315EEA',
      pinned: true,
      createdAt: now,
      updatedAt: now,
    };
    await db.notebooks.add(targetNotebook);
  }

  const lines: string[] = [
    `## ${question.topic || question.chapterName}`,
    '',
    `**Source:** ${question.sourceLabel}${question.examYear ? ` (${question.examYear})` : ''} · **Marks:** ${question.marks}M`,
    '',
    `**Question:** ${question.question}`,
    '',
  ];
  if (question.formula) {
    lines.push('```formula', question.formula, '```', '');
  }
  lines.push(`**Model Answer:** ${question.answer}`);
  if (question.steps && question.steps.length > 0) {
    lines.push('', '### Step-by-Step Solution', ...question.steps.map((s, idx) => `${idx + 1}. ${s}`));
  }
  if (question.conceptExplanation) {
    lines.push('', `> ${question.conceptExplanation}`);
  }
  if (question.importantPoints && question.importantPoints.length > 0) {
    lines.push('', '### Key Points', ...question.importantPoints.map((p) => `- ${p}`));
  }

  const titlePrefix = mode === 'formula' ? 'Formula' : mode === 'concept' ? 'Concept' : 'Solution';
  const note: NotebookNoteRecord = {
    id: createId('note'),
    notebookId: targetNotebook.id,
    subjectId: question.subjectId,
    chapterId: question.chapterId,
    folderName: question.chapterName || 'General',
    title: `[${titlePrefix}] ${question.topic || question.question.slice(0, 48)}`,
    content: lines.join('\n'),
    highlights: [],
    tags: [qTag, mode, question.questionType, ...(question.examYear ? [`pyq-${question.examYear}`] : [])],
    pinned: false,
    starred: false,
    versions: [],
    createdAt: now,
    updatedAt: now,
  };
  await db.notebookNotes.add(note);
  return { created: true, noteId: note.id, notebookTitle: targetNotebook.title };
}

/** Deduplicated bookmark helper for Personal Question Bank */
export async function upsertArenaBookmark(params: {
  question: ArenaQuestion;
  category: ArenaBookmarkCategory;
  tags?: string[];
  personalExplanation?: string;
  attachedNoteId?: string | null;
  reminderDate?: string | null;
}): Promise<ArenaBookmark> {
  const now = Date.now();
  return await db.transaction('rw', [db.arenaBookmarks], async () => {
    const existing = await db.arenaBookmarks
      .where('questionId')
      .equals(params.question.id)
      .first();
    if (existing) {
      const updated: ArenaBookmark = {
        ...existing,
        category: params.category,
        tags: params.tags ?? existing.tags,
        personalExplanation: params.personalExplanation ?? existing.personalExplanation,
        attachedNoteId:
          params.attachedNoteId !== undefined ? params.attachedNoteId : existing.attachedNoteId,
        reminderDate:
          params.reminderDate !== undefined ? params.reminderDate : existing.reminderDate,
        questionSnapshot: params.question,
        updatedAt: now,
      };
      await db.arenaBookmarks.put(updated);
      return updated;
    }
    const fresh: ArenaBookmark = {
      id: createId('abm'),
      questionId: params.question.id,
      subjectId: params.question.subjectId,
      chapterId: params.question.chapterId,
      category: params.category,
      tags: params.tags ?? [],
      personalExplanation: params.personalExplanation ?? '',
      attachedNoteId: params.attachedNoteId ?? null,
      reminderDate: params.reminderDate ?? null,
      createdAt: now,
      updatedAt: now,
      questionSnapshot: params.question,
    };
    await db.arenaBookmarks.add(fresh);
    return fresh;
  });
}

/** Record an attempt with real spaced-repetition scheduling (never marks mastered on open) */
export async function recordArenaAttempt(params: {
  question: ArenaQuestion;
  mode: ArenaAttemptRecord['mode'];
  sessionId?: string | null;
  selectedOptionIndex?: number | null;
  writtenResponse?: string;
  isCorrect: boolean | null;
  subjectiveEval?: ArenaAttemptRecord['subjectiveEval'];
  marksAwarded: number | null;
  timeSpentSeconds: number;
  revisionIntervals?: number[];
}): Promise<ArenaAttemptRecord> {
  const intervals =
    params.revisionIntervals && params.revisionIntervals.length > 0
      ? params.revisionIntervals
      : [1, 3, 7, 14, 30];
  const today = getLocalDateKey();
  const isObjective =
    params.question.questionType === 'mcq' || params.question.questionType === 'assertion_reason';

  return await db.transaction('rw', [db.arenaAttempts], async () => {
    const previousAttempts = await db.arenaAttempts
      .where('questionId')
      .equals(params.question.id)
      .toArray();
    const last = previousAttempts.sort((a, b) => b.attemptedAt - a.attemptedAt)[0];

    let nextStep = last?.intervalStep ?? 0;
    let streak = last?.correctStreak ?? 0;
    let nextReviewDate: string | null = null;
    let mastered = false;

    if (params.isCorrect === true) {
      streak += 1;
      nextStep = Math.min(intervals.length - 1, (last?.correctStreak ? nextStep + 1 : 0));
      nextReviewDate = shiftDateKey(today, intervals[nextStep] ?? 7);
      // Require at least 2 consecutive correct attempts to mark a question mastered
      mastered = streak >= 2;
    } else if (params.isCorrect === false) {
      streak = 0;
      nextStep = 0;
      nextReviewDate = shiftDateKey(today, intervals[0] ?? 1);
      mastered = false;
    } else {
      // Un-evaluated subjective answer — schedule review without auto-marking mastered
      nextReviewDate = shiftDateKey(today, intervals[0] ?? 1);
      mastered = false;
    }

    const record: ArenaAttemptRecord = {
      id: createId('aatt'),
      questionId: params.question.id,
      subjectId: params.question.subjectId,
      chapterId: params.question.chapterId,
      topic: params.question.topic,
      questionType: params.question.questionType,
      origin: params.question.origin,
      examYear: params.question.examYear,
      mode: params.mode,
      sessionId: params.sessionId ?? null,
      selectedOptionIndex: params.selectedOptionIndex ?? null,
      writtenResponse: params.writtenResponse,
      isObjective,
      isCorrect: params.isCorrect,
      subjectiveEval: params.subjectiveEval,
      marksAwarded: params.marksAwarded,
      maxMarks: params.question.marks,
      timeSpentSeconds: Math.max(0, Math.round(params.timeSpentSeconds)),
      attemptedAt: Date.now(),
      intervalStep: nextStep,
      nextReviewDate,
      correctStreak: streak,
      mastered,
    };

    await db.arenaAttempts.add(record);
    return record;
  });
}

export async function getStudentProfile(): Promise<StudentProfile> {
  const existing = await db.profile.get(PRIMARY_PROFILE_ID);
  if (existing) return existing;
  const subjects = await db.subjects.orderBy('order').toArray();
  const s = await getAppSettings();
  return createDefaultStudentProfile({
    studentName: s.studentName && s.studentName !== 'Student' ? s.studentName : '',
    dailyGoalMinutes: s.defaultDailyTargetMinutes,
    enrolledSubjectIds: subjects.map((subj) => subj.id),
  });
}

export async function saveStudentProfile(
  patch: Partial<Omit<StudentProfile, 'id' | 'createdAt'>>
): Promise<StudentProfile> {
  const current = await getStudentProfile();
  const next: StudentProfile = {
    ...current,
    ...patch,
    id: PRIMARY_PROFILE_ID,
    updatedAt: Date.now(),
  };
  await db.transaction('rw', [db.profile, db.settings], async () => {
    await db.profile.put(next);
    const settingsPatch: Partial<AppSettings> = {};
    if (next.studentName.trim()) {
      settingsPatch.studentName = next.studentName.trim();
    }
    if (next.board && next.className && next.academicSession) {
      settingsPatch.academicYearLabel = `${next.board} ${next.className} · ${next.academicSession}`;
    }
    if (Number.isFinite(next.dailyGoalMinutes) && next.dailyGoalMinutes >= 15) {
      settingsPatch.defaultDailyTargetMinutes = Math.round(next.dailyGoalMinutes);
    }
    if (Object.keys(settingsPatch).length > 0) {
      const existingSettings = await db.settings.get('app');
      const merged = mergeAppSettings({
        ...(existingSettings?.value ?? DEFAULT_APP_SETTINGS),
        ...settingsPatch,
      });
      await db.settings.put({ key: 'app', value: merged });
    }
  });
  return next;
}

export async function getAppSettings(): Promise<AppSettings> {
  const record = await db.settings.get('app');
  return mergeAppSettings(record?.value);
}

export async function updateAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getAppSettings();
  const next = mergeAppSettings({
    ...current,
    ...patch,
    pomodoro: {
      ...current.pomodoro,
      ...(patch.pomodoro ?? {}),
    },
    audioMixer: {
      ...current.audioMixer,
      ...(patch.audioMixer ?? {}),
    },
  });
  await db.settings.put({ key: 'app', value: next });
  return next;
}

export async function savePersistedTimerState(state: PersistedTimerState | null): Promise<void> {
  if (state === null) {
    try {
      localStorage.removeItem(TIMER_LS_KEY);
    } catch {
      // ignore storage quota errors
    }
    await db.timerState.delete('active');
    return;
  }
  try {
    localStorage.setItem(TIMER_LS_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
  await db.timerState.put({ key: 'active', value: state });
}

export async function loadPersistedTimerState(): Promise<PersistedTimerState | null> {
  const dbRecord = await db.timerState.get('active');
  let lsState: PersistedTimerState | null = null;
  try {
    const raw = localStorage.getItem(TIMER_LS_KEY);
    if (raw) {
      lsState = JSON.parse(raw) as PersistedTimerState;
    }
  } catch {
    lsState = null;
  }

  let picked: PersistedTimerState | null = null;
  if (dbRecord?.value && lsState) {
    picked = (lsState.updatedAt ?? 0) > (dbRecord.value.updatedAt ?? 0) ? lsState : dbRecord.value;
  } else {
    picked = dbRecord?.value ?? lsState ?? null;
  }

  if (picked && !picked.mode) {
    picked = { ...picked, mode: 'pomodoro' };
  }
  return picked;
}

export async function recordFocusSessionAtomic(params: {
  sessionId: string;
  intervals: Array<{ start: number; end: number }>;
  subjectId: string;
  chapterId: string | null;
  sessionType?: SessionType;
  completionStatus: 'completed' | 'partial' | 'interrupted';
  pausedDurationSeconds?: number;
  notes?: string;
}): Promise<StudySession[]> {
  const mergedIntervals = mergeOverlappingIntervals(params.intervals);
  const slices = splitIntervalsByLocalDate(mergedIntervals);
  if (slices.length === 0) return [];

  const totalSeconds = slices.reduce((acc, s) => acc + s.durationSeconds, 0);
  if (totalSeconds < 5) return [];

  const safePausedSeconds = Math.max(0, Math.round(params.pausedDurationSeconds ?? 0));

  return await db.transaction('rw', [db.sessions, db.subjects, db.chapters], async () => {
    const existingById = await db.sessions.get(params.sessionId);
    if (existingById) return [existingById];

    const existingParts = await db.sessions
      .where('parentSessionId')
      .equals(params.sessionId)
      .toArray();
    if (existingParts.length > 0) return existingParts;

    const subject = await db.subjects.get(params.subjectId);
    const chapter = params.chapterId ? await db.chapters.get(params.chapterId) : undefined;
    const now = Date.now();

    const records: StudySession[] = slices.map((slice, idx) => ({
      id: slices.length === 1 ? params.sessionId : `${params.sessionId}_d${idx + 1}`,
      parentSessionId: slices.length > 1 ? params.sessionId : undefined,
      date: slice.date,
      startTimestamp: slice.startTimestamp,
      endTimestamp: slice.endTimestamp,
      durationSeconds: slice.durationSeconds,
      // Store total paused time once on the final slice so summing across slices never double-counts
      pausedDurationSeconds: idx === slices.length - 1 ? safePausedSeconds : 0,
      subjectId: params.subjectId,
      subjectName: subject?.name ?? 'Unknown Subject',
      chapterId: chapter ? chapter.id : null,
      chapterName: chapter ? chapter.name : '',
      sessionType: params.sessionType ?? 'focus',
      completionStatus: params.completionStatus,
      notes: (params.notes ?? '').trim(),
      createdAt: now,
    }));

    await db.sessions.bulkAdd(records);
    if (chapter) {
      const latestEnd = Math.max(...records.map((r) => r.endTimestamp));
      await db.chapters.update(chapter.id, {
        lastStudiedAt: Math.max(chapter.lastStudiedAt ?? 0, latestEnd),
        updatedAt: now,
      });
    }
    return records;
  });
}

export async function recordBreakSessionAtomic(params: {
  breakId: string;
  phase: 'short_break' | 'long_break';
  intervals: Array<{ start: number; end: number }>;
}): Promise<BreakSession[]> {
  const merged = mergeOverlappingIntervals(params.intervals);
  const slices = splitIntervalsByLocalDate(merged);
  if (slices.length === 0) return [];
  const totalSeconds = slices.reduce((acc, s) => acc + s.durationSeconds, 0);
  if (totalSeconds < 5) return [];

  return await db.transaction('rw', [db.breakSessions], async () => {
    const existing = await db.breakSessions.get(params.breakId);
    if (existing) return [existing];

    const now = Date.now();
    const records: BreakSession[] = slices.map((slice, idx) => ({
      id: slices.length === 1 ? params.breakId : `${params.breakId}_d${idx + 1}`,
      date: slice.date,
      phase: params.phase,
      startTimestamp: slice.startTimestamp,
      endTimestamp: slice.endTimestamp,
      durationSeconds: slice.durationSeconds,
      createdAt: now,
    }));
    await db.breakSessions.bulkPut(records);
    return records;
  });
}

export async function addManualSession(input: {
  date: string;
  subjectId: string;
  chapterId: string | null;
  durationMinutes: number;
  startTimeHHMM?: string;
  notes?: string;
}): Promise<StudySession> {
  const durationSeconds = Math.max(60, Math.round(input.durationMinutes * 60));
  const [y, m, d] = input.date.split('-').map(Number);
  const [hh, mm] = (input.startTimeHHMM || '16:00').split(':').map(Number);
  const startTimestamp = new Date(
    y,
    m - 1,
    d,
    Number.isFinite(hh) ? hh : 16,
    Number.isFinite(mm) ? mm : 0
  ).getTime();
  const endTimestamp = startTimestamp + durationSeconds * 1000;

  const subject = await db.subjects.get(input.subjectId);
  const chapter = input.chapterId ? await db.chapters.get(input.chapterId) : undefined;

  const record: StudySession = {
    id: createId('manual'),
    date: input.date,
    startTimestamp,
    endTimestamp,
    durationSeconds,
    subjectId: input.subjectId,
    subjectName: subject?.name ?? 'Unknown Subject',
    chapterId: chapter ? chapter.id : null,
    chapterName: chapter ? chapter.name : '',
    sessionType: 'manual',
    completionStatus: 'completed',
    notes: (input.notes ?? '').trim(),
    createdAt: Date.now(),
  };
  await db.transaction('rw', [db.sessions, db.chapters], async () => {
    await db.sessions.add(record);
    if (chapter) {
      await db.chapters.update(chapter.id, {
        lastStudiedAt: Math.max(chapter.lastStudiedAt ?? 0, endTimestamp),
        updatedAt: Date.now(),
      });
    }
  });
  return record;
}

export async function scheduleRevision(input: {
  subjectId: string;
  chapterId: string;
  scheduledDate: string;
  intervalDays: number;
  notes?: string;
}): Promise<RevisionItem> {
  const item: RevisionItem = {
    id: createId('rev'),
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    scheduledDate: input.scheduledDate,
    intervalDays: Math.max(1, Math.round(input.intervalDays)),
    status: 'pending',
    notes: (input.notes ?? '').trim(),
    completedAt: null,
    createdAt: Date.now(),
  };
  await db.revisions.add(item);
  return item;
}

export async function completeRevisionItem(
  item: RevisionItem,
  scheduleNextDays?: number
): Promise<void> {
  const today = getLocalDateKey();
  await db.transaction('rw', [db.revisions, db.chapters], async () => {
    await db.revisions.update(item.id, {
      status: 'completed',
      completedAt: Date.now(),
    });
    const chapter = await db.chapters.get(item.chapterId);
    if (chapter && !chapter.revisionDates.includes(today)) {
      const nextDates = [...chapter.revisionDates, today].sort();
      await db.chapters.update(chapter.id, {
        revisionDates: nextDates,
        updatedAt: Date.now(),
      });
    }
    if (scheduleNextDays && scheduleNextDays >= 1) {
      await db.revisions.add({
        id: createId('rev'),
        subjectId: item.subjectId,
        chapterId: item.chapterId,
        scheduledDate: shiftDateKey(today, Math.round(scheduleNextDays)),
        intervalDays: Math.round(scheduleNextDays),
        status: 'pending',
        notes: item.notes,
        completedAt: null,
        createdAt: Date.now(),
      });
    }
  });
}

export async function setDailyTargetMinutes(dateKey: string, targetMinutes: number): Promise<void> {
  const clamped = Math.min(1440, Math.max(15, Math.round(targetMinutes)));
  await db.dailyGoals.put({ date: dateKey, targetMinutes: clamped });
}

export async function deleteResourceWithFile(resourceId: string): Promise<void> {
  await db.transaction('rw', [db.resources, db.resourceFiles], async () => {
    await db.resourceFiles.where('resourceId').equals(resourceId).delete();
    await db.resources.delete(resourceId);
  });
}

export async function exportFullBackup(): Promise<StudyOSBackup> {
  const [
    subjects,
    chapters,
    sessions,
    tasks,
    dailyGoals,
    testResults,
    revisions,
    exams,
    mistakes,
    questions,
    notes,
    journals,
    resources,
    breakSessions,
    arenaQuestions,
    arenaAttempts,
    arenaBookmarks,
    practiceSets,
    mockAttempts,
    notebooks,
    notebookNotes,
    paperRepo,
    pyqCollections,
    mockPapers,
    podMemories,
    intelligenceReports,
    studentProfile,
    settings,
  ] = await Promise.all([
    db.subjects.orderBy('order').toArray(),
    db.chapters.toArray(),
    db.sessions.toArray(),
    db.tasks.toArray(),
    db.dailyGoals.toArray(),
    db.testResults.toArray(),
    db.revisions.toArray(),
    db.exams.toArray(),
    db.mistakes.toArray(),
    db.questions.toArray(),
    db.notes.toArray(),
    db.journals.toArray(),
    db.resources.toArray(),
    db.breakSessions.toArray(),
    db.arenaQuestions.toArray(),
    db.arenaAttempts.toArray(),
    db.arenaBookmarks.toArray(),
    db.practiceSets.toArray(),
    db.mockAttempts.toArray(),
    db.notebooks.toArray(),
    db.notebookNotes.toArray(),
    db.paperRepo.toArray(),
    db.pyqCollections.toArray(),
    db.mockPapers.toArray(),
    db.podMemories.toArray(),
    db.intelligenceReports.toArray(),
    db.profile.get(PRIMARY_PROFILE_ID),
    getAppSettings(),
  ]);

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'STUDY_OS_2027',
    data: {
      subjects,
      chapters,
      sessions,
      tasks,
      dailyGoals,
      testResults,
      revisions,
      exams,
      mistakes,
      questions,
      notes,
      journals,
      resources,
      breakSessions,
      arenaQuestions,
      arenaAttempts,
      arenaBookmarks,
      practiceSets,
      mockAttempts,
      notebooks,
      notebookNotes,
      paperRepo,
      pyqCollections,
      mockPapers,
      podMemories,
      intelligenceReports,
      studentProfile: studentProfile ?? undefined,
      settings,
    },
  };
}

export interface BackupValidationResult {
  valid: boolean;
  error?: string;
  backup?: StudyOSBackup;
  summary?: {
    schemaVersion: number;
    subjects: number;
    chapters: number;
    sessions: number;
    tasks: number;
    revisions: number;
    testResults: number;
    exams: number;
    mistakes: number;
    questions: number;
    notes: number;
    journals: number;
    resources: number;
    breakSessions: number;
    podMemories?: number;
    intelligenceReports?: number;
    duplicateIdsInFile: number;
    hasProfile: boolean;
    exportedAt: string;
  };
}

const OPTIONAL_ARRAYS = [
  'revisions',
  'exams',
  'mistakes',
  'questions',
  'notes',
  'journals',
  'resources',
  'breakSessions',
  'arenaQuestions',
  'arenaAttempts',
  'arenaBookmarks',
  'practiceSets',
  'mockAttempts',
  'notebooks',
  'notebookNotes',
  'paperRepo',
  'pyqCollections',
  'mockPapers',
  'podMemories',
  'intelligenceReports',
] as const;

export function validateBackupJson(rawText: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, error: 'File is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'Backup structure is empty or invalid.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (
    obj.app !== 'STUDY_OS_2027' ||
    typeof obj.schemaVersion !== 'number' ||
    !obj.data ||
    typeof obj.data !== 'object'
  ) {
    return { valid: false, error: 'This file is not a recognized STUDY OS 2027 backup.' };
  }

  if (obj.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return { valid: false, error: 'This backup was created with a newer schema version.' };
  }

  const data = obj.data as Record<string, unknown>;
  const requiredArrays = [
    'subjects',
    'chapters',
    'sessions',
    'tasks',
    'dailyGoals',
    'testResults',
  ] as const;
  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      return { valid: false, error: `Backup is missing valid "${key}" records.` };
    }
  }
  for (const key of OPTIONAL_ARRAYS) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      return { valid: false, error: `Backup contains malformed "${key}" records.` };
    }
  }

  const subjects = data.subjects as Subject[];
  if (subjects.some((s) => !s || typeof s.id !== 'string' || typeof s.name !== 'string')) {
    return { valid: false, error: 'One or more subject records are malformed.' };
  }
  const chapters = data.chapters as Chapter[];
  if (
    chapters.some(
      (c) => !c || typeof c.id !== 'string' || typeof c.subjectId !== 'string' || typeof c.name !== 'string'
    )
  ) {
    return { valid: false, error: 'One or more chapter records are malformed.' };
  }
  const sessions = data.sessions as StudySession[];
  if (
    sessions.some(
      (s) =>
        !s ||
        typeof s.id !== 'string' ||
        typeof s.date !== 'string' ||
        typeof s.durationSeconds !== 'number' ||
        !Number.isFinite(s.durationSeconds) ||
        s.durationSeconds < 0
    )
  ) {
    return { valid: false, error: 'One or more session records are malformed.' };
  }
  const tasks = data.tasks as PlannerTask[];
  if (tasks.some((t) => !t || typeof t.id !== 'string' || typeof t.title !== 'string')) {
    return { valid: false, error: 'One or more task records are malformed.' };
  }
  const dailyGoals = data.dailyGoals as DailyGoal[];
  if (
    dailyGoals.some(
      (g) => !g || typeof g.date !== 'string' || typeof g.targetMinutes !== 'number' || g.targetMinutes <= 0
    )
  ) {
    return { valid: false, error: 'One or more daily goal records are malformed.' };
  }
  const testResults = data.testResults as TestResult[];
  if (testResults.some((t) => !t || typeof t.id !== 'string' || typeof t.title !== 'string')) {
    return { valid: false, error: 'One or more test score records are malformed.' };
  }

  if (
    data.studentProfile !== undefined &&
    (!data.studentProfile ||
      typeof data.studentProfile !== 'object' ||
      (data.studentProfile as Record<string, unknown>).id !== PRIMARY_PROFILE_ID)
  ) {
    return { valid: false, error: 'Backup contains a malformed student profile record.' };
  }

  const countDuplicates = (items: Array<{ id?: string }> | undefined) => {
    if (!items) return 0;
    const seen = new Set<string>();
    let dups = 0;
    for (const item of items) {
      if (item && typeof item.id === 'string') {
        if (seen.has(item.id)) dups += 1;
        else seen.add(item.id);
      }
    }
    return dups;
  };

  const backup = parsed as StudyOSBackup;
  const duplicateIdsInFile =
    countDuplicates(backup.data.subjects) +
    countDuplicates(backup.data.chapters) +
    countDuplicates(backup.data.sessions) +
    countDuplicates(backup.data.tasks) +
    countDuplicates(backup.data.revisions) +
    countDuplicates(backup.data.exams) +
    countDuplicates(backup.data.breakSessions);

  return {
    valid: true,
    backup,
    summary: {
      schemaVersion: backup.schemaVersion,
      subjects: backup.data.subjects.length,
      chapters: backup.data.chapters.length,
      sessions: backup.data.sessions.length,
      tasks: backup.data.tasks.length,
      revisions: backup.data.revisions?.length ?? 0,
      testResults: backup.data.testResults.length,
      exams: backup.data.exams?.length ?? 0,
      mistakes: backup.data.mistakes?.length ?? 0,
      questions: backup.data.questions?.length ?? 0,
      notes: backup.data.notes?.length ?? 0,
      journals: backup.data.journals?.length ?? 0,
      resources: backup.data.resources?.length ?? 0,
      breakSessions: backup.data.breakSessions?.length ?? 0,
      podMemories: backup.data.podMemories?.length ?? 0,
      intelligenceReports: backup.data.intelligenceReports?.length ?? 0,
      duplicateIdsInFile,
      hasProfile: Boolean(backup.data.studentProfile),
      exportedAt: backup.exportedAt || 'Unknown date',
    },
  };
}

export interface BackupDiffSummary {
  newRecords: number;
  existingDuplicates: number;
  sessionsNew: number;
  sessionsDuplicate: number;
  chaptersNew: number;
  chaptersDuplicate: number;
  revisionsNew: number;
  revisionsDuplicate: number;
}

export async function analyzeBackupDiff(backup: StudyOSBackup): Promise<BackupDiffSummary> {
  const [
    subjectKeys,
    chapterKeys,
    sessionKeys,
    taskKeys,
    goalKeys,
    testKeys,
    revKeys,
    examKeys,
    mistakeKeys,
    questionKeys,
    noteKeys,
    journalKeys,
    resourceKeys,
    breakKeys,
    arenaQuestionKeys,
    arenaAttemptKeys,
    arenaBookmarkKeys,
    practiceSetKeys,
    mockAttemptKeys,
    notebookKeys,
    notebookNoteKeys,
    paperRepoKeys,
    pyqCollectionKeys,
    mockPaperKeys,
    podMemoryKeys,
    intelligenceReportKeys,
  ] = await Promise.all([
    db.subjects.toCollection().primaryKeys(),
    db.chapters.toCollection().primaryKeys(),
    db.sessions.toCollection().primaryKeys(),
    db.tasks.toCollection().primaryKeys(),
    db.dailyGoals.toCollection().primaryKeys(),
    db.testResults.toCollection().primaryKeys(),
    db.revisions.toCollection().primaryKeys(),
    db.exams.toCollection().primaryKeys(),
    db.mistakes.toCollection().primaryKeys(),
    db.questions.toCollection().primaryKeys(),
    db.notes.toCollection().primaryKeys(),
    db.journals.toCollection().primaryKeys(),
    db.resources.toCollection().primaryKeys(),
    db.breakSessions.toCollection().primaryKeys(),
    db.arenaQuestions.toCollection().primaryKeys(),
    db.arenaAttempts.toCollection().primaryKeys(),
    db.arenaBookmarks.toCollection().primaryKeys(),
    db.practiceSets.toCollection().primaryKeys(),
    db.mockAttempts.toCollection().primaryKeys(),
    db.notebooks.toCollection().primaryKeys(),
    db.notebookNotes.toCollection().primaryKeys(),
    db.paperRepo.toCollection().primaryKeys(),
    db.pyqCollections.toCollection().primaryKeys(),
    db.mockPapers.toCollection().primaryKeys(),
    db.podMemories.toCollection().primaryKeys(),
    db.intelligenceReports.toCollection().primaryKeys(),
  ]);

  const count = <T extends { id?: string; date?: string }>(
    arr: T[] | undefined,
    existing: Array<string>,
    keyFn: (x: T) => string
  ) => {
    const set = new Set(existing);
    const seenInFile = new Set<string>();
    let n = 0;
    let d = 0;
    for (const item of arr ?? []) {
      const k = keyFn(item);
      if (set.has(k) || seenInFile.has(k)) d += 1;
      else n += 1;
      seenInFile.add(k);
    }
    return { n, d };
  };

  const subj = count(backup.data.subjects, subjectKeys, (x) => x.id!);
  const chap = count(backup.data.chapters, chapterKeys, (x) => x.id!);
  const sess = count(backup.data.sessions, sessionKeys, (x) => x.id!);
  const task = count(backup.data.tasks, taskKeys, (x) => x.id!);
  const goal = count(backup.data.dailyGoals, goalKeys, (x) => x.date!);
  const test = count(backup.data.testResults, testKeys, (x) => x.id!);
  const rev = count(backup.data.revisions, revKeys, (x) => x.id!);
  const exam = count(backup.data.exams, examKeys, (x) => x.id!);
  const mist = count(backup.data.mistakes, mistakeKeys, (x) => x.id!);
  const ques = count(backup.data.questions, questionKeys, (x) => x.id!);
  const note = count(backup.data.notes, noteKeys, (x) => x.id!);
  const jour = count(backup.data.journals, journalKeys, (x) => x.date!);
  const reso = count(backup.data.resources, resourceKeys, (x) => x.id!);
  const brks = count(backup.data.breakSessions, breakKeys, (x) => x.id!);
  const arenaQ = count(backup.data.arenaQuestions, arenaQuestionKeys, (x) => x.id!);
  const arenaA = count(backup.data.arenaAttempts, arenaAttemptKeys, (x) => x.id!);
  const arenaB = count(backup.data.arenaBookmarks, arenaBookmarkKeys, (x) => x.id!);
  const pSets = count(backup.data.practiceSets, practiceSetKeys, (x) => x.id!);
  const mocks = count(backup.data.mockAttempts, mockAttemptKeys, (x) => x.id!);
  const nbs = count(backup.data.notebooks, notebookKeys, (x) => x.id!);
  const nbNotes = count(backup.data.notebookNotes, notebookNoteKeys, (x) => x.id!);
  const papers = count(backup.data.paperRepo, paperRepoKeys, (x) => x.id!);
  const colls = count(backup.data.pyqCollections, pyqCollectionKeys, (x) => x.id!);
  const mPapers = count(backup.data.mockPapers, mockPaperKeys, (x) => x.id!);
  const podMems = count(backup.data.podMemories, podMemoryKeys, (x) => x.id!);
  const intelReps = count(backup.data.intelligenceReports, intelligenceReportKeys, (x) => x.id!);

  const newRecords =
    subj.n +
    chap.n +
    sess.n +
    task.n +
    goal.n +
    test.n +
    rev.n +
    exam.n +
    mist.n +
    ques.n +
    note.n +
    jour.n +
    reso.n +
    brks.n +
    arenaQ.n +
    arenaA.n +
    arenaB.n +
    pSets.n +
    mocks.n +
    nbs.n +
    nbNotes.n +
    papers.n +
    colls.n +
    mPapers.n +
    podMems.n +
    intelReps.n;
  const existingDuplicates =
    subj.d +
    chap.d +
    sess.d +
    task.d +
    goal.d +
    test.d +
    rev.d +
    exam.d +
    mist.d +
    ques.d +
    note.d +
    jour.d +
    reso.d +
    brks.d +
    arenaQ.d +
    arenaA.d +
    arenaB.d +
    pSets.d +
    mocks.d +
    nbs.d +
    nbNotes.d +
    papers.d +
    colls.d +
    mPapers.d +
    podMems.d +
    intelReps.d;

  return {
    newRecords,
    existingDuplicates,
    sessionsNew: sess.n,
    sessionsDuplicate: sess.d,
    chaptersNew: chap.n,
    chaptersDuplicate: chap.d,
    revisionsNew: rev.n,
    revisionsDuplicate: rev.d,
  };
}

export async function restoreFullBackup(
  backup: StudyOSBackup,
  mode: BackupImportMode = 'replace'
): Promise<{ imported: number; skippedDuplicates: number }> {
  // Automatic reversible safety snapshot before destructive replace operations
  if (mode === 'replace') {
    try {
      const snapshot = await exportFullBackup();
      localStorage.setItem(PRE_RESTORE_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota restrictions without blocking explicit user restore
    }
  }

  const dedupeByKey = <T>(items: T[] | undefined, keyFn: (x: T) => string): T[] => {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const item of items ?? []) {
      const k = keyFn(item);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(item);
    }
    return out;
  };

  return await db.transaction(
    'rw',
    [
      db.subjects,
      db.chapters,
      db.sessions,
      db.tasks,
      db.dailyGoals,
      db.testResults,
      db.revisions,
      db.exams,
      db.mistakes,
      db.questions,
      db.notes,
      db.journals,
      db.resources,
      db.breakSessions,
      db.arenaQuestions,
      db.arenaAttempts,
      db.arenaBookmarks,
      db.practiceSets,
      db.mockAttempts,
      db.notebooks,
      db.notebookNotes,
      db.paperRepo,
      db.pyqCollections,
      db.mockPapers,
      db.podMemories,
      db.intelligenceReports,
      db.profile,
      db.settings,
    ],
    async () => {
      if (mode === 'merge') {
        let imported = 0;
        let skippedDuplicates = 0;

        const mergeTable = async <T>(
          table: Table<T, string>,
          rawItems: T[] | undefined,
          keyFn: (x: T) => string
        ) => {
          const items = dedupeByKey(rawItems, keyFn);
          if (items.length === 0) return;
          const existingKeys = new Set(await table.toCollection().primaryKeys());
          const fresh = items.filter((item) => !existingKeys.has(keyFn(item)));
          skippedDuplicates += items.length - fresh.length;
          if (fresh.length > 0) {
            await table.bulkAdd(fresh);
            imported += fresh.length;
          }
        };

        await mergeTable(db.subjects, backup.data.subjects, (x) => x.id);
        await mergeTable(db.chapters, backup.data.chapters, (x) => x.id);
        await mergeTable(db.sessions, backup.data.sessions, (x) => x.id);
        await mergeTable(db.tasks, backup.data.tasks, (x) => x.id);
        await mergeTable(db.dailyGoals, backup.data.dailyGoals, (x) => x.date);
        await mergeTable(db.testResults, backup.data.testResults, (x) => x.id);
        await mergeTable(db.revisions, backup.data.revisions, (x) => x.id);
        await mergeTable(db.exams, backup.data.exams, (x) => x.id);
        await mergeTable(db.mistakes, backup.data.mistakes, (x) => x.id);
        await mergeTable(db.questions, backup.data.questions, (x) => x.id);
        await mergeTable(db.notes, backup.data.notes, (x) => x.id);
        await mergeTable(db.journals, backup.data.journals, (x) => x.date);
        await mergeTable(db.resources, backup.data.resources, (x) => x.id);
        await mergeTable(db.breakSessions, backup.data.breakSessions, (x) => x.id);
        await mergeTable(db.arenaQuestions, backup.data.arenaQuestions, (x) => x.id);
        await mergeTable(db.arenaAttempts, backup.data.arenaAttempts, (x) => x.id);
        await mergeTable(db.arenaBookmarks, backup.data.arenaBookmarks, (x) => x.questionId);
        await mergeTable(db.practiceSets, backup.data.practiceSets, (x) => x.id);
        await mergeTable(db.mockAttempts, backup.data.mockAttempts, (x) => x.id);
        await mergeTable(db.notebooks, backup.data.notebooks, (x) => x.id);
        await mergeTable(db.notebookNotes, backup.data.notebookNotes, (x) => x.id);
        await mergeTable(db.paperRepo, backup.data.paperRepo, (x) => x.id);
        await mergeTable(db.pyqCollections, backup.data.pyqCollections, (x) => x.id);
        await mergeTable(db.mockPapers, backup.data.mockPapers, (x) => x.id);
        await mergeTable(db.podMemories, backup.data.podMemories, (x) => x.id);
        await mergeTable(db.intelligenceReports, backup.data.intelligenceReports, (x) => x.id);

        if (backup.data.studentProfile && backup.data.studentProfile.id === PRIMARY_PROFILE_ID) {
          const existingProfile = await db.profile.get(PRIMARY_PROFILE_ID);
          if (!existingProfile || !existingProfile.setupCompleted) {
            await db.profile.put({
              ...createDefaultStudentProfile(),
              ...backup.data.studentProfile,
              id: PRIMARY_PROFILE_ID,
            });
            imported += 1;
          } else {
            skippedDuplicates += 1;
          }
        }
        return { imported, skippedDuplicates };
      }

      // Full atomic replace (Dexie rolls back completely if any write fails)
      await Promise.all([
        db.subjects.clear(),
        db.chapters.clear(),
        db.sessions.clear(),
        db.tasks.clear(),
        db.dailyGoals.clear(),
        db.testResults.clear(),
        db.revisions.clear(),
        db.exams.clear(),
        db.mistakes.clear(),
        db.questions.clear(),
        db.notes.clear(),
        db.journals.clear(),
        db.resources.clear(),
        db.breakSessions.clear(),
        db.arenaQuestions.clear(),
        db.arenaAttempts.clear(),
        db.arenaBookmarks.clear(),
        db.practiceSets.clear(),
        db.mockAttempts.clear(),
        db.notebooks.clear(),
        db.notebookNotes.clear(),
        db.paperRepo.clear(),
        db.pyqCollections.clear(),
        db.mockPapers.clear(),
        db.podMemories.clear(),
        db.intelligenceReports.clear(),
        db.profile.clear(),
      ]);

      const subjects = dedupeByKey(backup.data.subjects, (x) => x.id);
      const chapters = dedupeByKey(backup.data.chapters, (x) => x.id);
      const sessions = dedupeByKey(backup.data.sessions, (x) => x.id);
      const tasks = dedupeByKey(backup.data.tasks, (x) => x.id);
      const dailyGoals = dedupeByKey(backup.data.dailyGoals, (x) => x.date);
      const testResults = dedupeByKey(backup.data.testResults, (x) => x.id);
      const revisions = dedupeByKey(backup.data.revisions, (x) => x.id);
      const exams = dedupeByKey(backup.data.exams, (x) => x.id);
      const mistakes = dedupeByKey(backup.data.mistakes, (x) => x.id);
      const questions = dedupeByKey(backup.data.questions, (x) => x.id);
      const notes = dedupeByKey(backup.data.notes, (x) => x.id);
      const journals = dedupeByKey(backup.data.journals, (x) => x.date);
      const resources = dedupeByKey(backup.data.resources, (x) => x.id);
      const breakSessions = dedupeByKey(backup.data.breakSessions, (x) => x.id);
      const arenaQuestions = dedupeByKey(backup.data.arenaQuestions, (x) => x.id);
      const arenaAttempts = dedupeByKey(backup.data.arenaAttempts, (x) => x.id);
      const arenaBookmarks = dedupeByKey(backup.data.arenaBookmarks, (x) => x.questionId);
      const practiceSets = dedupeByKey(backup.data.practiceSets, (x) => x.id);
      const mockAttempts = dedupeByKey(backup.data.mockAttempts, (x) => x.id);
      const notebooks = dedupeByKey(backup.data.notebooks, (x) => x.id);
      const notebookNotes = dedupeByKey(backup.data.notebookNotes, (x) => x.id);
      const paperRepo = dedupeByKey(backup.data.paperRepo, (x) => x.id);
      const pyqCollections = dedupeByKey(backup.data.pyqCollections, (x) => x.id);
      const mockPapers = dedupeByKey(backup.data.mockPapers, (x) => x.id);
      const podMemories = dedupeByKey(backup.data.podMemories, (x) => x.id);
      const intelligenceReports = dedupeByKey(backup.data.intelligenceReports, (x) => x.id);

      await db.subjects.bulkPut(subjects);
      await db.chapters.bulkPut(chapters);
      await db.sessions.bulkPut(sessions);
      await db.tasks.bulkPut(tasks);
      await db.dailyGoals.bulkPut(dailyGoals);
      await db.testResults.bulkPut(testResults);
      if (revisions.length) await db.revisions.bulkPut(revisions);
      if (exams.length) await db.exams.bulkPut(exams);
      if (mistakes.length) await db.mistakes.bulkPut(mistakes);
      if (questions.length) await db.questions.bulkPut(questions);
      if (notes.length) await db.notes.bulkPut(notes);
      if (journals.length) await db.journals.bulkPut(journals);
      if (resources.length) await db.resources.bulkPut(resources);
      if (breakSessions.length) await db.breakSessions.bulkPut(breakSessions);
      if (arenaQuestions.length) await db.arenaQuestions.bulkPut(arenaQuestions);
      if (arenaAttempts.length) await db.arenaAttempts.bulkPut(arenaAttempts);
      if (arenaBookmarks.length) await db.arenaBookmarks.bulkPut(arenaBookmarks);
      if (practiceSets.length) await db.practiceSets.bulkPut(practiceSets);
      if (mockAttempts.length) await db.mockAttempts.bulkPut(mockAttempts);
      if (notebooks.length) await db.notebooks.bulkPut(notebooks);
      if (notebookNotes.length) await db.notebookNotes.bulkPut(notebookNotes);
      if (paperRepo.length) await db.paperRepo.bulkPut(paperRepo);
      if (pyqCollections.length) await db.pyqCollections.bulkPut(pyqCollections);
      if (mockPapers.length) await db.mockPapers.bulkPut(mockPapers);
      if (podMemories.length) await db.podMemories.bulkPut(podMemories);
      if (intelligenceReports.length) await db.intelligenceReports.bulkPut(intelligenceReports);

      if (backup.data.studentProfile && backup.data.studentProfile.id === PRIMARY_PROFILE_ID) {
        await db.profile.put({
          ...createDefaultStudentProfile(),
          ...backup.data.studentProfile,
          id: PRIMARY_PROFILE_ID,
        });
      }

      if (backup.data.settings) {
        await db.settings.put({ key: 'app', value: mergeAppSettings(backup.data.settings) });
      }

      const total =
        subjects.length +
        chapters.length +
        sessions.length +
        tasks.length +
        dailyGoals.length +
        testResults.length +
        revisions.length +
        exams.length +
        mistakes.length +
        questions.length +
        notes.length +
        journals.length +
        resources.length +
        breakSessions.length +
        arenaQuestions.length +
        arenaAttempts.length +
        arenaBookmarks.length +
        practiceSets.length +
        mockAttempts.length +
        notebooks.length +
        notebookNotes.length +
        paperRepo.length +
        pyqCollections.length +
        mockPapers.length +
        podMemories.length +
        intelligenceReports.length;
      return { imported: total, skippedDuplicates: 0 };
    }
  );
}

export interface IntegrityReport {
  checkedAt: string;
  healthy: boolean;
  totalRecords: number;
  issues: string[];
  orphanedRevisions: number;
  orphanedChapters: number;
  invalidSessions: number;
}

export async function runDataIntegrityCheck(): Promise<IntegrityReport> {
  const [
    subjects,
    chapters,
    sessions,
    tasks,
    revisions,
    exams,
    mistakes,
    questions,
    notes,
    journals,
    resources,
    arenaQuestionsCount,
    arenaAttemptsCount,
    arenaBookmarksCount,
    practiceSetsCount,
    mockAttemptsCount,
    notebooksCount,
    notebookNotesCount,
    paperRepoCount,
    pyqCollectionsCount,
    mockPapersCount,
  ] = await Promise.all([
    db.subjects.toArray(),
    db.chapters.toArray(),
    db.sessions.toArray(),
    db.tasks.toArray(),
    db.revisions.toArray(),
    db.exams.toArray(),
    db.mistakes.toArray(),
    db.questions.toArray(),
    db.notes.toArray(),
    db.journals.toArray(),
    db.resources.toArray(),
    db.arenaQuestions.count(),
    db.arenaAttempts.count(),
    db.arenaBookmarks.count(),
    db.practiceSets.count(),
    db.mockAttempts.count(),
    db.notebooks.count(),
    db.notebookNotes.count(),
    db.paperRepo.count(),
    db.pyqCollections.count(),
    db.mockPapers.count(),
  ]);

  const subjectIds = new Set(subjects.map((s) => s.id));
  const chapterIds = new Set(chapters.map((c) => c.id));
  const issues: string[] = [];

  const orphanedChapters = chapters.filter((c) => !subjectIds.has(c.subjectId)).length;
  if (orphanedChapters > 0) {
    issues.push(`${orphanedChapters} chapter record(s) reference a removed subject.`);
  }

  const orphanedRevisions = revisions.filter((r) => !chapterIds.has(r.chapterId)).length;
  if (orphanedRevisions > 0) {
    issues.push(`${orphanedRevisions} revision reminder(s) reference a removed chapter.`);
  }

  const invalidSessions = sessions.filter(
    (s) => !Number.isFinite(s.durationSeconds) || s.durationSeconds < 0 || !s.date
  ).length;
  if (invalidSessions > 0) {
    issues.push(`${invalidSessions} session record(s) have invalid duration or date fields.`);
  }

  const totalRecords =
    subjects.length +
    chapters.length +
    sessions.length +
    tasks.length +
    revisions.length +
    exams.length +
    mistakes.length +
    questions.length +
    notes.length +
    journals.length +
    resources.length +
    arenaQuestionsCount +
    arenaAttemptsCount +
    arenaBookmarksCount +
    practiceSetsCount +
    mockAttemptsCount +
    notebooksCount +
    notebookNotesCount +
    paperRepoCount +
    pyqCollectionsCount +
    mockPapersCount;

  return {
    checkedAt: new Date().toLocaleTimeString(),
    healthy: issues.length === 0,
    totalRecords,
    issues,
    orphanedRevisions,
    orphanedChapters,
    invalidSessions,
  };
}

export async function resetApplicationData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.subjects,
      db.chapters,
      db.sessions,
      db.tasks,
      db.dailyGoals,
      db.testResults,
      db.revisions,
      db.exams,
      db.mistakes,
      db.questions,
      db.notes,
      db.journals,
      db.resources,
      db.resourceFiles,
      db.breakSessions,
      db.arenaQuestions,
      db.arenaAttempts,
      db.arenaBookmarks,
      db.practiceSets,
      db.mockAttempts,
      db.notebooks,
      db.notebookNotes,
      db.paperRepo,
      db.paperFiles,
      db.pyqCollections,
      db.mockPapers,
      db.podMemories,
      db.intelligenceReports,
      db.profile,
      db.settings,
      db.timerState,
    ],
    async () => {
      await Promise.all([
        db.subjects.clear(),
        db.chapters.clear(),
        db.sessions.clear(),
        db.tasks.clear(),
        db.dailyGoals.clear(),
        db.testResults.clear(),
        db.revisions.clear(),
        db.exams.clear(),
        db.mistakes.clear(),
        db.questions.clear(),
        db.notes.clear(),
        db.journals.clear(),
        db.resources.clear(),
        db.resourceFiles.clear(),
        db.breakSessions.clear(),
        db.arenaQuestions.clear(),
        db.arenaAttempts.clear(),
        db.arenaBookmarks.clear(),
        db.practiceSets.clear(),
        db.mockAttempts.clear(),
        db.notebooks.clear(),
        db.notebookNotes.clear(),
        db.paperRepo.clear(),
        db.paperFiles.clear(),
        db.pyqCollections.clear(),
        db.mockPapers.clear(),
        db.podMemories.clear(),
        db.intelligenceReports.clear(),
        db.profile.clear(),
        db.settings.clear(),
        db.timerState.clear(),
      ]);
      await db.subjects.bulkPut(DEFAULT_SUBJECTS);
      await db.chapters.bulkPut(buildStarterChapters());
      await db.settings.put({ key: 'app', value: DEFAULT_APP_SETTINGS });
      await db.profile.put(createDefaultStudentProfile());
      const now = Date.now();
      await db.notebooks.bulkPut(
        STARTER_NOTEBOOKS.map((nb) => ({ ...nb, createdAt: now, updatedAt: now }))
      );
      await db.paperRepo.bulkPut(OFFICIAL_PAPER_CATALOG);
    }
  );
  try {
    localStorage.removeItem(TIMER_LS_KEY);
  } catch {
    // ignore
  }
}
