import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Send, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { calculateChapterProgress, formatDuration } from '../lib/dateUtils';
import type {
  AppSettings,
  Chapter,
  StudySession,
  Subject,
  TestResult,
} from '../types/study';

interface AIStudyAssistantProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  sessions: StudySession[];
  testResults: TestResult[];
}

type AssistantMode =
  | 'explain_chapter'
  | 'revision_plan'
  | 'practice_questions'
  | 'study_plan'
  | 'weak_topics'
  | 'test_analysis'
  | 'free_ask';

const MODES: Array<{ id: AssistantMode; label: string; placeholder: string }> = [
  {
    id: 'explain_chapter',
    label: 'Explain Chapter',
    placeholder: 'e.g. Explain Ohm’s law and series vs parallel resistor combinations with exam tips.',
  },
  {
    id: 'practice_questions',
    label: 'Practice Questions',
    placeholder: 'e.g. Give me 5 board-level questions on Quadratic Equations.',
  },
  {
    id: 'revision_plan',
    label: 'Revision Plan',
    placeholder: 'e.g. Suggest a 7-day revision sequence using my current chapter progress.',
  },
  {
    id: 'study_plan',
    label: 'Study Plan',
    placeholder: 'e.g. Build a balanced daily schedule matching my daily study target.',
  },
  {
    id: 'weak_topics',
    label: 'Weak Topics',
    placeholder: 'Identify which subjects or chapters need priority based on my saved data.',
  },
  {
    id: 'test_analysis',
    label: 'Test Analysis',
    placeholder: 'Analyze my recorded test scores and suggest concrete improvements.',
  },
  {
    id: 'free_ask',
    label: 'Ask Anything',
    placeholder: 'Ask any CBSE Class 10 question across Maths, Science, SST, English, Hindi A, or IT 402...',
  },
];

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  timestamp: number;
}

export const AIStudyAssistant: React.FC<AIStudyAssistantProps> = ({
  settings,
  subjects,
  chapters,
  sessions,
  testResults,
}) => {
  const isOnline = useOnlineStatus();
  const [aiStatus, setAiStatus] = useState<'checking' | 'ready' | 'unconfigured' | 'offline'>('checking');
  const [mode, setMode] = useState<AssistantMode>('explain_chapter');
  const [selectedSubjectId, setSelectedSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    let active = true;
    if (!isOnline) {
      setAiStatus('offline');
      return;
    }
    setAiStatus('checking');
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('unreachable'))))
      .then((data: { aiConfigured?: boolean }) => {
        if (!active) return;
        setAiStatus(data.aiConfigured ? 'ready' : 'unconfigured');
      })
      .catch(() => {
        if (!active) return;
        setAiStatus('offline');
      });
    return () => {
      active = false;
    };
  }, [isOnline]);

  const subjectChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === (selectedSubjectId || subjects[0]?.id))
        .sort((a, b) => a.order - b.order),
    [chapters, selectedSubjectId, subjects]
  );

  const buildLocalContext = (): string => {
    const subj = subjects.find((s) => s.id === selectedSubjectId);
    const ch = selectedChapterId ? chapters.find((c) => c.id === selectedChapterId) : null;

    const lines: string[] = [
      `Daily study target: ${settings.defaultDailyTargetMinutes} minutes/day`,
      `Total recorded study sessions: ${sessions.length}`,
    ];

    if (subj) lines.push(`Focused subject: ${subj.name} (${subj.code})`);
    if (ch) {
      lines.push(
        `Focused chapter: ${ch.name} (status: ${ch.status}, progress: ${calculateChapterProgress(ch)}%, NCERT: ${ch.ncertDone}, Notes: ${ch.notesDone}, Practice: ${ch.practiceDone}, PYQ: ${ch.pyqDone}, Test: ${ch.testDone})`
      );
    }

    lines.push('\nSubject progress summary:');
    for (const s of subjects) {
      const chs = chapters.filter((c) => c.subjectId === s.id);
      const completed = chs.filter((c) => c.status === 'completed').length;
      const secs = sessions
        .filter((sess) => sess.subjectId === s.id)
        .reduce((a, sess) => a + sess.durationSeconds, 0);
      lines.push(`- ${s.name}: ${completed}/${chs.length} chapters completed, ${formatDuration(secs)} studied`);
    }

    if (testResults.length > 0) {
      lines.push('\nRecorded test marks:');
      for (const t of testResults.slice(-12)) {
        const ts = subjects.find((s) => s.id === t.subjectId)?.shortName ?? 'Subject';
        lines.push(`- ${t.date} | ${ts} | ${t.title}: ${t.marksObtained}/${t.maxMarks}`);
      }
    } else {
      lines.push('\nRecorded test marks: none logged yet.');
    }

    return lines.join('\n');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeModeMeta = MODES.find((m) => m.id === mode)!;
    const finalPrompt = prompt.trim() || (mode !== 'free_ask' ? activeModeMeta.placeholder.replace(/^e\.g\.\s*/i, '') : '');
    if (!finalPrompt || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: `[${activeModeMeta.label}] ${finalPrompt}`,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setLoading(true);

    try {
      const response = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          prompt: finalPrompt,
          context: includeContext ? buildLocalContext() : '',
        }),
      });
      const data = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !data.reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'error',
            text: data.error || 'Unable to reach the AI service. Please check your connection and try again.',
            timestamp: Date.now(),
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: data.reply!,
            timestamp: Date.now(),
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'error',
          text: 'Network connection unavailable. The rest of STUDY OS 2027 works completely offline.',
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const currentMode = MODES.find((m) => m.id === mode)!;

  return (
    <div className="space-y-5">
      <div className="surface-card p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
              AI Study Assistant
            </h1>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Optional CBSE Class 10 tutor powered by your server-side AI connection. Never required for offline study tracking.
            </p>
          </div>
          <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300 shrink-0">
            {aiStatus === 'ready'
              ? 'Provider connected'
              : aiStatus === 'unconfigured'
                ? 'API key not configured'
                : aiStatus === 'offline'
                  ? 'Offline / server unreachable'
                  : 'Checking connection...'}
          </span>
        </div>

        {(aiStatus === 'offline' || aiStatus === 'unconfigured') && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-300/60 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>
              {aiStatus === 'offline'
                ? 'You appear to be offline or the local AI server is unreachable. AI requests require an active connection, while all timers, notes, syllabus checklists, analytics, and planner tools continue working locally.'
                : 'No server AI key is configured yet. AI features will stay inactive until GEMINI_API_KEY is configured in the hosting Secrets panel. All local study features remain fully usable.'}
            </span>
          </div>
        )}

        {/* Mode Selector */}
        <div className="mt-5 flex flex-wrap gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`btn-press rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === m.id
                  ? 'accent-border accent-soft-bg accent-text'
                  : 'border-zinc-200 text-zinc-600 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Optional Context Selectors */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select
            value={selectedSubjectId}
            onChange={(e) => {
              setSelectedSubjectId(e.target.value);
              setSelectedChapterId('');
            }}
            className="input-control px-3 py-2 text-xs"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select
            value={selectedChapterId}
            onChange={(e) => setSelectedChapterId(e.target.value)}
            className="input-control px-3 py-2 text-xs"
          >
            <option value="">All chapters in subject</option>
            {subjectChapters.map((c) => (
              <option key={c.id} value={c.id}>{c.order}. {c.name}</option>
            ))}
          </select>

          <label className="surface-subtle flex items-center gap-2 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(e) => setIncludeContext(e.target.checked)}
              className="rounded border-zinc-300"
            />
            Share progress &amp; test scores context
          </label>
        </div>
      </div>

      {/* Conversation Feed */}
      <section className="surface-card flex min-h-[340px] flex-col justify-between">
        <div className="flex-1 space-y-4 p-5">
          {messages.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Choose a mode above and ask a question
              </p>
              <p className="mt-1 max-w-md mx-auto text-xs text-zinc-500 dark:text-zinc-400">
                Responses are generated live from the server-side AI endpoint. STUDY OS 2027 never fabricates or simulates AI answers when offline.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                  msg.role === 'user'
                    ? 'accent-bg ml-auto max-w-2xl text-white'
                    : msg.role === 'error'
                      ? 'max-w-2xl border border-red-300/70 bg-red-50/80 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
                      : 'surface-subtle max-w-3xl text-zinc-800 dark:text-zinc-200'
                }`}
              >
                {msg.text}
              </div>
            ))
          )}
          {loading && (
            <div className="inline-flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              Waiting for AI response...
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex items-end gap-2 border-t border-zinc-200/70 p-4 dark:border-zinc-800"
        >
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            placeholder={currentMode.placeholder}
            className="input-control flex-1 resize-none px-3.5 py-2.5 text-sm placeholder:text-zinc-400"
          />
          <button
            type="submit"
            disabled={loading || !isOnline}
            className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" strokeWidth={1.75} />
            Send
          </button>
        </form>
      </section>
    </div>
  );
};
