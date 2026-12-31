import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  GraduationCap,
  Target,
  XCircle,
} from 'lucide-react';
import { formatDuration } from '../lib/dateUtils';
import type {
  ArenaAttemptRecord,
  Chapter,
  MockTestAttemptRecord,
  NotebookNoteRecord,
  Subject,
} from '../types/study';

interface StudyArenaAnalyticsProps {
  subjects: Subject[];
  chapters: Chapter[];
  attempts: ArenaAttemptRecord[];
  mockAttempts: MockTestAttemptRecord[];
  notebookNotes: NotebookNoteRecord[];
  onPracticeWeakChapter: (subjectId: string, chapterId: string | null) => void;
}

export const StudyArenaAnalytics: React.FC<StudyArenaAnalyticsProps> = React.memo(
  ({ subjects, chapters, attempts, mockAttempts, notebookNotes, onPracticeWeakChapter }) => {
    const metrics = useMemo(() => {
      const totalAttempted = attempts.length;
      const correct = attempts.filter((a) => a.isCorrect === true).length;
      const incorrect = attempts.filter((a) => a.isCorrect === false).length;
      const pendingEval = attempts.filter((a) => a.isCorrect === null).length;
      const totalTimeSeconds = attempts.reduce((s, a) => s + (a.timeSpentSeconds || 0), 0);
      const pyqCompleted = new Set(
        attempts.filter((a) => a.origin === 'user_imported_pyq').map((a) => a.questionId)
      ).size;
      const mocksCompleted = mockAttempts.filter((m) => m.status === 'completed').length;
      const accuracy =
        correct + incorrect > 0 ? Math.round((correct / (correct + incorrect)) * 100) : null;

      // Subject-wise breakdown
      const subjectStats = subjects.map((s) => {
        const subAtt = attempts.filter((a) => a.subjectId === s.id);
        const subCorr = subAtt.filter((a) => a.isCorrect === true).length;
        const subInc = subAtt.filter((a) => a.isCorrect === false).length;
        const subAcc = subCorr + subInc > 0 ? Math.round((subCorr / (subCorr + subInc)) * 100) : 0;
        const subCh = chapters.filter((c) => c.subjectId === s.id);
        const subDoneCh = subCh.filter((c) => c.status === 'completed').length;
        return {
          name: s.shortName,
          correct: subCorr,
          incorrect: subInc,
          accuracy: subAcc,
          chapterPct: subCh.length > 0 ? Math.round((subDoneCh / subCh.length) * 100) : 0,
        };
      });

      // Weak chapters based strictly on real incorrect attempts
      const chapterMistakes = new Map<
        string,
        { chapterId: string | null; subjectId: string; name: string; wrong: number; total: number }
      >();
      for (const att of attempts) {
        const key = att.chapterId || `subj_${att.subjectId}`;
        const chName =
          chapters.find((c) => c.id === att.chapterId)?.name ?? att.topic ?? 'General Practice';
        const cur = chapterMistakes.get(key) ?? {
          chapterId: att.chapterId,
          subjectId: att.subjectId,
          name: chName,
          wrong: 0,
          total: 0,
        };
        cur.total += 1;
        if (att.isCorrect === false) cur.wrong += 1;
        chapterMistakes.set(key, cur);
      }

      const weakChapters = Array.from(chapterMistakes.values())
        .filter((r) => r.wrong > 0)
        .sort((a, b) => b.wrong - a.wrong || b.wrong / b.total - a.wrong / a.total)
        .slice(0, 6);

      // Mastered unique questions (requires correctStreak >= 2)
      const latestByQ = new Map<string, ArenaAttemptRecord>();
      for (const a of [...attempts].sort((x, y) => x.attemptedAt - y.attemptedAt)) {
        latestByQ.set(a.questionId, a);
      }
      const masteredCount = Array.from(latestByQ.values()).filter((a) => a.mastered).length;

      return {
        totalAttempted,
        correct,
        incorrect,
        pendingEval,
        totalTimeSeconds,
        pyqCompleted,
        mocksCompleted,
        accuracy,
        subjectStats,
        weakChapters,
        masteredCount,
      };
    }, [attempts, mockAttempts, subjects, chapters]);

    const tooltipStyle = {
      backgroundColor: 'rgba(13, 16, 23, 0.96)',
      border: '1px solid rgba(255, 255, 255, 0.12)',
      borderRadius: '12px',
      fontSize: '12px',
      color: '#f4f4f5',
    };

    return (
      <div className="space-y-5">
        {/* Top Real Activity KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Questions Attempted', value: metrics.totalAttempted, color: '#315EEA', icon: Target },
            { label: 'Correct Answers', value: metrics.correct, color: '#159653', icon: CheckCircle2 },
            { label: 'Incorrect Answers', value: metrics.incorrect, color: '#DC2626', icon: XCircle },
            { label: 'Practice Time', value: formatDuration(metrics.totalTimeSeconds), color: '#078C99', icon: Clock },
            { label: 'PYQs Completed', value: metrics.pyqCompleted, color: '#D97716', icon: GraduationCap },
            { label: 'Mock Tests / Notes', value: `${metrics.mocksCompleted} / ${notebookNotes.length}`, color: '#8051C9', icon: FileText },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="surface-card p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{item.label}</span>
                  <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                </div>
                <p
                  className="mt-2 font-mono text-xl font-bold tabular-nums"
                  style={{ color: item.color }}
                >
                  {item.value}
                </p>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Subject Accuracy Chart */}
          <div className="surface-card p-6 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#315EEA]" strokeWidth={1.85} />
                <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  Subject-wise Practice Accuracy &amp; Chapter Completion
                </h3>
              </div>
              <span className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                Overall: {metrics.accuracy === null ? 'No scored data' : `${metrics.accuracy}%`}
              </span>
            </div>

            {metrics.totalAttempted === 0 ? (
              <div className="flex h-60 items-center justify-center text-center text-xs text-zinc-500 dark:text-zinc-400">
                Attempt questions in Study Arena or Mock Tests to populate real performance charts.
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.subjectStats} margin={{ top: 8, right: 8, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="accuracy" name="Scored Accuracy %" fill="#159653" radius={[5, 5, 0, 0]} maxBarSize={24} />
                    <Bar dataKey="chapterPct" name="Chapter Done %" fill="#315EEA" radius={[5, 5, 0, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Weak Chapters & Mastery Summary */}
          <div className="surface-card flex flex-col justify-between space-y-4 p-6 lg:col-span-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#D97716]" strokeWidth={1.85} />
                  <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                    Weak Topics from Real Mistakes
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#159653] tabular-nums">
                  <Award className="h-3.5 w-3.5" strokeWidth={1.85} />
                  {metrics.masteredCount} mastered
                </span>
              </div>

              {metrics.weakChapters.length === 0 ? (
                <div className="surface-subtle flex flex-col items-center justify-center py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  <BookOpen className="mb-2 h-5 w-5 text-zinc-400" strokeWidth={1.6} />
                  No incorrect attempts recorded yet. Mistakes discovered in practice appear here automatically.
                </div>
              ) : (
                <ul className="space-y-2">
                  {metrics.weakChapters.map((w) => {
                    const subj = subjects.find((s) => s.id === w.subjectId);
                    return (
                      <li
                        key={`${w.subjectId}_${w.chapterId ?? w.name}`}
                        className="surface-subtle flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                            {w.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            {subj?.shortName ?? 'Subject'} · {w.wrong} wrong of {w.total} attempts
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onPracticeWeakChapter(w.subjectId, w.chapterId)}
                          className="btn-press shrink-0 rounded-lg bg-[#D97716]/15 px-2.5 py-1 text-[11px] font-semibold text-[#D97716] hover:bg-[#D97716]/25"
                        >
                          Practice
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {metrics.pendingEval > 0 && (
              <p className="border-t border-zinc-200/70 pt-3 text-[11px] text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
                {metrics.pendingEval} subjective response{metrics.pendingEval === 1 ? '' : 's'} awaiting manual self-evaluation (excluded from objective accuracy %).
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }
);
