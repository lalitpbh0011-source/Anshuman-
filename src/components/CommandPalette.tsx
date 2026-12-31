import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  FileQuestion,
  FileText,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Sparkles,
  Sun,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { VERIFIED_PRACTICE_BANK } from '../data/cbsePracticeBank';
import type {
  ArenaBookmark,
  ArenaQuestion,
  Chapter,
  CustomMockPaper,
  ExamEvent,
  KnowledgeNote,
  MistakeEntry,
  MockTestAttemptRecord,
  NavRoute,
  NotebookNoteRecord,
  NotebookRecord,
  PaperRepositoryEntry,
  PlannerTask,
  QuestionItem,
  ResourceItem,
  RevisionItem,
  Subject,
} from '../types/study';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: Array<{ id: NavRoute; label: string }>;
  subjects: Subject[];
  chapters: Chapter[];
  tasks: PlannerTask[];
  revisions: RevisionItem[];
  exams: ExamEvent[];
  mistakes: MistakeEntry[];
  questions: QuestionItem[];
  notes: KnowledgeNote[];
  resources: ResourceItem[];
  arenaQuestions?: ArenaQuestion[];
  arenaBookmarks?: ArenaBookmark[];
  mockAttempts?: MockTestAttemptRecord[];
  notebooks?: NotebookRecord[];
  notebookNotes?: NotebookNoteRecord[];
  paperRepo?: PaperRepositoryEntry[];
  mockPapers?: CustomMockPaper[];
  theme: 'light' | 'dark';
  audioMuted: boolean;
  onNavigate: (route: NavRoute, subjectId?: string) => void;
  onStartFocus: () => void;
  onQuickAddTask: () => void;
  onToggleTheme: () => void;
  onToggleMute: () => void;
}

interface PaletteEntry {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  navItems,
  subjects,
  chapters,
  tasks,
  revisions,
  exams,
  mistakes,
  questions,
  notes,
  resources,
  arenaQuestions = [],
  arenaBookmarks = [],
  mockAttempts = [],
  notebooks = [],
  notebookNotes = [],
  paperRepo = [],
  mockPapers = [],
  theme,
  audioMuted,
  onNavigate,
  onStartFocus,
  onQuickAddTask,
  onToggleTheme,
  onToggleMute,
}) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setDebouncedQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handle = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 150);
    return () => window.clearTimeout(handle);
  }, [query, open]);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const allEntries = useMemo<PaletteEntry[]>(() => {
    const entries: PaletteEntry[] = [
      {
        id: 'act_focus',
        group: 'Quick Actions',
        label: 'Start Focus Session',
        subtitle: 'Open Focus Room and start timer',
        icon: Timer,
        action: () => {
          onStartFocus();
          onClose();
        },
      },
      {
        id: 'act_add_task',
        group: 'Quick Actions',
        label: 'Quick Add Task',
        subtitle: 'Schedule a study block (Shift+N)',
        icon: Plus,
        action: () => {
          onClose();
          onQuickAddTask();
        },
      },
      {
        id: 'act_theme',
        group: 'Quick Actions',
        label: theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        subtitle: 'Appearance preference',
        icon: theme === 'dark' ? Sun : Moon,
        action: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act_mute',
        group: 'Quick Actions',
        label: audioMuted ? 'Unmute Ambient Audio' : 'Mute Ambient Audio',
        subtitle: 'Shift+M',
        icon: audioMuted ? Volume2 : VolumeX,
        action: () => {
          onToggleMute();
          onClose();
        },
      },
    ];

    for (const nav of navItems) {
      entries.push({
        id: `nav_${nav.id}`,
        group: 'Navigation',
        label: nav.label,
        subtitle: 'Go to section',
        icon: LayoutDashboard,
        action: () => {
          onNavigate(nav.id);
          onClose();
        },
      });
    }
    entries.push({
      id: 'nav_assistant',
      group: 'Navigation',
      label: 'AI Study Assistant',
      subtitle: 'Go to section',
      icon: Sparkles,
      action: () => {
        onNavigate('assistant');
        onClose();
      },
    });

    for (const s of subjects) {
      entries.push({
        id: `subj_${s.id}`,
        group: 'Subjects',
        label: s.name,
        subtitle: s.shortName,
        icon: BookOpen,
        action: () => {
          onNavigate('subjects', s.id);
          onClose();
        },
      });
    }

    for (const c of chapters) {
      entries.push({
        id: `ch_${c.id}`,
        group: 'Chapters',
        label: c.name,
        subtitle: subjectMap.get(c.subjectId)?.shortName ?? 'Chapter',
        icon: BookOpen,
        action: () => {
          onNavigate('subjects', c.subjectId);
          onClose();
        },
      });
    }

    for (const t of tasks.slice(0, 60)) {
      entries.push({
        id: `task_${t.id}`,
        group: 'Tasks',
        label: t.title,
        subtitle: `${t.date} · ${t.completed ? 'Completed' : 'Pending'}`,
        icon: CalendarCheck,
        action: () => {
          onNavigate('planner');
          onClose();
        },
      });
    }

    for (const r of revisions.filter((x) => x.status === 'pending').slice(0, 30)) {
      const ch = chapters.find((c) => c.id === r.chapterId);
      entries.push({
        id: `rev_${r.id}`,
        group: 'Revisions',
        label: ch?.name ?? 'Revision Reminder',
        subtitle: `Due ${r.scheduledDate}`,
        icon: CalendarClock,
        action: () => {
          onNavigate('revisions');
          onClose();
        },
      });
    }

    for (const ex of exams) {
      entries.push({
        id: `exam_${ex.id}`,
        group: 'Exams',
        label: ex.title,
        subtitle: ex.date,
        icon: GraduationCap,
        action: () => {
          onNavigate('exams');
          onClose();
        },
      });
    }

    for (const m of mistakes.slice(0, 40)) {
      entries.push({
        id: `mistake_${m.id}`,
        group: 'Mistake Tracker',
        label: m.topic,
        subtitle: `${m.category} · ${m.status}`,
        icon: AlertTriangle,
        action: () => {
          onNavigate('mistakes');
          onClose();
        },
      });
    }

    for (const q of questions.slice(0, 40)) {
      entries.push({
        id: `q_${q.id}`,
        group: 'Question Bank',
        label: q.question.slice(0, 80),
        subtitle: `${subjectMap.get(q.subjectId)?.shortName ?? 'Subject'} · ${q.difficulty}`,
        icon: FileQuestion,
        action: () => {
          onNavigate('questions');
          onClose();
        },
      });
    }

    for (const n of notes.slice(0, 40)) {
      entries.push({
        id: `note_${n.id}`,
        group: 'Knowledge Notes',
        label: n.title,
        subtitle: n.tags.join(', ') || subjectMap.get(n.subjectId)?.shortName,
        icon: FileText,
        action: () => {
          onNavigate('knowledge');
          onClose();
        },
      });
    }

    for (const res of resources.slice(0, 40)) {
      entries.push({
        id: `res_${res.id}`,
        group: 'Resources',
        label: res.title,
        subtitle: `${res.type.toUpperCase()} · ${subjectMap.get(res.subjectId)?.shortName ?? ''}`,
        icon: FolderOpen,
        action: () => {
          onNavigate('resources');
          onClose();
        },
      });
    }

    const arenaLookup = new Map<string, ArenaQuestion>();
    for (const aq of VERIFIED_PRACTICE_BANK) {
      arenaLookup.set(aq.id, aq);
      entries.push({
        id: `arena_cur_${aq.id}`,
        group: 'Study Arena',
        label: aq.question.slice(0, 88),
        subtitle: `${subjectMap.get(aq.subjectId)?.shortName ?? aq.subjectId} · ${aq.topic} · ${aq.questionType.replace('_', ' ').toUpperCase()}`,
        keywords: `${aq.chapterName ?? ''} ${aq.tags.join(' ')} ${aq.difficulty} ${aq.origin}`,
        icon: Trophy,
        action: () => {
          onNavigate('arena');
          onClose();
        },
      });
    }

    for (const aq of arenaQuestions.slice(0, 60)) {
      arenaLookup.set(aq.id, aq);
      entries.push({
        id: `arena_imp_${aq.id}`,
        group: aq.origin === 'user_imported_pyq' ? 'Imported PYQs' : 'Study Arena',
        label: aq.question.slice(0, 88),
        subtitle: `${subjectMap.get(aq.subjectId)?.shortName ?? aq.subjectId} · ${aq.examYear ?? aq.topic} · ${aq.marks}M`,
        keywords: `${aq.chapterName ?? ''} ${aq.tags.join(' ')} ${aq.questionType} ${aq.difficulty}`,
        icon: Trophy,
        action: () => {
          onNavigate('arena');
          onClose();
        },
      });
    }

    for (const bm of arenaBookmarks.slice(0, 50)) {
      const qObj = arenaLookup.get(bm.questionId) ?? bm.questionSnapshot;
      entries.push({
        id: `bm_${bm.id}`,
        group: 'Personal Bank',
        label: (qObj?.question ?? bm.personalExplanation ?? 'Saved Question').slice(0, 88),
        subtitle: `${bm.category.replace('_', ' ')}${bm.tags.length ? ` · ${bm.tags.join(', ')}` : ''}`,
        keywords: `${bm.personalExplanation ?? ''} ${bm.tags.join(' ')}`,
        icon: Bookmark,
        action: () => {
          onNavigate('arena');
          onClose();
        },
      });
    }

    const nbMap = new Map(notebooks.map((nb) => [nb.id, nb]));
    for (const nb of notebooks.slice(0, 30)) {
      entries.push({
        id: `nb_${nb.id}`,
        group: 'Notebooks',
        label: nb.title,
        subtitle: nb.category.replace('_', ' '),
        icon: NotebookPen,
        action: () => {
          onNavigate('notebooks');
          onClose();
        },
      });
    }

    for (const n of notebookNotes.slice(0, 80)) {
      const nbTitle = nbMap.get(n.notebookId)?.title ?? 'Notebook';
      entries.push({
        id: `nbn_${n.id}`,
        group: 'Digital Notes',
        label: n.title || 'Untitled Note',
        subtitle: `${nbTitle}${n.tags.length ? ` · ${n.tags.join(', ')}` : ''}`,
        keywords: `${n.tags.join(' ')} ${n.content.slice(0, 120)}`,
        icon: FileText,
        action: () => {
          onNavigate('notebooks');
          onClose();
        },
      });
    }

    for (const mock of mockAttempts.slice(0, 30)) {
      const mockDate = new Date(mock.startedAt).toLocaleDateString();
      entries.push({
        id: `mock_${mock.id}`,
        group: 'Mock Tests',
        label: mock.title,
        subtitle: `${mock.status === 'completed' ? 'Completed' : 'In Progress'} · ${mock.questions.length} Qs · ${mockDate}`,
        icon: ClipboardCheck,
        action: () => {
          onNavigate('mock_tests');
          onClose();
        },
      });
    }

    for (const paper of paperRepo.slice(0, 40)) {
      entries.push({
        id: `paper_${paper.id}`,
        group: 'PYQ Repository',
        label: paper.title,
        subtitle: `${paper.year} · Code ${paper.paperCode} · ${paper.paperSet} · ${paper.maxMarks}M`,
        keywords: `${paper.chapterFocus} ${paper.paperType} ${paper.language}`,
        icon: FileText,
        action: () => {
          onNavigate('arena');
          onClose();
        },
      });
    }

    for (const mp of mockPapers.slice(0, 30)) {
      entries.push({
        id: `mp_${mp.id}`,
        group: 'Saved Papers',
        label: mp.title,
        subtitle: `${mp.sections.length} sections · ${mp.questions.length} Qs · ${mp.computedMarks}M`,
        icon: ClipboardCheck,
        action: () => {
          onNavigate('mock_tests');
          onClose();
        },
      });
    }

    return entries;
  }, [
    navItems,
    subjects,
    chapters,
    tasks,
    revisions,
    exams,
    mistakes,
    questions,
    notes,
    resources,
    arenaQuestions,
    arenaBookmarks,
    mockAttempts,
    notebooks,
    notebookNotes,
    paperRepo,
    mockPapers,
    theme,
    audioMuted,
    subjectMap,
    onNavigate,
    onStartFocus,
    onQuickAddTask,
    onToggleTheme,
    onToggleMute,
    onClose,
  ]);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return allEntries.slice(0, 20);
    return allEntries
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q) ||
          (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
          (item.keywords && item.keywords.toLowerCase().includes(q))
      )
      .slice(0, 32);
  }, [allEntries, debouncedQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [debouncedQuery]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].action();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global search and command palette"
    >
      <div
        className="modal-enter w-full max-w-xl overflow-hidden rounded-2xl border border-zinc-200/85 bg-white/95 shadow-2xl backdrop-blur-2xl dark:border-white/[0.11] dark:bg-[#101319]/96"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-zinc-200/75 px-4 py-3.5 dark:border-white/[0.08]">
          <Search className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.75} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapters, tasks, notes, exams, or run an action..."
            className="flex-1 bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          <button
            type="button"
            onClick={onClose}
            className="btn-press rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
            aria-label="Close search"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No matching records or commands found.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {filtered.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === activeIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={item.action}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        active
                          ? 'accent-soft-bg text-zinc-900 dark:text-zinc-50'
                          : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'accent-text' : 'text-zinc-400'}`}
                        strokeWidth={1.75}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{item.label}</p>
                        {item.subtitle && (
                          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-md border border-zinc-200/70 bg-zinc-50/80 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-400">
                        {item.group}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-200/70 px-4 py-2 text-[11px] text-zinc-500 dark:border-white/[0.06] dark:text-zinc-400">
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
          <kbd className="rounded border border-zinc-200 bg-zinc-100/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-300">
            ⌘K / Ctrl+K
          </kbd>
        </div>
      </div>
    </div>
  );
};
