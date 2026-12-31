import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  GraduationCap,
  History,
  Lock,
  LockOpen,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Target,
  UserRound,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useToast } from '../context/ToastContext';
import { saveStudentProfile } from '../db/database';
import {
  computeExamCountdown,
  computeSyllabusMemory,
  generateSaltHex,
  hashPrivacyPin,
  verifyPrivacyPin,
  type SubjectSyllabusMemory,
} from '../lib/academicProfile';
import { formatDateLabel, formatDuration, formatTime, getLocalDateKey } from '../lib/dateUtils';
import {
  getSubjectColor,
  hexToRgba,
  StatusLabel,
  SubjectIconTile,
} from '../lib/subjectTheme';
import type {
  AppSettings,
  Chapter,
  RevisionItem,
  StudentProfile,
  Subject,
} from '../types/study';
import { DataTable, type DataTableColumn } from './DataTable';

interface AcademicProfileProps {
  settings: AppSettings;
  profile: StudentProfile;
  subjects: Subject[];
  chapters: Chapter[];
  revisions: RevisionItem[];
  onOpenSubject: (subjectId: string) => void;
  onLockWorkspace: () => void;
}

const PREFERRED_TIME_LABELS: Record<StudentProfile['preferredStudyTime'], string> = {
  morning: 'Early Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Late Night',
  flexible: 'Flexible Schedule',
};

export const AcademicProfile: React.FC<AcademicProfileProps> = ({
  settings,
  profile,
  subjects,
  chapters,
  revisions,
  onOpenSubject,
  onLockWorkspace,
}) => {
  const { notify } = useToast();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isEditing, setIsEditing] = useState(!profile.setupCompleted);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    message: string;
    patch: Partial<Omit<StudentProfile, 'id' | 'createdAt'>>;
  } | null>(null);

  // Profile Form State
  const [studentName, setStudentName] = useState(profile.studentName);
  const [academicSession, setAcademicSession] = useState(profile.academicSession);
  const [className, setClassName] = useState(profile.className);
  const [board, setBoard] = useState(profile.board);
  const [schoolName, setSchoolName] = useState(profile.schoolName);
  const [sectionOrRoll, setSectionOrRoll] = useState(profile.sectionOrRoll);
  const [enrolledIds, setEnrolledIds] = useState<string[]>(
    profile.enrolledSubjectIds.length > 0
      ? profile.enrolledSubjectIds
      : subjects.map((s) => s.id)
  );
  const [examName, setExamName] = useState(profile.examName);
  const [examDate, setExamDate] = useState(profile.examDate);
  const [examTime, setExamTime] = useState(profile.examTime || '10:30');
  const [targetPercentage, setTargetPercentage] = useState(String(profile.targetPercentage || 95));
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(String(profile.dailyGoalMinutes || 240));
  const [preferredStudyTime, setPreferredStudyTime] = useState<StudentProfile['preferredStudyTime']>(
    profile.preferredStudyTime
  );
  const [studyPreferences, setStudyPreferences] = useState(profile.studyPreferences);
  const [studyGoals, setStudyGoals] = useState(profile.studyGoals);

  // Quick Exam Date inline editor
  const [editingExamDate, setEditingExamDate] = useState(false);
  const [quickExamName, setQuickExamName] = useState(profile.examName);
  const [quickExamDate, setQuickExamDate] = useState(profile.examDate);
  const [quickExamTime, setQuickExamTime] = useState(profile.examTime || '10:30');

  // Optional Privacy Lock state
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [disablePinInput, setDisablePinInput] = useState('');
  const [showDisableConfirm, setShowDisableConfirm] = useState(false);
  const [lockMessage, setLockMessage] = useState<{ tone: 'green' | 'rose'; text: string } | null>(
    null
  );

  // Live countdown ticker (every second so hours/minutes flip instantaneously)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keep form synchronized when profile updates externally (e.g. backup restore)
  useEffect(() => {
    setStudentName(profile.studentName);
    setAcademicSession(profile.academicSession);
    setClassName(profile.className);
    setBoard(profile.board);
    setSchoolName(profile.schoolName);
    setSectionOrRoll(profile.sectionOrRoll);
    setEnrolledIds(
      profile.enrolledSubjectIds.length > 0
        ? profile.enrolledSubjectIds
        : subjects.map((s) => s.id)
    );
    setExamName(profile.examName);
    setExamDate(profile.examDate);
    setExamTime(profile.examTime || '10:30');
    setTargetPercentage(String(profile.targetPercentage || 95));
    setDailyGoalMinutes(String(profile.dailyGoalMinutes || 240));
    setPreferredStudyTime(profile.preferredStudyTime);
    setStudyPreferences(profile.studyPreferences);
    setStudyGoals(profile.studyGoals);
    setQuickExamName(profile.examName);
    setQuickExamDate(profile.examDate);
    setQuickExamTime(profile.examTime || '10:30');
  }, [profile, subjects]);

  const isDark = settings.theme === 'dark';
  const cardSurface = 'surface-card overflow-hidden';

  const tooltipStyle = {
    backgroundColor: isDark ? 'rgba(18, 22, 31, 0.94)' : 'rgba(255, 255, 255, 0.96)',
    borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(228,228,231,0.9)',
    borderRadius: '12px',
    boxShadow: isDark
      ? '0 12px 30px -8px rgba(0,0,0,0.65)'
      : '0 10px 24px -6px rgba(15,23,42,0.12)',
    backdropFilter: 'blur(12px)',
    fontSize: '12px',
    padding: '8px 12px',
    color: isDark ? '#f4f4f5' : '#18181b',
  };

  const countdown = useMemo(
    () => computeExamCountdown(profile.examDate, profile.examTime, nowMs),
    [profile.examDate, profile.examTime, nowMs]
  );

  const memory = useMemo(
    () => computeSyllabusMemory(subjects, chapters, revisions),
    [subjects, chapters, revisions]
  );

  const chartData = useMemo(
    () =>
      memory.subjects.map((row) => ({
        name: row.subject.shortName,
        completionPct: row.completionPct,
        completed: row.completedChapters,
        total: row.totalChapters,
        color: getSubjectColor(row.subject),
      })),
    [memory.subjects]
  );

  const tableColumns = useMemo<DataTableColumn<SubjectSyllabusMemory>[]>(
    () => [
      {
        key: 'subject',
        label: 'Subject',
        sortable: true,
        sortValue: (row) => row.subject.shortName,
        render: (row) => {
          const color = getSubjectColor(row.subject);
          return (
            <div className="flex items-center gap-2.5">
              <SubjectIconTile subject={row.subject} size="sm" />
              <div>
                <p className="text-xs font-semibold" style={{ color }}>
                  {row.subject.shortName}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Code {row.subject.code}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        key: 'total',
        label: 'Total',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.totalChapters,
        render: (row) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
            {row.totalChapters}
          </span>
        ),
      },
      {
        key: 'completed',
        label: 'Completed',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.completedChapters,
        render: (row) => (
          <span className="font-mono text-xs font-bold tabular-nums text-[#159653]">
            {row.completedChapters}
          </span>
        ),
      },
      {
        key: 'remaining',
        label: 'Remaining',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.remainingChapters,
        render: (row) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#D97716]">
            {row.remainingChapters}
          </span>
        ),
      },
      {
        key: 'inProgress',
        label: 'In Progress',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.inProgressChapters,
        render: (row) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#315EEA]">
            {row.inProgressChapters}
          </span>
        ),
      },
      {
        key: 'revDone',
        label: 'Rev Done',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.revisionCompleted,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-[#078C99]">
            {row.revisionCompleted}
          </span>
        ),
      },
      {
        key: 'revPending',
        label: 'Rev Pending',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.revisionPending,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-[#C13D7C]">
            {row.revisionPending}
          </span>
        ),
      },
      {
        key: 'pct',
        label: 'Completion',
        sortable: true,
        sortValue: (row) => row.completionPct,
        render: (row) => {
          const color = getSubjectColor(row.subject);
          return (
            <div className="flex min-w-[130px] items-center gap-2.5">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${row.completionPct}%`, backgroundColor: color }}
                />
              </div>
              <span
                className="w-9 text-right font-mono text-xs font-bold tabular-nums"
                style={{ color }}
              >
                {row.completionPct}%
              </span>
            </div>
          );
        },
      },
    ],
    []
  );

  const commitProfileSave = async (
    patch: Partial<Omit<StudentProfile, 'id' | 'createdAt'>>,
    message: string
  ) => {
    await saveStudentProfile(patch);
    setPendingConfirm(null);
    setIsEditing(false);
    setEditingExamDate(false);
    setSaveBanner(message);
    notify({ title: 'Academic Profile Saved', message, tone: 'success' });
    window.setTimeout(() => setSaveBanner(null), 3500);
  };

  const handleProfileFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = studentName.trim();
    if (!cleanedName) return;

    const patch: Partial<Omit<StudentProfile, 'id' | 'createdAt'>> = {
      studentName: cleanedName,
      academicSession: academicSession.trim() || '2026–27',
      className: className.trim() || 'Class 10',
      board: board.trim() || 'CBSE',
      schoolName: schoolName.trim(),
      sectionOrRoll: sectionOrRoll.trim(),
      enrolledSubjectIds: enrolledIds.length > 0 ? enrolledIds : subjects.map((s) => s.id),
      examName: examName.trim() || 'CBSE Class 10 Board Examinations 2027',
      examDate: examDate || '2027-02-15',
      examTime: examTime || '10:30',
      targetPercentage: Math.min(100, Math.max(1, Number(targetPercentage) || 95)),
      dailyGoalMinutes: Math.min(960, Math.max(15, Math.round(Number(dailyGoalMinutes) || 240))),
      preferredStudyTime,
      studyPreferences: studyPreferences.trim(),
      studyGoals: studyGoals.trim(),
      setupCompleted: true,
    };

    const majorChanged =
      profile.setupCompleted &&
      (patch.studentName !== profile.studentName ||
        patch.academicSession !== profile.academicSession ||
        patch.className !== profile.className ||
        patch.board !== profile.board ||
        patch.examDate !== profile.examDate);

    if (majorChanged) {
      setPendingConfirm({
        message:
          'You are updating core academic profile details (name, session, class, board, or exam date). Save these changes permanently?',
        patch,
      });
      return;
    }

    await commitProfileSave(
      patch,
      profile.setupCompleted
        ? 'Academic profile updated and saved locally.'
        : 'Profile setup saved permanently! It will load automatically every time you reopen STUDY OS 2027.'
    );
  };

  const handleQuickExamDateSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickExamDate) return;
    const patch = {
      examName: quickExamName.trim() || profile.examName,
      examDate: quickExamDate,
      examTime: quickExamTime || '10:30',
    };
    if (profile.setupCompleted && quickExamDate !== profile.examDate) {
      setPendingConfirm({
        message: `Update the official examination countdown date from ${formatDateLabel(
          profile.examDate
        )} to ${formatDateLabel(quickExamDate)}?`,
        patch,
      });
      return;
    }
    await commitProfileSave(patch, 'Examination date and countdown updated.');
  };

  const handleEnablePrivacyLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockMessage(null);
    if (!/^\d{4,8}$/.test(pinInput)) {
      setLockMessage({ tone: 'rose', text: 'Enter a 4 to 8 digit numeric PIN.' });
      return;
    }
    if (pinInput !== pinConfirm) {
      setLockMessage({ tone: 'rose', text: 'PIN entries do not match.' });
      return;
    }
    const salt = generateSaltHex(16);
    const hash = await hashPrivacyPin(pinInput, salt);
    await saveStudentProfile({
      privacyLockEnabled: true,
      privacyPinSalt: salt,
      privacyPinHash: hash,
    });
    setPinInput('');
    setPinConfirm('');
    setLockMessage({
      tone: 'green',
      text: 'Optional privacy lock enabled. Your PIN is stored only as a salted SHA-256 hash.',
    });
    notify({
      title: 'Privacy Lock Enabled',
      message: 'Your academic profile is now protected with a local salted SHA-256 PIN.',
      tone: 'success',
    });
  };

  const handleDisablePrivacyLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockMessage(null);
    const ok = await verifyPrivacyPin(
      disablePinInput,
      profile.privacyPinHash,
      profile.privacyPinSalt
    );
    if (!ok) {
      setLockMessage({ tone: 'rose', text: 'Incorrect current PIN. Privacy lock remains active.' });
      notify({
        title: 'Incorrect PIN',
        message: 'Privacy lock remains enabled.',
        tone: 'error',
      });
      return;
    }
    await saveStudentProfile({
      privacyLockEnabled: false,
      privacyPinHash: null,
      privacyPinSalt: null,
    });
    setDisablePinInput('');
    setShowDisableConfirm(false);
    setLockMessage({
      tone: 'green',
      text: 'Privacy lock disabled. The app will open directly without asking for a PIN.',
    });
    notify({
      title: 'Privacy Lock Disabled',
      message: 'Workspace will open directly on this device.',
      tone: 'info',
    });
  };

  const toggleEnrolledSubject = (id: string) => {
    setEnrolledIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const initials = (profile.studentName || 'S')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const enrolledSubjectsList = subjects.filter(
    (s) => profile.enrolledSubjectIds.length === 0 || profile.enrolledSubjectIds.includes(s.id)
  );

  const summaryCards = [
    {
      label: 'Overall Syllabus',
      value: `${memory.completionPct}%`,
      sub: `${memory.checklistAvgPct}% avg checklist`,
      color: '#315EEA',
      icon: Target,
    },
    {
      label: 'Total Chapters',
      value: String(memory.totalChapters),
      sub: `Across ${memory.subjects.length} subjects`,
      color: '#8051C9',
      icon: BookOpen,
    },
    {
      label: 'Completed Chapters',
      value: String(memory.completedChapters),
      sub: 'Explicitly marked done',
      color: '#159653',
      icon: CheckCircle2,
    },
    {
      label: 'Remaining Chapters',
      value: String(memory.remainingChapters),
      sub: 'Left to complete',
      color: '#D97716',
      icon: Clock,
    },
    {
      label: 'In Progress',
      value: String(memory.inProgressChapters),
      sub: 'Currently studying',
      color: '#078C99',
      icon: CalendarClock,
    },
    {
      label: 'Revisions Done / Left',
      value: `${memory.revisionCompleted} / ${memory.revisionPending}`,
      sub: 'Tracked permanently',
      color: '#C13D7C',
      icon: RotateCcw,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      {saveBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-300/70 bg-emerald-50/95 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-950/60 dark:text-emerald-200">
          <Check className="h-4 w-4 text-[#159653]" />
          {saveBanner}
        </div>
      )}

      {/* Confirmation Gate for Important Changes (no window.confirm) */}
      {pendingConfirm && (
        <div className="rounded-2xl border border-amber-300/80 bg-amber-50/95 p-5 text-sm shadow-sm dark:border-amber-500/40 dark:bg-amber-950/65">
          <p className="font-semibold text-amber-950 dark:text-amber-100">
            Confirm Profile Update
          </p>
          <p className="mt-1 text-xs text-amber-900/90 dark:text-amber-200/90">
            {pendingConfirm.message}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                void commitProfileSave(
                  pendingConfirm.patch,
                  'Core profile details updated and saved permanently.'
                )
              }
              className="rounded-xl bg-[#D97716] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
            >
              Confirm &amp; Save
            </button>
            <button
              type="button"
              onClick={() => setPendingConfirm(null)}
              className="rounded-xl border border-amber-400/60 bg-white px-4 py-2 text-xs font-semibold text-amber-900 dark:bg-zinc-900 dark:text-amber-200"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Top Hero: Student Profile + Live Exam Countdown */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Student Profile Summary */}
        <div className={`${cardSurface} xl:col-span-6`}>
          <div
            className="h-1.5 w-full"
            style={{
              background:
                'linear-gradient(90deg, #315EEA 0%, #159653 20%, #D97716 40%, #C13D7C 60%, #8051C9 80%, #078C99 100%)',
            }}
          />
          <div className="flex h-full flex-col justify-between p-6">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white shadow-sm"
                    style={{
                      background:
                        'linear-gradient(135deg, #315EEA 0%, #8051C9 55%, #C13D7C 100%)',
                    }}
                  >
                    {initials || <UserRound className="h-7 w-7" />}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusLabel
                        label={`${profile.board} · ${profile.className}`}
                        tone="blue"
                      />
                      <StatusLabel label={`Session ${profile.academicSession}`} tone="purple" />
                      {profile.setupCompleted && (
                        <StatusLabel label="Profile Saved" tone="green" />
                      )}
                    </div>
                    <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                      {profile.studentName.trim() || 'Set Up Your Academic Profile'}
                    </h1>
                    {(profile.schoolName || profile.sectionOrRoll) && (
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {[profile.schoolName, profile.sectionOrRoll].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditing((v) => !v)}
                  className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200"
                >
                  {isEditing ? <X className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />}
                  {isEditing ? 'Close Editor' : 'Edit Profile'}
                </button>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="surface-subtle p-3">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Board Target
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-[#315EEA] tabular-nums">
                    {profile.targetPercentage}%
                  </p>
                </div>
                <div className="surface-subtle p-3">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Daily Study Goal
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-bold text-[#159653] tabular-nums">
                    {formatDuration(profile.dailyGoalMinutes * 60)}
                  </p>
                </div>
                <div className="surface-subtle p-3">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Preferred Slot
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[#8051C9]">
                    {PREFERRED_TIME_LABELS[profile.preferredStudyTime]}
                  </p>
                </div>
              </div>

              {(profile.studyPreferences || profile.studyGoals) && (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  {profile.studyPreferences && (
                    <div className="rounded-xl border border-zinc-200/70 p-3 dark:border-white/[0.07]">
                      <p className="font-semibold text-zinc-700 dark:text-zinc-300">
                        Study Preferences
                      </p>
                      <p className="mt-1 text-zinc-600 dark:text-zinc-400">
                        {profile.studyPreferences}
                      </p>
                    </div>
                  )}
                  {profile.studyGoals && (
                    <div className="rounded-xl border border-zinc-200/70 p-3 dark:border-white/[0.07]">
                      <p className="font-semibold text-zinc-700 dark:text-zinc-300">
                        Academic Goals
                      </p>
                      <p className="mt-1 text-zinc-600 dark:text-zinc-400">{profile.studyGoals}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-zinc-200/70 pt-4 dark:border-white/[0.07]">
              {enrolledSubjectsList.map((s) => {
                const c = getSubjectColor(s);
                return (
                  <span
                    key={s.id}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    style={{
                      backgroundColor: hexToRgba(c, 0.14),
                      color: c,
                      border: `1px solid ${hexToRgba(c, 0.28)}`,
                    }}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c }} />
                    {s.shortName}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Automatic Exam Countdown Card */}
        <div className={`${cardSurface} xl:col-span-6`}>
          <div
            className="h-1.5 w-full"
            style={{ background: 'linear-gradient(90deg, #D97716 0%, #C13D7C 50%, #315EEA 100%)' }}
          />
          <div className="flex h-full flex-col justify-between p-6">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                    style={{ backgroundColor: hexToRgba('#D97716', 0.16), color: '#D97716' }}
                  >
                    <GraduationCap className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#D97716]">
                      Live Examination Countdown
                    </p>
                    <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                      {profile.examName || 'Board Examinations'}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingExamDate((v) => !v)}
                  className="btn-press rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200"
                >
                  {editingExamDate ? 'Cancel' : 'Update Exam Date'}
                </button>
              </div>

              {editingExamDate ? (
                <form
                  onSubmit={(e) => void handleQuickExamDateSave(e)}
                  className="surface-subtle mt-4 space-y-3 p-4"
                >
                  <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    Update when the official CBSE date sheet is released:
                  </p>
                  <input
                    type="text"
                    required
                    value={quickExamName}
                    onChange={(e) => setQuickExamName(e.target.value)}
                    placeholder="Examination name"
                    className="input-control w-full rounded-xl px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="date"
                      required
                      value={quickExamDate}
                      onChange={(e) => setQuickExamDate(e.target.value)}
                      className="input-control rounded-xl px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="time"
                      value={quickExamTime}
                      onChange={(e) => setQuickExamTime(e.target.value)}
                      className="input-control rounded-xl px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="submit"
                      className="btn-press rounded-xl bg-[#D97716] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                    >
                      Save Exam Date
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-6 grid grid-cols-3 gap-3">
                  {[
                    { label: 'Days Remaining', value: countdown.days, color: '#315EEA' },
                    { label: 'Hours Remaining', value: countdown.hours, color: '#8051C9' },
                    { label: 'Minutes Remaining', value: countdown.minutes, color: '#C13D7C' },
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="rounded-2xl p-4 text-center"
                      style={{
                        backgroundColor: hexToRgba(unit.color, 0.1),
                        border: `1px solid ${hexToRgba(unit.color, 0.25)}`,
                      }}
                    >
                      <p
                        className="font-mono text-4xl font-bold tabular-nums sm:text-5xl"
                        style={{ color: unit.color }}
                      >
                        {countdown.valid ? String(unit.value).padStart(2, '0') : '--'}
                      </p>
                      <p className="mt-1.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                        {unit.label}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-4 text-xs dark:border-white/[0.07]">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Scheduled Date:{' '}
                <span className="font-mono font-semibold text-zinc-900 dark:text-white">
                  {countdown.valid
                    ? `${formatDateLabel(profile.examDate)} (${profile.examDate}) · ${profile.examTime || '10:30'}`
                    : 'Not set'}
                </span>
              </span>
              {countdown.isToday ? (
                <StatusLabel label="Exam Day Today" tone="amber" />
              ) : countdown.isPast ? (
                <StatusLabel label="Date Passed — Update" tone="rose" />
              ) : (
                <span className="font-mono text-[11px] font-semibold text-zinc-500 tabular-nums dark:text-zinc-400">
                  {String(countdown.seconds).padStart(2, '0')}s live
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Initial One-Time Setup / Edit Profile Form */}
      {isEditing && (
        <form onSubmit={(e) => void handleProfileFormSubmit(e)} className={cardSurface}>
          <div className="h-1 w-full bg-[#315EEA]" />
          <div className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  {profile.setupCompleted
                    ? 'Edit Personal Academic Profile'
                    : 'One-Time Academic Profile Setup'}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Saved permanently to your local IndexedDB database. You will never be asked to re-enter these details on reopening.
                </p>
              </div>
              {profile.setupCompleted && (
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Student Name *
                </label>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Enter your name"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Academic Session
                </label>
                <input
                  type="text"
                  value={academicSession}
                  onChange={(e) => setAcademicSession(e.target.value)}
                  placeholder="2026–27"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Class
                  </label>
                  <input
                    type="text"
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    placeholder="Class 10"
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Board
                  </label>
                  <input
                    type="text"
                    value={board}
                    onChange={(e) => setBoard(e.target.value)}
                    placeholder="CBSE"
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  School Name (optional)
                </label>
                <input
                  type="text"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  placeholder="Your school"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Section / Roll No (optional)
                </label>
                <input
                  type="text"
                  value={sectionOrRoll}
                  onChange={(e) => setSectionOrRoll(e.target.value)}
                  placeholder="e.g. 10-A · Roll 12"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Examination Name
                </label>
                <input
                  type="text"
                  value={examName}
                  onChange={(e) => setExamName(e.target.value)}
                  placeholder="CBSE Class 10 Board Examinations 2027"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Exam Date
                </label>
                <input
                  type="date"
                  required
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Exam Time
                  </label>
                  <input
                    type="time"
                    value={examTime}
                    onChange={(e) => setExamTime(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Target %
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={targetPercentage}
                    onChange={(e) => setTargetPercentage(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Daily Goal (min)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={960}
                    step={15}
                    value={dailyGoalMinutes}
                    onChange={(e) => setDailyGoalMinutes(e.target.value)}
                    className="input-control mt-1 w-full rounded-xl px-3 py-2 font-mono text-sm tabular-nums text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                    Preferred Slot
                  </label>
                  <select
                    value={preferredStudyTime}
                    onChange={(e) =>
                      setPreferredStudyTime(e.target.value as StudentProfile['preferredStudyTime'])
                    }
                    className="input-control mt-1 w-full rounded-xl px-2.5 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="morning">Morning</option>
                    <option value="afternoon">Afternoon</option>
                    <option value="evening">Evening</option>
                    <option value="night">Night</option>
                    <option value="flexible">Flexible</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-4">
              <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Enrolled Subjects
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {subjects.map((subj) => {
                  const selected = enrolledIds.includes(subj.id);
                  const color = getSubjectColor(subj);
                  return (
                    <button
                      key={subj.id}
                      type="button"
                      onClick={() => toggleEnrolledSubject(subj.id)}
                      className="btn-press inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all"
                      style={{
                        backgroundColor: selected ? hexToRgba(color, 0.16) : 'transparent',
                        color: selected ? color : isDark ? '#a1a1aa' : '#52525b',
                        border: `1px solid ${selected ? color : isDark ? 'rgba(255,255,255,0.12)' : '#e4e4e7'}`,
                      }}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-sm"
                        style={{ backgroundColor: selected ? color : '#71717a' }}
                      />
                      {subj.shortName}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Personal Study Preferences
                </label>
                <textarea
                  rows={2}
                  value={studyPreferences}
                  onChange={(e) => setStudyPreferences(e.target.value)}
                  placeholder="e.g. Pomodoro 45/10, start with Maths numericals, revise NCERT before sleep"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Study Goals &amp; Milestones
                </label>
                <textarea
                  rows={2}
                  value={studyGoals}
                  onChange={(e) => setStudyGoals(e.target.value)}
                  placeholder="e.g. Complete full syllabus by December, solve 10 sample papers per subject"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {profile.setupCompleted && (
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-300"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-5 py-2 text-xs font-semibold text-white hover:bg-[#254bd1]"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                {profile.setupCompleted ? 'Save Profile Changes' : 'Save Profile Permanently'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Overall Syllabus Progress Ring (Chapter vs Revision Separated) + Subject Ranking */}
      <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* Large Overall Syllabus Progress Ring */}
        <div className={`${cardSurface} flex flex-col justify-between lg:col-span-5`}>
          <div className="h-1 w-full bg-gradient-to-r from-[#315EEA] via-[#159653] to-[#C13D7C]" />
          <div className="flex flex-1 flex-col justify-between p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  Overall Syllabus Progress
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Chapter completion tracked separately from revision completion
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300">
                <History className="h-3 w-3 text-[#315EEA]" />
                {memory.lastProgressUpdatedAt
                  ? `Updated ${formatDateLabel(getLocalDateKey(memory.lastProgressUpdatedAt))} · ${formatTime(memory.lastProgressUpdatedAt, settings.clockFormat)}`
                  : 'No updates yet'}
              </span>
            </div>

            {(() => {
              const outerR = 76;
              const innerR = 58;
              const outerC = 2 * Math.PI * outerR;
              const innerC = 2 * Math.PI * innerR;
              const outerOffset = outerC * (1 - memory.completionPct / 100);
              const innerOffset = innerC * (1 - memory.revisionCompletionPct / 100);
              return (
                <div className="my-5 flex flex-col items-center gap-6 sm:flex-row sm:justify-around">
                  <div className="relative flex h-48 w-48 shrink-0 items-center justify-center">
                    <svg className="h-48 w-48 -rotate-90" viewBox="0 0 184 184" aria-label="Overall syllabus and revision progress ring">
                      <circle
                        cx="92"
                        cy="92"
                        r={outerR}
                        fill="none"
                        stroke={isDark ? 'rgba(255,255,255,0.09)' : '#e4e4e7'}
                        strokeWidth="12"
                      />
                      <circle
                        cx="92"
                        cy="92"
                        r={outerR}
                        fill="none"
                        stroke="#159653"
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={outerC}
                        strokeDashoffset={outerOffset}
                        className="ring-smooth"
                      />
                      <circle
                        cx="92"
                        cy="92"
                        r={innerR}
                        fill="none"
                        stroke={isDark ? 'rgba(255,255,255,0.07)' : '#f4f4f5'}
                        strokeWidth="9"
                      />
                      <circle
                        cx="92"
                        cy="92"
                        r={innerR}
                        fill="none"
                        stroke="#C13D7C"
                        strokeWidth="9"
                        strokeLinecap="round"
                        strokeDasharray={innerC}
                        strokeDashoffset={innerOffset}
                        className="ring-smooth"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-mono text-3xl font-bold text-[#159653] tabular-nums">
                        {memory.completionPct}%
                      </span>
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        Chapters Done
                      </span>
                    </div>
                  </div>

                  <div className="w-full max-w-[200px] space-y-4">
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#159653]" />
                          Chapters
                        </span>
                        <span className="font-mono font-bold text-[#159653] tabular-nums">
                          {memory.completionPct}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                        <div
                          className="progress-smooth h-full rounded-full bg-[#159653]"
                          style={{ width: `${memory.completionPct}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        {memory.completedChapters} of {memory.totalChapters} marked completed
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#C13D7C]" />
                          Revisions
                        </span>
                        <span className="font-mono font-bold text-[#C13D7C] tabular-nums">
                          {memory.revisionCompletionPct}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                        <div
                          className="progress-smooth h-full rounded-full bg-[#C13D7C]"
                          style={{ width: `${memory.revisionCompletionPct}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        {memory.revisionCompleted} revised · {memory.revisionPending} pending
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-3 text-xs text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
              <span>
                In Progress: <strong className="font-mono text-[#078C99]">{memory.inProgressChapters}</strong>
              </span>
              <span>
                Checklist Avg: <strong className="font-mono text-[#315EEA]">{memory.checklistAvgPct}%</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Subject Completion Ranking */}
        <div className={`${cardSurface} flex flex-col lg:col-span-7`}>
          <div className="h-1 w-full bg-[#315EEA]" />
          <div className="flex flex-1 flex-col p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  <Award className="h-5 w-5 text-[#D97716]" />
                  Subject Completion Ranking
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Ranked by completed chapters — revision completion shown separately
                </p>
              </div>
              <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Click to manage chapters
              </span>
            </div>

            <div className="space-y-3">
              {memory.subjectRanking.map((row) => {
                const color = getSubjectColor(row.subject);
                return (
                  <button
                    key={row.subject.id}
                    type="button"
                    onClick={() => onOpenSubject(row.subject.id)}
                    className="group flex w-full items-center gap-3 rounded-xl border border-zinc-200/75 bg-zinc-50/60 p-3 text-left transition-all hover:border-zinc-300 hover:bg-zinc-100/80 dark:border-white/[0.07] dark:bg-white/[0.03] dark:hover:border-white/[0.14] dark:hover:bg-white/[0.06]"
                  >
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold tabular-nums"
                      style={{
                        backgroundColor:
                          row.rank === 1
                            ? hexToRgba('#D97716', 0.18)
                            : hexToRgba(color, 0.14),
                        color: row.rank === 1 ? '#D97716' : color,
                      }}
                    >
                      #{row.rank}
                    </span>
                    <SubjectIconTile subject={row.subject} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-zinc-900 dark:text-zinc-50">
                          {row.subject.shortName}
                        </span>
                        <div className="flex items-center gap-3 text-[11px] tabular-nums">
                          <span className="font-semibold" style={{ color }}>
                            Chapters: {row.completedChapters}/{row.totalChapters} ({row.completionPct}%)
                          </span>
                          <span className="font-medium text-[#C13D7C]">
                            Rev: {row.revisionCompletionPct}%
                          </span>
                        </div>
                      </div>
                      <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                          <div
                            className="progress-smooth h-full rounded-full"
                            style={{ width: `${row.completionPct}%`, backgroundColor: color }}
                          />
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                          <div
                            className="progress-smooth h-full rounded-full bg-[#C13D7C]"
                            style={{ width: `${row.revisionCompletionPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Recently Completed Chapters + Upcoming Chapters */}
      <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
        <div className={cardSurface}>
          <div className="h-1 w-full bg-[#159653]" />
          <div className="p-6">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              <CheckCircle2 className="h-4.5 w-4.5 text-[#159653]" />
              Recently Completed Chapters
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Latest chapters explicitly marked completed
            </p>
            {memory.recentlyCompletedChapters.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-zinc-300/80 py-8 text-center text-xs text-zinc-500 dark:border-white/[0.12] dark:text-zinc-400">
                No chapters marked completed yet. Complete a chapter in Subjects &amp; Chapters to track it here.
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
                {memory.recentlyCompletedChapters.map(({ chapter, subject, updatedAt }) => {
                  const color = getSubjectColor(subject, chapter.subjectId);
                  return (
                    <li key={chapter.id}>
                      <button
                        type="button"
                        onClick={() => onOpenSubject(chapter.subjectId)}
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-zinc-50/70 dark:hover:bg-white/[0.03]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <SubjectIconTile subject={subject} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {chapter.name}
                            </p>
                            <p className="text-[11px] font-medium" style={{ color }}>
                              {subject?.shortName ?? 'Subject'}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {updatedAt > 0 ? formatDateLabel(getLocalDateKey(updatedAt)) : 'Saved'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className={cardSurface}>
          <div className="h-1 w-full bg-[#D97716]" />
          <div className="p-6">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              <BookOpen className="h-4.5 w-4.5 text-[#D97716]" />
              Upcoming Chapters
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Active chapters first, followed by next unstarted syllabus topics
            </p>
            {memory.upcomingChapters.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-emerald-400/50 py-8 text-center text-xs font-medium text-[#159653]">
                Every syllabus chapter is marked completed!
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
                {memory.upcomingChapters.map(({ chapter, subject, checklistPct }) => {
                  const color = getSubjectColor(subject, chapter.subjectId);
                  return (
                    <li key={chapter.id}>
                      <button
                        type="button"
                        onClick={() => onOpenSubject(chapter.subjectId)}
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-zinc-50/70 dark:hover:bg-white/[0.03]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <SubjectIconTile subject={subject} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {chapter.name}
                            </p>
                            <div className="mt-0.5 flex items-center gap-2">
                              <span className="text-[11px] font-medium" style={{ color }}>
                                {subject?.shortName ?? 'Subject'}
                              </span>
                              <StatusLabel
                                label={chapter.status === 'in_progress' ? 'In Progress' : 'Upcoming'}
                                tone={chapter.status === 'in_progress' ? 'blue' : 'neutral'}
                              />
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-bold tabular-nums" style={{ color }}>
                          {checklistPct}%
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Overall Syllabus Progress Memory KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className={`${cardSurface} card-interactive`}>
              <div className="h-1 w-full" style={{ backgroundColor: card.color }} />
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {card.label}
                  </span>
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: hexToRgba(card.color, 0.14), color: card.color }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
                <p
                  className="mt-3 font-mono text-2xl font-bold tabular-nums"
                  style={{ color: card.color }}
                >
                  {card.value}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{card.sub}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Subject-Wise Progress Memory Chart + Cards */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`${cardSurface} lg:col-span-5`}>
          <div className="h-1 w-full bg-[#315EEA]" />
          <div className="p-6">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Subject Completion Memory
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Chapters explicitly marked completed — automatically recalculated when reopened
            </p>
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 6, right: 20, left: 6, bottom: 6 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke={isDark ? 'rgba(255,255,255,0.06)' : '#e4e4e7'}
                  />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }} unit="%" axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={96}
                    tick={{ fontSize: 11, fill: isDark ? '#e4e4e7' : '#27272a' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(49,94,234,0.06)' }}
                    contentStyle={tooltipStyle}
                    formatter={(val, _name, item) => [
                      `${val}% (${item.payload.completed}/${item.payload.total} chapters)`,
                      'Completed',
                    ]}
                  />
                  <Bar
                    dataKey="completionPct"
                    name="Completion %"
                    radius={[0, 8, 8, 0]}
                    barSize={22}
                    isAnimationActive={!settings.reducedMotion}
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
          {memory.subjects.map((row) => {
            const color = getSubjectColor(row.subject);
            return (
              <div
                key={row.subject.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenSubject(row.subject.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenSubject(row.subject.id);
                  }
                }}
                className={`${cardSurface} group cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-md`}
              >
                <div className="h-1.5 w-full" style={{ backgroundColor: color }} />
                <div className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <SubjectIconTile subject={row.subject} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                          {row.subject.shortName}
                        </p>
                        <p className="font-mono text-[11px] font-semibold" style={{ color }}>
                          Code {row.subject.code}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-2xl font-bold tabular-nums" style={{ color }}>
                      {row.completionPct}%
                    </span>
                  </div>

                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-200/80 dark:bg-white/[0.08]">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{ width: `${row.completionPct}%`, backgroundColor: color }}
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                    <div className="rounded-lg bg-zinc-50 py-1.5 dark:bg-white/[0.04]">
                      <p className="font-mono font-bold text-[#159653]">{row.completedChapters}</p>
                      <p className="text-zinc-500 dark:text-zinc-400">Done</p>
                    </div>
                    <div className="rounded-lg bg-zinc-50 py-1.5 dark:bg-white/[0.04]">
                      <p className="font-mono font-bold text-[#D97716]">{row.remainingChapters}</p>
                      <p className="text-zinc-500 dark:text-zinc-400">Left</p>
                    </div>
                    <div className="rounded-lg bg-zinc-50 py-1.5 dark:bg-white/[0.04]">
                      <p className="font-mono font-bold text-[#315EEA]">{row.inProgressChapters}</p>
                      <p className="text-zinc-500 dark:text-zinc-400">Active</p>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>
                      Rev: <strong className="text-[#078C99]">{row.revisionCompleted}</strong> done ·{' '}
                      <strong className="text-[#C13D7C]">{row.revisionPending}</strong> pending
                    </span>
                    <span
                      className="inline-flex items-center gap-0.5 font-semibold transition-transform group-hover:translate-x-0.5"
                      style={{ color }}
                    >
                      Chapters
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Complete Syllabus Memory Table */}
      <section className={cardSurface}>
        <div className="border-b border-zinc-200/70 px-6 py-4 dark:border-white/[0.07]">
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
            Detailed Syllabus &amp; Revision Memory Table
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Live snapshot synchronized with Subjects &amp; Chapters and Revision Centre — click any subject row to update chapter completion
          </p>
        </div>
        <div className="p-6">
          <DataTable
            rows={memory.subjects}
            columns={tableColumns}
            rowKey={(r) => r.subject.id}
            searchPlaceholder="Search subjects..."
            searchFn={(r, q) =>
              `${r.subject.name} ${r.subject.shortName} ${r.subject.code}`.toLowerCase().includes(q)
            }
            initialSortKey="pct"
            initialSortDir="desc"
            defaultPageSize={8}
            onRowClick={(row) => onOpenSubject(row.subject.id)}
          />
        </div>
      </section>

      {/* Optional Privacy Lock Panel (OFF by default — zero forced prompts) */}
      <section className={cardSurface}>
        <div className="h-1 w-full bg-[#8051C9]" />
        <div className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: hexToRgba(profile.privacyLockEnabled ? '#159653' : '#8051C9', 0.14),
                  color: profile.privacyLockEnabled ? '#159653' : '#8051C9',
                }}
              >
                {profile.privacyLockEnabled ? (
                  <Lock className="h-5 w-5" />
                ) : (
                  <LockOpen className="h-5 w-5" />
                )}
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                  Optional Privacy Lock
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Disabled by default so STUDY OS 2027 opens immediately. Enable only if you want a local PIN lock on your device.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusLabel
                label={profile.privacyLockEnabled ? 'Lock Enabled' : 'Direct Open'}
                tone={profile.privacyLockEnabled ? 'green' : 'neutral'}
              />
              {profile.privacyLockEnabled && (
                <button
                  type="button"
                  onClick={onLockWorkspace}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8051C9] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Lock Now
                </button>
              )}
            </div>
          </div>

          {lockMessage && (
            <p
              className={`mt-4 rounded-xl px-3.5 py-2 text-xs font-medium ${
                lockMessage.tone === 'green'
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
              }`}
            >
              {lockMessage.text}
            </p>
          )}

          {!profile.privacyLockEnabled ? (
            <form
              onSubmit={(e) => void handleEnablePrivacyLock(e)}
              className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  New PIN (4–8 digits)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 font-mono text-sm tracking-widest dark:text-zinc-100 sm:w-40"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Confirm PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 font-mono text-sm tracking-widest dark:text-zinc-100 sm:w-40"
                />
              </div>
              <button
                type="submit"
                className="btn-press rounded-xl bg-[#8051C9] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap"
              >
                Enable Privacy Lock
              </button>
            </form>
          ) : !showDisableConfirm ? (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setShowDisableConfirm(true)}
                className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400"
              >
                Disable Privacy Lock
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleDisablePrivacyLock(e)}
              className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div>
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Enter current PIN to disable
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  required
                  value={disablePinInput}
                  onChange={(e) => setDisablePinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="input-control mt-1 w-full rounded-xl px-3.5 py-2 font-mono text-sm tracking-widest dark:text-zinc-100 sm:w-44"
                />
              </div>
              <button
                type="submit"
                className="btn-press rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap"
              >
                Confirm Disable
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDisableConfirm(false);
                  setDisablePinInput('');
                }}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-600 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
};
