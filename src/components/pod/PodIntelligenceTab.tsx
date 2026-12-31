import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Bookmark,
  CalendarClock,
  Check,
  Clock,
  Flame,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import {
  clearPodMemories,
  deletePodMemory,
  isPodMemoryEnabled,
  listPodMemories,
  savePodMemory,
  setPodMemoryEnabled,
  updatePodMemory,
} from '../../lib/podMemory';
import {
  executePodAction,
  type PodActionApplyPlan,
} from '../../lib/podActions';
import {
  DEFAULT_PROACTIVE_PREFS,
  loadProactivePrefs,
  saveProactivePrefs,
  type ProactiveFrequency,
  type ProactivePrefs,
} from '../../lib/proactiveEngine';
import { requestPodAsk } from '../../lib/podWorkspaceBridge';
import {
  analyzeStudyIntelligence,
  buildAutonomousDailyPlan,
  buildSmartPracticeRecommendation,
  loadFullStudyDataset,
  type AutonomousPlanBlock,
  type SmartPracticeRecommendation,
  type StudyAnalysisReport,
} from '../../lib/studyIntelligence';
import type { NavRoute, PodMemoryCategory, PodMemoryEntry } from '../../types/study';

interface PodIntelligenceTabProps {
  currentRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  onActionDone?: () => void;
}

const MEMORY_CATEGORY_LABELS: Record<PodMemoryCategory, string> = {
  study_goal: 'Goal',
  weak_topic: 'Weak Topic',
  learning_style: 'Style',
  exam_target: 'Exam',
  study_note: 'Note',
};

export const PodIntelligenceTab: React.FC<PodIntelligenceTabProps> = ({
  onNavigate,
  onActionDone,
}) => {
  const [loading, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<StudyAnalysisReport | null>(null);
  const [smartPractice, setSmartPractice] = useState<SmartPracticeRecommendation | null>(null);
  const [planBlocks, setPlanBlocks] = useState<AutonomousPlanBlock[]>([]);
  const [planBudgetMins, setPlanBudgetMins] = useState(120);
  const [planStatus, setPlanStatus] = useState<string | null>(null);
  const [applyingPlan, setApplyingPlan] = useState(false);

  const [memories, setMemories] = useState<PodMemoryEntry[]>([]);
  const [memoryEnabled, setMemoryEnabled] = useState(() => isPodMemoryEnabled());
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCat, setNewMemoryCat] = useState<PodMemoryCategory>('study_goal');

  const [proactivePrefs, setProactivePrefs] = useState<ProactivePrefs>(() => loadProactivePrefs());

  const refreshData = useCallback(async () => {
    setLoading(true);
    try {
      const [dataset, mems] = await Promise.all([loadFullStudyDataset(), listPodMemories()]);
      const report = analyzeStudyIntelligence(dataset);
      setAnalysis(report);
      setSmartPractice(buildSmartPracticeRecommendation(report));
      setMemories(mems);

      const defaultBudget = Math.min(
        240,
        Math.max(60, report.dailyTargetMinutes - report.todayMinutes)
      );
      setPlanBudgetMins((prev) => (prev === 120 ? defaultBudget : prev));

      const todayTasks = dataset.tasks.filter((t) => t.date === report.todayKey);
      const now = new Date();
      const nextHour = `${String(Math.min(21, Math.max(8, now.getHours() + 1))).padStart(2, '0')}:00`;
      setPlanBlocks(
        buildAutonomousDailyPlan({
          analysis: report,
          subjects: dataset.subjects,
          chapters: dataset.chapters,
          existingDayTasks: todayTasks,
          availableMinutes: defaultBudget,
          startTimeHHMM: nextHour,
          breakMinutes: 10,
        })
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const handleRebuildPlan = async (minutes: number) => {
    setPlanBudgetMins(minutes);
    setPlanStatus(null);
    const dataset = await loadFullStudyDataset();
    const report = analyzeStudyIntelligence(dataset);
    const todayTasks = dataset.tasks.filter((t) => t.date === report.todayKey);
    const now = new Date();
    const nextHour = `${String(Math.min(21, Math.max(8, now.getHours() + 1))).padStart(2, '0')}:00`;
    setPlanBlocks(
      buildAutonomousDailyPlan({
        analysis: report,
        subjects: dataset.subjects,
        chapters: dataset.chapters,
        existingDayTasks: todayTasks,
        availableMinutes: minutes,
        startTimeHHMM: nextHour,
        breakMinutes: 10,
      })
    );
  };

  const handleApprovePlan = async () => {
    if (!analysis || planBlocks.length === 0 || applyingPlan) return;
    setApplyingPlan(true);
    try {
      const action: PodActionApplyPlan = {
        id: 'intel-plan',
        type: 'apply_daily_plan',
        date: analysis.todayKey,
        blocks: planBlocks,
        status: 'pending',
      };
      const msg = await executePodAction(action, onNavigate);
      setPlanStatus(msg);
      onActionDone?.();
      await refreshData();
    } finally {
      setApplyingPlan(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoryText.trim()) return;
    const saved = await savePodMemory({
      category: newMemoryCat,
      content: newMemoryText,
      source: 'user',
    });
    if (saved) {
      setNewMemoryText('');
      setMemories(await listPodMemories());
    }
  };

  const handleToggleMemoryEnabled = (enabled: boolean) => {
    setPodMemoryEnabled(enabled);
    setMemoryEnabled(enabled);
  };

  const handleUpdateProactive = (patch: Partial<ProactivePrefs>) => {
    const next = { ...proactivePrefs, ...patch };
    setProactivePrefs(next);
    saveProactivePrefs(next);
  };

  if (loading && !analysis) {
    return (
      <div className="flex h-40 items-center justify-center text-xs text-zinc-400">
        Analyzing real workspace records…
      </div>
    );
  }

  return (
    <div className="space-y-3 text-xs">
      {/* Real Study Intelligence Summary */}
      <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-cyan-300" strokeWidth={2} />
            <h3 className="font-semibold text-zinc-100">Study Intelligence</h3>
          </div>
          <button
            type="button"
            onClick={() => void refreshData()}
            aria-label="Refresh study intelligence"
            className="btn-press inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-white/[0.1]"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            <span>Sync</span>
          </button>
        </div>

        {analysis && (
          <>
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-1.5 py-1.5">
                <p className="text-[10px] text-zinc-400">7d Study</p>
                <p className="font-mono text-xs font-bold text-zinc-100 tabular-nums">
                  {analysis.weeklyMinutes}m
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-1.5 py-1.5">
                <p className="text-[10px] text-zinc-400">Due Rev</p>
                <p className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                  {analysis.dueRevisionsCount}
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-1.5 py-1.5">
                <p className="text-[10px] text-zinc-400">Mistakes</p>
                <p className="font-mono text-xs font-bold text-rose-300 tabular-nums">
                  {analysis.unresolvedMistakesCount}
                </p>
              </div>
            </div>

            {analysis.weakTopics.length > 0 ? (
              <div className="mt-2.5 space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Priority Gaps
                </p>
                {analysis.weakTopics.slice(0, 3).map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#060b16]/80 px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-100">
                        {w.subjectName}: {w.topic}
                      </p>
                      <p className="truncate text-[10px] text-zinc-400">{w.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        requestPodAsk({
                          prompt: `Teach me "${w.topic}" in ${w.subjectName} step-by-step and highlight common board mistakes.`,
                          teacherMode: true,
                        })
                      }
                      className="btn-press shrink-0 rounded-md border border-cyan-400/30 bg-cyan-500/12 px-2 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/22"
                    >
                      Teach
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[10.5px] text-zinc-400">
                No weak-topic flags detected yet. Log focus sessions, tests, or Study Arena attempts to surface personalized priorities.
              </p>
            )}

            {smartPractice && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1 text-[10px] font-semibold text-indigo-200">
                    <Target className="h-3 w-3 shrink-0" />
                    Targeted Practice ({smartPractice.suggestedDifficulty})
                  </p>
                  <p className="truncate text-[11px] font-medium text-zinc-100">
                    {smartPractice.subjectName} · {smartPractice.topic}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(smartPractice.actionRoute)}
                  className="btn-press shrink-0 rounded-lg bg-indigo-500/28 px-2 py-1 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/40"
                >
                  Open
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Autonomous Daily Plan Builder (Preview + Confirm) */}
      <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-emerald-300" strokeWidth={2} />
            <h3 className="font-semibold text-zinc-100">Autonomous Daily Plan</h3>
          </div>
          <div className="flex items-center gap-1">
            {[90, 150, 240].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => void handleRebuildPlan(m)}
                className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold ${
                  planBudgetMins === m
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {Math.round((m / 60) * 10) / 10}h
              </button>
            ))}
          </div>
        </div>

        {planBlocks.length > 0 ? (
          <div className="space-y-1">
            {planBlocks.map((b) => (
              <div
                key={b.id}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[10.5px] ${
                  b.kind === 'break'
                    ? 'border-white/[0.04] bg-white/[0.015] text-zinc-400'
                    : 'border-white/[0.07] bg-[#060b16]/80 text-zinc-100'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{b.title}</p>
                  <p className="truncate text-[9.5px] text-zinc-400">
                    {b.subjectName} · {b.reason}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-cyan-300 tabular-nums">
                  {b.startTime} ({b.durationMinutes}m)
                </span>
              </div>
            ))}

            <div className="mt-2 flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={applyingPlan}
                onClick={() => void handleApprovePlan()}
                className="btn-press inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{applyingPlan ? 'Saving…' : 'Approve & Add to Planner'}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('planner')}
                className="btn-press rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[10.5px] text-zinc-300 hover:bg-white/[0.09]"
              >
                Open Planner
              </button>
            </div>
            {planStatus && (
              <p className="mt-1 text-[10px] text-emerald-300">{planStatus}</p>
            )}
          </div>
        ) : (
          <p className="text-[10.5px] text-zinc-400">
            All chapters and tasks for today are cleared! Add tasks or revisions to generate a block plan.
          </p>
        )}
      </section>

      {/* Proactive Companion Controls */}
      <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {proactivePrefs.enabled ? (
              <Bell className="h-3.5 w-3.5 text-amber-300" strokeWidth={2} />
            ) : (
              <BellOff className="h-3.5 w-3.5 text-zinc-500" strokeWidth={2} />
            )}
            <h3 className="font-semibold text-zinc-100">Proactive Study Coach</h3>
          </div>
          <button
            type="button"
            onClick={() => handleUpdateProactive({ enabled: !proactivePrefs.enabled })}
            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
              proactivePrefs.enabled
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-white/10 bg-white/[0.04] text-zinc-400'
            }`}
          >
            {proactivePrefs.enabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(['low', 'balanced', 'active'] as ProactiveFrequency[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => handleUpdateProactive({ frequency: f })}
              className={`rounded-md px-2 py-0.5 text-[10px] font-medium capitalize ${
                proactivePrefs.frequency === f
                  ? 'bg-cyan-500/22 text-cyan-200'
                  : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {f}
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              handleUpdateProactive({ quietHoursEnabled: !proactivePrefs.quietHoursEnabled })
            }
            className={`ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] ${
              proactivePrefs.quietHoursEnabled
                ? 'bg-indigo-500/20 text-indigo-200'
                : 'bg-white/[0.04] text-zinc-400'
            }`}
          >
            <Clock className="h-2.5 w-2.5" />
            <span>
              Quiet {proactivePrefs.quietHoursEnabled ? `${proactivePrefs.quietStart}–${proactivePrefs.quietEnd}` : 'Off'}
            </span>
          </button>
        </div>

        {proactivePrefs.quietHoursEnabled && (
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <label className="flex items-center justify-between gap-1 rounded border border-white/[0.07] bg-white/[0.02] px-2 py-1 text-zinc-300">
              <span>From</span>
              <input
                type="time"
                value={proactivePrefs.quietStart}
                onChange={(e) =>
                  handleUpdateProactive({
                    quietStart: e.target.value || DEFAULT_PROACTIVE_PREFS.quietStart,
                  })
                }
                className="bg-transparent font-mono text-zinc-100 focus:outline-none"
              />
            </label>
            <label className="flex items-center justify-between gap-1 rounded border border-white/[0.07] bg-white/[0.02] px-2 py-1 text-zinc-300">
              <span>To</span>
              <input
                type="time"
                value={proactivePrefs.quietEnd}
                onChange={(e) =>
                  handleUpdateProactive({
                    quietEnd: e.target.value || DEFAULT_PROACTIVE_PREFS.quietEnd,
                  })
                }
                className="bg-transparent font-mono text-zinc-100 focus:outline-none"
              />
            </label>
          </div>
        )}
      </section>

      {/* Study Memory Inspector (Inspectable / Editable / Deletable) */}
      <section className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Bookmark className="h-3.5 w-3.5 text-violet-300" strokeWidth={2} />
            <h3 className="font-semibold text-zinc-100">Study Memory ({memories.length})</h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleToggleMemoryEnabled(!memoryEnabled)}
              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                memoryEnabled
                  ? 'border-violet-400/35 bg-violet-500/15 text-violet-200'
                  : 'border-white/10 bg-white/[0.04] text-zinc-400'
              }`}
            >
              {memoryEnabled ? 'Enabled' : 'Paused'}
            </button>
            {memories.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await clearPodMemories();
                  setMemories([]);
                }}
                className="rounded-md border border-rose-400/25 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <form onSubmit={(e) => void handleAddMemory(e)} className="flex gap-1">
          <select
            value={newMemoryCat}
            onChange={(e) => setNewMemoryCat(e.target.value as PodMemoryCategory)}
            aria-label="Memory category"
            className="rounded-lg border border-white/10 bg-[#060b16] px-1.5 py-1 text-[10px] text-zinc-200"
          >
            {Object.entries(MEMORY_CATEGORY_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={newMemoryText}
            onChange={(e) => setNewMemoryText(e.target.value)}
            placeholder="Save goal, weak topic, or style preference…"
            maxLength={160}
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#060b16] px-2 py-1 text-[10.5px] text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newMemoryText.trim()}
            aria-label="Save study memory"
            className="btn-press rounded-lg border border-violet-400/35 bg-violet-500/20 px-2 py-1 text-violet-100 hover:bg-violet-500/30 disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </form>

        {memories.length > 0 ? (
          <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
            {memories.map((m) => (
              <div
                key={m.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#060b16]/80 px-2 py-1.5"
              >
                <div className="min-w-0">
                  <span className="inline-block rounded bg-white/[0.07] px-1 py-0.2 text-[9px] font-semibold text-zinc-300">
                    {MEMORY_CATEGORY_LABELS[m.category]}
                    {m.subjectName ? ` · ${m.subjectName}` : ''}
                  </span>
                  <p className="mt-0.5 text-[10.5px] leading-snug text-zinc-200">{m.content}</p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await updatePodMemory(m.id, { pinned: !m.pinned });
                      setMemories(await listPodMemories());
                    }}
                    title={m.pinned ? 'Unpin memory' : 'Pin memory'}
                    className="rounded p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-amber-300"
                  >
                    {m.pinned ? <Pin className="h-3 w-3 text-amber-300" /> : <PinOff className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deletePodMemory(m.id);
                      setMemories(await listPodMemories());
                    }}
                    title="Delete memory"
                    className="rounded p-1 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-200"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[10px] text-zinc-500">
            No saved study memories yet. Add preferences or type &ldquo;Remember that I prefer visual steps in Hinglish&rdquo; in chat.
          </p>
        )}
      </section>

      {analysis && analysis.weakTopics.length === 0 && analysis.weeklyMinutes === 0 && (
        <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-[10px] text-zinc-400">
          <Flame className="h-3 w-3 shrink-0 text-amber-300" />
          <span>Tip: Complete a Focus session or log a test score to unlock trend insights.</span>
        </div>
      )}
    </div>
  );
};
