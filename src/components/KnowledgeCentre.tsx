import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns2,
  Eye,
  FileText,
  FolderOpen,
  Hash,
  Heading1,
  Heading2,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  Minus,
  PenLine,
  Pin,
  Plus,
  Quote,
  RotateCw,
  Save,
  Search,
  Sigma,
  Star,
  Trash2,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db } from '../db/database';
import { createId, formatDateLabel, getLocalDateKey } from '../lib/dateUtils';
import { getSubjectColor, hexToRgba } from '../lib/subjectTheme';
import type {
  Chapter,
  KnowledgeNote,
  KnowledgeNoteType,
  ResourceItem,
  Subject,
} from '../types/study';

interface KnowledgeCentreProps {
  subjects: Subject[];
  chapters: Chapter[];
  notes: KnowledgeNote[];
  resources?: ResourceItem[];
}

const NOTE_TYPES: Array<{
  id: KnowledgeNoteType;
  label: string;
  color: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'notes', label: 'Chapter Notes', color: '#315EEA', icon: FileText },
  { id: 'formula', label: 'Formula Sheet', color: '#8051C9', icon: Sigma },
  { id: 'definition', label: 'Definitions', color: '#078C99', icon: BookOpen },
  { id: 'concept', label: 'Key Concepts', color: '#D97716', icon: Lightbulb },
  { id: 'revision', label: 'Revision Summary', color: '#159653', icon: RotateCw },
];

/** Safe inline formatter (bold, italic, inline formula/code) without HTML injection */
function renderInlineTokens(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-zinc-900 dark:text-zinc-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-zinc-800 dark:text-zinc-200">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-zinc-200/75 px-1.5 py-0.5 font-mono text-[0.88em] text-[#315EEA] dark:bg-white/[0.08] dark:text-sky-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const RichNotePreview: React.FC<{ content: string }> = ({ content }) => {
  if (!content.trim()) {
    return (
      <p className="py-8 text-center text-xs text-zinc-400 dark:text-zinc-500">
        Start writing notes, formulas, or definitions to see formatted preview here.
      </p>
    );
  }

  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Formula / code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <div
          key={`code_${i}`}
          className="my-2 rounded-xl border border-[#8051C9]/25 bg-[#8051C9]/[0.07] px-4 py-3 font-mono text-xs text-zinc-900 dark:text-zinc-100"
        >
          {lang && (
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8051C9]">
              {lang}
            </p>
          )}
          <pre className="whitespace-pre-wrap leading-relaxed">{codeLines.join('\n')}</pre>
        </div>
      );
      continue;
    }

    if (line.trim() === '---' || line.trim() === '***') {
      blocks.push(<hr key={`hr_${i}`} className="my-3 border-zinc-200/80 dark:border-white/10" />);
      i += 1;
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push(
        <h3
          key={`h3_${i}`}
          className="mt-3 font-display text-sm font-bold text-zinc-900 dark:text-zinc-100"
        >
          {renderInlineTokens(line.slice(4))}
        </h3>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('## ')) {
      blocks.push(
        <h2
          key={`h2_${i}`}
          className="mt-4 font-display text-base font-bold text-zinc-900 dark:text-zinc-50"
        >
          {renderInlineTokens(line.slice(3))}
        </h2>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('# ')) {
      blocks.push(
        <h1
          key={`h1_${i}`}
          className="mt-4 font-display text-lg font-bold text-zinc-900 dark:text-zinc-50"
        >
          {renderInlineTokens(line.slice(2))}
        </h1>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('> ')) {
      blocks.push(
        <div
          key={`q_${i}`}
          className="my-1.5 rounded-xl border border-[#078C99]/30 bg-[#078C99]/[0.08] px-3.5 py-2 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200"
        >
          {renderInlineTokens(line.slice(2))}
        </div>
      );
      i += 1;
      continue;
    }

    // Checklist lines
    if (/^- \[[ xX]\] /.test(line)) {
      const items: Array<{ checked: boolean; text: string }> = [];
      while (i < lines.length && /^- \[[ xX]\] /.test(lines[i])) {
        const checked = lines[i][3].toLowerCase() === 'x';
        items.push({ checked, text: lines[i].slice(6) });
        i += 1;
      }
      blocks.push(
        <ul key={`chk_${i}`} className="my-1.5 space-y-1">
          {items.map((it, idx) => (
            <li key={idx} className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300">
              <span
                className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                  it.checked
                    ? 'border-transparent bg-[#159653] text-white'
                    : 'border-zinc-400/60'
                }`}
              >
                {it.checked && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
              </span>
              <span className={it.checked ? 'line-through opacity-70' : ''}>
                {renderInlineTokens(it.text)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Bullet list
    if (/^[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*] /.test(lines[i])) {
        items.push(lines[i].slice(2));
        i += 1;
      }
      blocks.push(
        <ul key={`ul_${i}`} className="my-1.5 list-disc space-y-1 pl-5 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineTokens(it)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\d+\. /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol_${i}`} className="my-1.5 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineTokens(it)}</li>
          ))}
        </ol>
      );
      continue;
    }

    if (!line.trim()) {
      blocks.push(<div key={`sp_${i}`} className="h-2" />);
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p_${i}`} className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
        {renderInlineTokens(line)}
      </p>
    );
    i += 1;
  }

  return <div className="space-y-1">{blocks}</div>;
};

export const KnowledgeCentre: React.FC<KnowledgeCentreProps> = ({
  subjects,
  chapters,
  notes,
  resources = [],
}) => {
  const { notify } = useToast();
  const editorRef = useRef<HTMLTextAreaElement>(null);

  // Navigation & Filters
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'recent' | 'pinned' | 'starred'>('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [chapterFilter, setChapterFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | KnowledgeNoteType>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Editor state
  const [editorMode, setEditorMode] = useState<'write' | 'split' | 'preview'>('split');
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [noteType, setNoteType] = useState<KnowledgeNoteType>('notes');
  const [tagsRaw, setTagsRaw] = useState('');
  const [summary, setSummary] = useState('');
  const [linkedResourceIds, setLinkedResourceIds] = useState<string[]>([]);
  const [content, setContent] = useState('');
  const [pinned, setPinned] = useState(false);
  const [starred, setStarred] = useState(false);

  // Autosave tracking
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const creatingRef = useRef(false);
  const editVersionRef = useRef(0);

  // Stats & Tags
  const stats = useMemo(() => {
    const formulas = notes.filter((n) => n.noteType === 'formula').length;
    const definitions = notes.filter((n) => n.noteType === 'definition').length;
    const pinnedCount = notes.filter((n) => n.pinned).length;
    const starredCount = notes.filter((n) => n.starred).length;
    return {
      total: notes.length,
      formulas,
      definitions,
      pinnedCount,
      starredCount,
    };
  }, [notes]);

  const allTags = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      for (const t of n.tags ?? []) {
        const clean = t.trim();
        if (clean) map.set(clean, (map.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [notes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...notes].filter((n) => {
      if (scopeFilter === 'pinned' && !n.pinned) return false;
      if (scopeFilter === 'starred' && !n.starred) return false;
      if (subjectFilter !== 'all' && n.subjectId !== subjectFilter) return false;
      if (chapterFilter !== 'all' && n.chapterId !== chapterFilter) return false;
      if (typeFilter !== 'all' && (n.noteType ?? 'notes') !== typeFilter) return false;
      if (tagFilter && !(n.tags ?? []).includes(tagFilter)) return false;
      if (
        q &&
        !`${n.title} ${n.summary ?? ''} ${n.content} ${n.tags.join(' ')}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (scopeFilter === 'recent') {
      return list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 15);
    }
    return list.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }, [notes, scopeFilter, subjectFilter, chapterFilter, typeFilter, tagFilter, search]);

  const recentlyEdited = useMemo(
    () => [...notes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4),
    [notes]
  );

  const formChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === (subjectId || subjects[0]?.id))
        .sort((a, b) => a.order - b.order),
    [chapters, subjectId, subjects]
  );

  const subjectResources = useMemo(
    () => resources.filter((r) => !subjectId || r.subjectId === subjectId),
    [resources, subjectId]
  );

  const parseTags = (raw: string) =>
    Array.from(
      new Set(
        raw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

  const persistCurrentNote = useCallback(
    async (explicit = false) => {
      const cleanTitle = title.trim();
      if (!cleanTitle) {
        if (explicit) {
          notify({
            title: 'Add a note title',
            message: 'Enter a title before saving this note.',
            tone: 'warning',
          });
        }
        return;
      }
      if (!selectedId && creatingRef.current) return;

      const capturedVersion = editVersionRef.current;
      setSaveState('saving');
      const now = Date.now();
      const tags = parseTags(tagsRaw);

      try {
        if (selectedId) {
          await db.notes.update(selectedId, {
            title: cleanTitle,
            subjectId: subjectId || subjects[0]?.id || '',
            chapterId: chapterId || null,
            noteType,
            tags,
            summary: summary.trim(),
            linkedResourceIds,
            content,
            pinned,
            starred,
            updatedAt: now,
          });
        } else {
          creatingRef.current = true;
          const id = createId('note');
          await db.notes.add({
            id,
            title: cleanTitle,
            subjectId: subjectId || subjects[0]?.id || '',
            chapterId: chapterId || null,
            noteType,
            tags,
            summary: summary.trim(),
            linkedResourceIds,
            content,
            pinned,
            starred,
            createdAt: now,
            updatedAt: now,
          });
          setSelectedId(id);
          creatingRef.current = false;
        }
        if (editVersionRef.current === capturedVersion) {
          setDirty(false);
          setSaveState('saved');
        }
        setLastSavedAt(now);
        if (explicit) {
          notify({ title: 'Note saved', message: cleanTitle, tone: 'success', durationMs: 2200 });
        }
      } catch {
        creatingRef.current = false;
        setSaveState('idle');
        if (explicit) {
          notify({
            title: 'Save failed',
            message: 'Could not save note locally.',
            tone: 'error',
          });
        }
      }
    },
    [
      title,
      selectedId,
      tagsRaw,
      subjectId,
      subjects,
      chapterId,
      noteType,
      summary,
      linkedResourceIds,
      content,
      pinned,
      starred,
      notify,
    ]
  );

  // Debounced autosave
  useEffect(() => {
    if (!dirty) return;
    if (!title.trim()) return;
    const t = window.setTimeout(() => {
      void persistCurrentNote(false);
    }, 850);
    return () => window.clearTimeout(t);
  }, [dirty, title, persistCurrentNote]);

  const openNew = (presetType: KnowledgeNoteType = 'notes') => {
    editVersionRef.current += 1;
    setSelectedId(null);
    setTitle('');
    setSubjectId(subjectFilter !== 'all' ? subjectFilter : subjects[0]?.id ?? '');
    setChapterId(chapterFilter !== 'all' ? chapterFilter : '');
    setNoteType(presetType);
    setTagsRaw('');
    setSummary('');
    setLinkedResourceIds([]);
    setContent(
      presetType === 'formula'
        ? '## Key Formulas\n```formula\n\n```\n'
        : presetType === 'definition'
          ? '## Key Definitions\n> **Term:** Clear textbook definition here.\n'
          : ''
    );
    setPinned(false);
    setStarred(false);
    setDirty(false);
    setSaveState('idle');
    setLastSavedAt(null);
  };

  const openNote = (note: KnowledgeNote) => {
    editVersionRef.current += 1;
    setSelectedId(note.id);
    setTitle(note.title);
    setSubjectId(note.subjectId || subjects[0]?.id || '');
    setChapterId(note.chapterId ?? '');
    setNoteType(note.noteType ?? 'notes');
    setTagsRaw(note.tags.join(', '));
    setSummary(note.summary ?? '');
    setLinkedResourceIds(note.linkedResourceIds ?? []);
    setContent(note.content);
    setPinned(note.pinned);
    setStarred(Boolean(note.starred));
    setDirty(false);
    setSaveState('saved');
    setLastSavedAt(note.updatedAt);
  };

  const markFieldDirty = () => {
    editVersionRef.current += 1;
    setDirty(true);
    setSaveState('idle');
  };

  const insertFormatting = (before: string, after = '', placeholder = 'text') => {
    const el = editorRef.current;
    if (!el) {
      setContent((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${before}${placeholder}${after}`);
      markFieldDirty();
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end) || placeholder;
    const updated = content.slice(0, start) + before + selected + after + content.slice(end);
    setContent(updated);
    markFieldDirty();
    window.requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      const cursorEnd = cursorStart + selected.length;
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const toggleLinkedResource = (resId: string) => {
    setLinkedResourceIds((prev) =>
      prev.includes(resId) ? prev.filter((id) => id !== resId) : [...prev, resId]
    );
    markFieldDirty();
  };

  const handleTogglePinImmediate = async () => {
    const next = !pinned;
    setPinned(next);
    if (selectedId) {
      await db.notes.update(selectedId, { pinned: next, updatedAt: Date.now() });
      notify({
        title: next ? 'Note pinned' : 'Note unpinned',
        tone: 'info',
        durationMs: 2000,
      });
    } else {
      markFieldDirty();
    }
  };

  const handleToggleStarImmediate = async () => {
    const next = !starred;
    setStarred(next);
    if (selectedId) {
      await db.notes.update(selectedId, { starred: next, updatedAt: Date.now() });
      notify({
        title: next ? 'Added to Favourites' : 'Removed from Favourites',
        tone: 'info',
        durationMs: 2000,
      });
    } else {
      markFieldDirty();
    }
  };

  const handleDeleteNote = async () => {
    if (!selectedId) return;
    await db.notes.delete(selectedId);
    setConfirmDeleteId(null);
    openNew();
    notify({ title: 'Note deleted', tone: 'info' });
  };

  return (
    <div className="space-y-5">
      {/* Section Header */}
      <section className="surface-card overflow-hidden">
        <div
          className="h-1 w-full"
          style={{
            background: 'linear-gradient(90deg, #078C99 0%, #315EEA 50%, #8051C9 100%)',
          }}
        />
        <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: 'rgba(7, 140, 153, 0.12)',
                borderColor: 'rgba(7, 140, 153, 0.28)',
                color: '#078C99',
              }}
            >
              <FileText className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
                Knowledge Centre
              </h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                Your structured digital notebook for chapter summaries, formula collections, textbook definitions, and key revision sheets.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openNew('formula')}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-[#8051C9]/35 bg-[#8051C9]/12 px-3 py-2 text-xs font-semibold text-[#8051C9] hover:bg-[#8051C9]/20 whitespace-nowrap"
            >
              <Sigma className="h-3.5 w-3.5" strokeWidth={1.75} />
              + Formula Sheet
            </button>
            <button
              type="button"
              onClick={() => openNew('definition')}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06] whitespace-nowrap"
            >
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
              + Definition
            </button>
            <button
              type="button"
              onClick={() => openNew('notes')}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              New Note
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-y divide-zinc-200/60 border-t border-zinc-200/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-white/[0.06] dark:border-white/[0.07]">
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Saved Notes</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-zinc-900 tabular-nums dark:text-zinc-50">
              {stats.total}
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Formula Sheets</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-[#8051C9] tabular-nums">
              {stats.formulas}
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Pinned</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-[#315EEA] tabular-nums">
              {stats.pinnedCount}
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Favourites</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-amber-500 tabular-nums">
              {stats.starredCount}
            </p>
          </div>
        </div>
      </section>

      {/* Recently Edited Quick Shelf */}
      {recentlyEdited.length > 0 && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {recentlyEdited.map((n) => {
            const subj = subjects.find((s) => s.id === n.subjectId);
            const color = getSubjectColor(subj, n.subjectId);
            const tMeta = NOTE_TYPES.find((t) => t.id === (n.noteType ?? 'notes')) ?? NOTE_TYPES[0];
            const TIcon = tMeta.icon;
            const active = selectedId === n.id;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => openNote(n)}
                className={`surface-card card-interactive p-3.5 text-left transition-colors ${
                  active ? 'accent-border ring-1 ring-[var(--accent)]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-semibold"
                    style={{ color: tMeta.color }}
                  >
                    <TIcon className="h-3 w-3" strokeWidth={1.75} />
                    {tMeta.label}
                  </span>
                  <div className="flex items-center gap-1">
                    {n.pinned && <Pin className="h-3 w-3 accent-text" />}
                    {n.starred && <Star className="h-3 w-3 text-amber-400" fill="currentColor" />}
                  </div>
                </div>
                <p className="mt-1.5 truncate font-display text-xs font-bold text-zinc-900 dark:text-zinc-50">
                  {n.title}
                </p>
                <p className="mt-1 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span style={{ color }}>{subj?.shortName ?? 'Subject'}</span> ·{' '}
                  {formatDateLabel(getLocalDateKey(n.updatedAt))}
                </p>
              </button>
            );
          })}
        </section>
      )}

      {/* Main Split Notebook Interface */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Sidebar: Folders, Filters & Note Cards */}
        <aside className="surface-card flex flex-col gap-3.5 p-4 lg:col-span-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles, formulas, definitions, tags..."
              className="input-control w-full py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          {/* Scope Tabs */}
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-zinc-200/70 p-1 dark:bg-white/[0.06]">
            {(
              [
                ['all', 'All'],
                ['recent', 'Recent'],
                ['pinned', 'Pinned'],
                ['starred', 'Faves'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setScopeFilter(k)}
                className={`btn-press rounded-lg py-1 text-[11px] font-semibold ${
                  scopeFilter === k
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* Note Type Filter */}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | KnowledgeNoteType)}
            className="input-control w-full px-3 py-1.5 text-xs"
          >
            <option value="all">All Note Types</option>
            {NOTE_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>

          {/* Subject & Chapter Folders Tree */}
          <div className="max-h-52 space-y-0.5 overflow-y-auto border-y border-zinc-200/60 py-2 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setSubjectFilter('all');
                setChapterFilter('all');
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                subjectFilter === 'all'
                  ? 'accent-soft-bg accent-text'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.05]'
              }`}
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                All Folders
              </span>
              <span className="font-mono text-[11px] tabular-nums">{notes.length}</span>
            </button>

            {subjects.map((subj) => {
              const color = getSubjectColor(subj);
              const subjNotes = notes.filter((n) => n.subjectId === subj.id);
              const subjChapters = chapters
                .filter((c) => c.subjectId === subj.id)
                .sort((a, b) => a.order - b.order);
              const activeSubj = subjectFilter === subj.id;
              const expanded = Boolean(expandedSubjects[subj.id] || activeSubj);

              return (
                <div key={subj.id}>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSubjectFilter(subj.id);
                        setChapterFilter('all');
                        setExpandedSubjects((p) => ({ ...p, [subj.id]: true }));
                      }}
                      className={`flex min-w-0 flex-1 items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                        activeSubj && chapterFilter === 'all'
                          ? 'font-semibold text-zinc-900 dark:text-zinc-50'
                          : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.04]'
                      }`}
                      style={
                        activeSubj && chapterFilter === 'all'
                          ? { backgroundColor: hexToRgba(color, 0.14) }
                          : undefined
                      }
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate">{subj.shortName}</span>
                      </span>
                      <span className="ml-2 font-mono text-[10px] tabular-nums opacity-75">
                        {subjNotes.length}
                      </span>
                    </button>
                    {subjChapters.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSubjects((p) => ({ ...p, [subj.id]: !expanded }))
                        }
                        className="rounded p-1 text-zinc-400 hover:text-zinc-600"
                        aria-label={`Toggle ${subj.shortName} chapters`}
                      >
                        {expanded ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronRight className="h-3 w-3" />
                        )}
                      </button>
                    )}
                  </div>

                  {expanded && subjChapters.length > 0 && (
                    <div className="ml-3 space-y-0.5 border-l border-zinc-200/70 pl-2 dark:border-white/[0.08]">
                      {subjChapters.map((ch) => {
                        const cnt = subjNotes.filter((n) => n.chapterId === ch.id).length;
                        const activeCh = activeSubj && chapterFilter === ch.id;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => {
                              setSubjectFilter(subj.id);
                              setChapterFilter(ch.id);
                            }}
                            className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] ${
                              activeCh
                                ? 'accent-soft-bg accent-text font-semibold'
                                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.04]'
                            }`}
                          >
                            <span className="truncate">{ch.name}</span>
                            {cnt > 0 && (
                              <span className="ml-1 shrink-0 font-mono text-[10px] tabular-nums">
                                {cnt}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Tag Quick Filter */}
          {allTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Hash className="h-3 w-3 text-zinc-400" strokeWidth={1.75} />
              {allTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setTagFilter((prev) => (prev === tag ? null : tag))}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    tagFilter === tag
                      ? 'accent-bg text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  #{tag} ({count})
                </button>
              ))}
            </div>
          )}

          {/* Notes List */}
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              <FileText className="mx-auto mb-2 h-6 w-6 text-zinc-300 dark:text-zinc-600" strokeWidth={1.75} />
              {notes.length === 0 ? 'No notes saved yet.' : 'No notes match this filter.'}
            </div>
          ) : (
            <ul className="max-h-[420px] space-y-1.5 overflow-y-auto pr-0.5">
              {filtered.map((n) => {
                const subj = subjects.find((s) => s.id === n.subjectId);
                const subjColor = getSubjectColor(subj, n.subjectId);
                const tMeta =
                  NOTE_TYPES.find((t) => t.id === (n.noteType ?? 'notes')) ?? NOTE_TYPES[0];
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openNote(n)}
                      className={`btn-press w-full rounded-xl border p-3 text-left transition-colors ${
                        selectedId === n.id
                          ? 'accent-border accent-soft-bg'
                          : 'border-zinc-200/60 hover:bg-zinc-50 dark:border-white/[0.06] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {n.title}
                        </p>
                        <div className="flex shrink-0 items-center gap-1">
                          {n.pinned && <Pin className="h-3 w-3 accent-text" strokeWidth={1.75} />}
                          {n.starred && (
                            <Star className="h-3 w-3 text-amber-400" strokeWidth={1.75} fill="currentColor" />
                          )}
                        </div>
                      </div>
                      {n.summary && (
                        <p className="mt-1 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                          {n.summary}
                        </p>
                      )}
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400">
                        <span className="font-semibold" style={{ color: subjColor }}>
                          {subj?.shortName ?? 'Subject'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{tMeta.label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatDateLabel(getLocalDateKey(n.updatedAt))}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Right Rich-Text Notebook Editor */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void persistCurrentNote(true);
          }}
          className="surface-card flex flex-col gap-3.5 p-5 lg:col-span-8"
        >
          {/* Top Bar: Title + Actions + Autosave Status */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                markFieldDirty();
              }}
              placeholder="Note title (e.g. Quadratic Equations — Formula & Discriminant Rules)"
              className="input-control flex-1 px-3.5 py-2 font-display text-base font-bold"
            />
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleTogglePinImmediate()}
                className={`btn-press rounded-xl border p-2 ${
                  pinned
                    ? 'accent-border accent-soft-bg accent-text'
                    : 'border-zinc-200 text-zinc-500 hover:text-zinc-900 dark:border-white/10 dark:hover:text-zinc-100'
                }`}
                aria-label="Pin note"
                title={pinned ? 'Unpin note' : 'Pin important note'}
              >
                <Pin className="h-4 w-4" strokeWidth={1.75} />
              </button>

              <button
                type="button"
                onClick={() => void handleToggleStarImmediate()}
                className={`btn-press rounded-xl border p-2 ${
                  starred
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-400'
                    : 'border-zinc-200 text-zinc-500 hover:text-zinc-900 dark:border-white/10 dark:hover:text-zinc-100'
                }`}
                aria-label="Favourite note"
                title={starred ? 'Remove from Favourites' : 'Add to Favourites'}
              >
                <Star className="h-4 w-4" strokeWidth={1.75} fill={starred ? 'currentColor' : 'none'} />
              </button>

              {selectedId && (
                confirmDeleteId === selectedId ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleDeleteNote()}
                      className="btn-press rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="btn-press px-2 text-xs text-zinc-500"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedId)}
                    className="btn-press rounded-xl border border-zinc-200 p-2 text-zinc-400 hover:text-red-500 dark:border-white/10"
                    aria-label="Delete note"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                )
              )}
            </div>
          </div>

          {/* Note Metadata */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <select
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setChapterId('');
                markFieldDirty();
              }}
              className="input-control px-3 py-2 text-xs"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName}
                </option>
              ))}
            </select>

            <select
              value={chapterId}
              onChange={(e) => {
                setChapterId(e.target.value);
                markFieldDirty();
              }}
              className="input-control px-3 py-2 text-xs"
            >
              <option value="">General / Cross-chapter</option>
              {formChapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={noteType}
              onChange={(e) => {
                setNoteType(e.target.value as KnowledgeNoteType);
                markFieldDirty();
              }}
              className="input-control px-3 py-2 text-xs"
            >
              {NOTE_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => {
                setTagsRaw(e.target.value);
                markFieldDirty();
              }}
              placeholder="Tags (comma-separated)"
              className="input-control px-3 py-2 text-xs"
            />
          </div>

          <input
            type="text"
            value={summary}
            onChange={(e) => {
              setSummary(e.target.value);
              markFieldDirty();
            }}
            placeholder="One-line summary or revision gist..."
            className="input-control w-full px-3.5 py-2 text-xs"
          />

          {/* Formatting Toolbar + Editor Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/75 bg-zinc-50/70 px-2.5 py-1.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="flex flex-wrap items-center gap-0.5">
              <button
                type="button"
                onClick={() => insertFormatting('\n# ', '', 'Heading')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Heading 1"
              >
                <Heading1 className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => insertFormatting('\n## ', '', 'Subheading')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Heading 2"
              >
                <Heading2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => insertFormatting('**', '**', 'bold text')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Bold"
              >
                <Bold className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => insertFormatting('*', '*', 'italic text')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Italic"
              >
                <Italic className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <span className="mx-1 h-4 w-px bg-zinc-300/80 dark:bg-white/10" />
              <button
                type="button"
                onClick={() => insertFormatting('\n- ', '', 'Bullet point')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Bullet list"
              >
                <List className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => insertFormatting('\n1. ', '', 'Step 1')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Numbered list"
              >
                <ListOrdered className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => insertFormatting('\n- [ ] ', '', 'Revision item')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Checklist"
              >
                <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <span className="mx-1 h-4 w-px bg-zinc-300/80 dark:bg-white/10" />
              <button
                type="button"
                onClick={() => insertFormatting('\n> **Definition:** ', '', 'State concept clearly')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Definition / Callout box"
              >
                <Quote className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => insertFormatting('\n```formula\n', '\n```\n', 'a^2 + b^2 = c^2')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Formula block"
              >
                <Sigma className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => insertFormatting('\n---\n', '', '')}
                className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
                title="Divider"
              >
                <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="inline-flex rounded-lg bg-zinc-200/70 p-0.5 dark:bg-white/[0.06]">
              {(
                [
                  ['write', 'Write', PenLine],
                  ['split', 'Split', Columns2],
                  ['preview', 'Read', Eye],
                ] as const
              ).map(([mode, lbl, Icon]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setEditorMode(mode)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
                    editorMode === mode
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Icon className="h-3 w-3" strokeWidth={1.75} />
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* Write / Split / Read Area */}
          <div
            className={`grid gap-3 ${
              editorMode === 'split' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {editorMode !== 'preview' && (
              <textarea
                ref={editorRef}
                rows={15}
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  markFieldDirty();
                }}
                placeholder="Write structured notes, derivations, formula blocks, definitions, or bullet points..."
                className="input-control min-h-[340px] w-full resize-y px-4 py-3 font-sans text-sm leading-relaxed"
              />
            )}
            {editorMode !== 'write' && (
              <div className="surface-subtle min-h-[340px] max-h-[520px] overflow-y-auto px-4 py-3.5">
                <RichNotePreview content={content} />
              </div>
            )}
          </div>

          {/* Linked Resources */}
          {subjectResources.length > 0 && (
            <div className="surface-subtle p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Linked Study Resources ({linkedResourceIds.length})
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {subjectResources.map((res) => {
                  const selected = linkedResourceIds.includes(res.id);
                  return (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => toggleLinkedResource(res.id)}
                      className={`btn-press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        selected
                          ? 'accent-border accent-soft-bg accent-text'
                          : 'border-zinc-200 text-zinc-600 hover:bg-white dark:border-white/10 dark:text-zinc-400'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" strokeWidth={2} />}
                      {res.title} ({res.type.toUpperCase()})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Autosave & Manual Save Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-3 dark:border-white/[0.07]">
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
              {saveState === 'saving' ? (
                <span className="text-amber-500">Autosaving changes...</span>
              ) : dirty ? (
                <span>Unsaved changes (autosaves on pause)</span>
              ) : saveState === 'saved' && lastSavedAt ? (
                <span className="text-[#159653]">
                  All changes saved ·{' '}
                  {new Date(lastSavedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              ) : (
                <span>Autosave active</span>
              )}
            </div>

            <button
              type="submit"
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
              {selectedId ? 'Save Now' : 'Create Note'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
