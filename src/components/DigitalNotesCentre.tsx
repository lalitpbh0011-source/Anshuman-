import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  BookOpen,
  Clock,
  Columns2,
  Eye,
  FilePlus2,
  FileText,
  FileUp,
  Heading1,
  Heading2,
  Highlighter,
  History,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Minus,
  PenLine,
  Pin,
  Plus,
  Printer,
  Quote,
  Search,
  Sigma,
  Star,
  Table2,
  Trash2,
  Underline,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db } from '../db/database';
import { createId, formatDateLabel } from '../lib/dateUtils';
import type {
  Chapter,
  NotebookCategory,
  NotebookNoteRecord,
  NotebookRecord,
  Subject,
} from '../types/study';

interface DigitalNotesCentreProps {
  subjects: Subject[];
  chapters: Chapter[];
  notebooks: NotebookRecord[];
  notebookNotes: NotebookNoteRecord[];
}

const NOTEBOOK_COLORS = ['#315EEA', '#159653', '#D97716', '#C13D7C', '#8051C9', '#078C99', '#DC2626'];

/** Safe inline token renderer (Bold, Italic, Underline, Highlight, Inline Formula/Code) — zero XSS */
function renderInline(text: string): React.ReactNode[] {
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|__[^_]+__|==[^=]+==|`[^`]+`)/g;
  const parts = text.split(regex);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx} className="font-semibold text-zinc-900 dark:text-zinc-50">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
      return <u key={idx} className="underline decoration-[#315EEA] underline-offset-2">{part.slice(2, -2)}</u>;
    }
    if (part.startsWith('==') && part.endsWith('==') && part.length > 4) {
      return (
        <mark key={idx} className="rounded bg-amber-300/45 px-1 text-zinc-900 dark:bg-amber-400/25 dark:text-amber-100">
          {part.slice(2, -2)}
        </mark>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx} className="italic">{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-zinc-200/75 px-1.5 py-0.5 font-mono text-[0.88em] text-[#315EEA] dark:bg-white/[0.08] dark:text-sky-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SafeNotePreview: React.FC<{ content: string }> = ({ content }) => {
  if (!content.trim()) {
    return (
      <p className="py-10 text-center text-xs text-zinc-400">
        Write notes, equations, tables, or highlights to preview them here.
      </p>
    );
  }
  const lines = content.split('\n');
  const nodes: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Equation / code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i += 1;
      }
      nodes.push(
        <div key={`b_${i}`} className="my-2.5 overflow-x-auto rounded-xl border border-[#315EEA]/25 bg-[#315EEA]/[0.06] p-3.5">
          {lang && <p className="mb-1 text-[10px] font-semibold uppercase text-[#315EEA]">{lang}</p>}
          <pre className="font-mono text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap">
            {buf.join('\n')}
          </pre>
        </div>
      );
      i += 1;
      continue;
    }

    // Markdown image safely rendered only for data:image/* URLs
    const imgMatch = line.trim().match(/^!\[([^\]]*)\]\((data:image\/[^)]+)\)$/);
    if (imgMatch) {
      nodes.push(
        <figure key={`img_${i}`} className="my-3">
          <img
            src={imgMatch[2]}
            alt={imgMatch[1] || 'Note diagram'}
            className="max-h-72 rounded-xl border border-zinc-200/80 object-contain dark:border-white/10"
          />
          {imgMatch[1] && <figcaption className="mt-1 text-[11px] text-zinc-500">{imgMatch[1]}</figcaption>}
        </figure>
      );
      i += 1;
      continue;
    }

    // Table block
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      const rows = tableLines
        .filter((l) => !/^\|[\s\-:|]+\|$/.test(l))
        .map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));
      if (rows.length > 0) {
        nodes.push(
          <div key={`tbl_${i}`} className="my-3 overflow-x-auto rounded-xl border border-zinc-200/80 dark:border-white/10">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-100/80 dark:bg-white/[0.06]">
                <tr>
                  {rows[0].map((cell, ci) => (
                    <th key={ci} className="px-3 py-2 font-semibold text-zinc-900 dark:text-zinc-50">{renderInline(cell)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
                {rows.slice(1).map((r, ri) => (
                  <tr key={ri}>
                    {r.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{renderInline(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      continue;
    }

    if (line.startsWith('# ')) {
      nodes.push(<h1 key={`h1_${i}`} className="mt-4 mb-1.5 font-display text-xl font-bold text-zinc-900 dark:text-zinc-50">{renderInline(line.slice(2))}</h1>);
    } else if (line.startsWith('## ')) {
      nodes.push(<h2 key={`h2_${i}`} className="mt-3 mb-1 font-display text-base font-bold text-zinc-900 dark:text-zinc-100">{renderInline(line.slice(3))}</h2>);
    } else if (line.startsWith('> ')) {
      nodes.push(<blockquote key={`q_${i}`} className="my-2 rounded-lg border border-zinc-200/80 bg-zinc-50 px-3.5 py-2 text-xs italic text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300">{renderInline(line.slice(2))}</blockquote>);
    } else if (/^---+$/.test(line.trim())) {
      nodes.push(<hr key={`hr_${i}`} className="my-3 border-zinc-200 dark:border-white/10" />);
    } else if (line.trim().startsWith('- ')) {
      nodes.push(<li key={`ul_${i}`} className="ml-5 list-disc text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{renderInline(line.trim().slice(2))}</li>);
    } else if (/^\d+\.\s/.test(line.trim())) {
      nodes.push(<li key={`ol_${i}`} className="ml-5 list-decimal text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{renderInline(line.trim().replace(/^\d+\.\s/, ''))}</li>);
    } else if (line.trim() === '') {
      nodes.push(<div key={`sp_${i}`} className="h-2" />);
    } else {
      nodes.push(<p key={`p_${i}`} className="text-sm leading-relaxed text-zinc-700 dark:text-zinc-200">{renderInline(line)}</p>);
    }
    i += 1;
  }
  return <div className="space-y-0.5">{nodes}</div>;
};

export const DigitalNotesCentre: React.FC<DigitalNotesCentreProps> = ({
  subjects,
  chapters,
  notebooks,
  notebookNotes,
}) => {
  const { notify } = useToast();
  const [activeNbId, setActiveNbId] = useState<string>(notebooks[0]?.id ?? 'all');
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [viewFilter, setViewFilter] = useState<'all' | 'pinned' | 'starred' | 'recent'>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [editorMode, setEditorMode] = useState<'split' | 'write' | 'preview'>('split');
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  // New Notebook Modal
  const [nbModalOpen, setNbModalOpen] = useState(false);
  const [nbTitle, setNbTitle] = useState('');
  const [nbDesc, setNbDesc] = useState('');
  const [nbSubject, setNbSubject] = useState('');
  const [nbColor, setNbColor] = useState(NOTEBOOK_COLORS[0]);
  const [nbCategory, setNbCategory] = useState<NotebookCategory>('custom');

  // Editor draft (autosaved with debounce)
  const [draftTitle, setDraftTitle] = useState('');
  const [draftFolder, setDraftFolder] = useState('General');
  const [draftChapterId, setDraftChapterId] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [savedAtLabel, setSavedAtLabel] = useState('');

  const editorRef = useRef<HTMLTextAreaElement>(null);
  const fileImportRef = useRef<HTMLInputElement>(null);
  const imageUploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim().toLowerCase()), 180);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (activeNbId !== 'all' && !notebooks.some((n) => n.id === activeNbId) && notebooks[0]) {
      setActiveNbId(notebooks[0].id);
    }
  }, [notebooks, activeNbId]);

  const activeNote = useMemo(
    () => notebookNotes.find((n) => n.id === activeNoteId) ?? null,
    [notebookNotes, activeNoteId]
  );

  // Hydrate draft when switching notes
  useEffect(() => {
    if (!activeNote) return;
    setDraftTitle(activeNote.title);
    setDraftFolder(activeNote.folderName || 'General');
    setDraftChapterId(activeNote.chapterId ?? '');
    setDraftContent(activeNote.content);
    setDraftTags(activeNote.tags.join(', '));
    setSavedAtLabel(new Date(activeNote.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  }, [activeNote?.id]);

  // Autosave with version snapshot throttling
  useEffect(() => {
    if (!activeNote) return;
    if (
      draftTitle === activeNote.title &&
      draftContent === activeNote.content &&
      draftFolder === activeNote.folderName &&
      draftChapterId === (activeNote.chapterId ?? '') &&
      draftTags === activeNote.tags.join(', ')
    ) {
      return;
    }

    const timer = window.setTimeout(async () => {
      const now = Date.now();
      const shouldSnapshot =
        Math.abs(draftContent.length - activeNote.content.length) >= 40 ||
        (activeNote.versions?.length ?? 0) === 0;
      const nextVersions = shouldSnapshot
        ? [
            { savedAt: activeNote.updatedAt, title: activeNote.title, content: activeNote.content },
            ...(activeNote.versions ?? []),
          ].slice(0, 15)
        : activeNote.versions ?? [];

      await db.notebookNotes.update(activeNote.id, {
        title: draftTitle.trim() || 'Untitled Note',
        folderName: draftFolder.trim() || 'General',
        chapterId: draftChapterId || null,
        content: draftContent,
        tags: draftTags.split(',').map((t) => t.trim()).filter(Boolean),
        versions: nextVersions,
        updatedAt: now,
      });
      await db.notebooks.update(activeNote.notebookId, { updatedAt: now });
      setSavedAtLabel(new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 650);

    return () => window.clearTimeout(timer);
  }, [draftTitle, draftContent, draftFolder, draftChapterId, draftTags, activeNote]);

  const filteredNotes = useMemo(() => {
    return [...notebookNotes]
      .filter((n) => {
        if (activeNbId !== 'all' && n.notebookId !== activeNbId) return false;
        if (viewFilter === 'pinned' && !n.pinned) return false;
        if (viewFilter === 'starred' && !n.starred) return false;
        if (debouncedSearch) {
          const hay = `${n.title} ${n.content} ${n.folderName} ${n.tags.join(' ')}`.toLowerCase();
          if (!hay.includes(debouncedSearch)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (viewFilter === 'recent') return b.updatedAt - a.updatedAt;
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }, [notebookNotes, activeNbId, viewFilter, debouncedSearch]);

  const activeNotebook = useMemo(
    () => notebooks.find((n) => n.id === activeNbId) ?? null,
    [notebooks, activeNbId]
  );

  const handleCreateNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nbTitle.trim()) return;
    const now = Date.now();
    const fresh: NotebookRecord = {
      id: createId('nb'),
      title: nbTitle.trim(),
      description: nbDesc.trim(),
      category: nbCategory,
      subjectId: nbSubject || null,
      color: nbColor,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    await db.notebooks.add(fresh);
    setActiveNbId(fresh.id);
    setNbTitle('');
    setNbDesc('');
    setNbModalOpen(false);
    notify({ title: 'Notebook created', message: fresh.title, tone: 'success' });
  };

  const handleCreateNote = async () => {
    const targetNbId = activeNbId === 'all' ? notebooks[0]?.id : activeNbId;
    if (!targetNbId) return;
    const nb = notebooks.find((n) => n.id === targetNbId);
    const now = Date.now();
    const note: NotebookNoteRecord = {
      id: createId('nnote'),
      notebookId: targetNbId,
      subjectId: nb?.subjectId ?? null,
      chapterId: null,
      folderName: 'General',
      title: 'Untitled Note',
      content: `# New Note\n\nWrite key definitions, ==important board points==, or formulas here.\n`,
      highlights: [],
      tags: [],
      pinned: false,
      starred: false,
      versions: [],
      createdAt: now,
      updatedAt: now,
    };
    await db.notebookNotes.add(note);
    setActiveNoteId(note.id);
  };

  const wrapSelection = (before: string, after = '', placeholder = 'text') => {
    const el = editorRef.current;
    if (!el) return;
    const start = el.selectionStart ?? draftContent.length;
    const end = el.selectionEnd ?? draftContent.length;
    const selected = draftContent.slice(start, end) || placeholder;
    const next = draftContent.slice(0, start) + before + selected + after + draftContent.slice(end);
    setDraftContent(next);
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    }, 0);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const targetNbId = activeNbId === 'all' ? notebooks[0]?.id : activeNbId;
      if (!targetNbId) return;
      const now = Date.now();
      const note: NotebookNoteRecord = {
        id: createId('nnote'),
        notebookId: targetNbId,
        subjectId: activeNotebook?.subjectId ?? null,
        chapterId: null,
        folderName: 'Imported',
        title: file.name.replace(/\.(txt|md|csv)$/i, ''),
        content: text.slice(0, 80000),
        highlights: [],
        tags: ['imported'],
        pinned: false,
        starred: false,
        versions: [],
        createdAt: now,
        updatedAt: now,
      };
      await db.notebookNotes.add(note);
      setActiveNoteId(note.id);
      notify({ title: 'Document imported', message: note.title, tone: 'success' });
    } catch {
      notify({ title: 'Import failed', message: 'Use plain text (.txt, .md, or .csv) files.', tone: 'error' });
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      notify({ title: 'Image too large', message: 'Keep diagrams under 1.5 MB for reliable offline storage.', tone: 'warning' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraftContent((prev) => `${prev}\n\n![${file.name.replace(/\.[^.]+$/, '')}](${reader.result})\n`);
        notify({ title: 'Diagram inserted', message: 'Embedded directly into your note.', tone: 'success', durationMs: 2000 });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="surface-card flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold text-[#8051C9]">Rich Notebook &amp; Revision Workspace</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Digital Notes Centre
          </h1>
          <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
            {notebooks.length} notebooks · {notebookNotes.length} notes · Autosaved with version recovery &amp; printable PDF export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileImportRef}
            type="file"
            accept=".txt,.md,.csv"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileImportRef.current?.click()}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/12 dark:text-zinc-200"
          >
            <FileUp className="h-3.5 w-3.5" strokeWidth={1.8} />
            Import File
          </button>
          <button
            type="button"
            onClick={() => setNbModalOpen(true)}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/12 dark:text-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.85} />
            New Notebook
          </button>
          <button
            type="button"
            onClick={() => void handleCreateNote()}
            className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
          >
            <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.85} />
            New Note
          </button>
        </div>
      </header>

      {/* Main 3-pane Notebook Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Pane 1: Notebooks Sidebar */}
        <aside className="surface-card space-y-2 p-4 lg:col-span-3">
          <button
            type="button"
            onClick={() => setActiveNbId('all')}
            className={`btn-press flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold ${
              activeNbId === 'all' ? 'accent-soft-bg accent-text' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.05]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.8} />
              All Notebooks
            </span>
            <span className="font-mono tabular-nums">{notebookNotes.length}</span>
          </button>

          <div className="space-y-1 pt-1">
            {notebooks.map((nb) => {
              const count = notebookNotes.filter((n) => n.notebookId === nb.id).length;
              const active = activeNbId === nb.id;
              return (
                <button
                  key={nb.id}
                  type="button"
                  onClick={() => setActiveNbId(nb.id)}
                  className={`btn-press flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs ${
                    active ? 'bg-zinc-100 font-semibold text-zinc-900 dark:bg-white/[0.09] dark:text-zinc-50' : 'text-zinc-600 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: nb.color }} />
                    <span className="truncate">{nb.title}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Pane 2: Note List + Filters */}
        <section className="surface-card flex flex-col gap-3 p-4 lg:col-span-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" strokeWidth={1.8} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes..."
              className="input-control w-full py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {(['all', 'pinned', 'starred', 'recent'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setViewFilter(f)}
                className={`btn-press rounded-lg px-2 py-1 text-[11px] font-semibold capitalize ${
                  viewFilter === f ? 'accent-bg text-white' : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.05] dark:text-zinc-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="max-h-[540px] space-y-2 overflow-y-auto pr-0.5">
            {filteredNotes.length === 0 ? (
              <div className="surface-subtle py-10 text-center text-xs text-zinc-500">
                No notes here yet. Click <strong>New Note</strong> to start writing.
              </div>
            ) : (
              filteredNotes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setActiveNoteId(n.id)}
                  className={`btn-press w-full rounded-xl border p-3 text-left transition-colors ${
                    activeNoteId === n.id
                      ? 'border-[#315EEA]/50 bg-[#315EEA]/[0.08]'
                      : 'border-zinc-200/70 bg-white/60 hover:bg-white dark:border-white/[0.07] dark:bg-white/[0.02]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate font-display text-xs font-bold text-zinc-900 dark:text-zinc-50">
                      {n.title}
                    </p>
                    <div className="flex items-center gap-1 shrink-0">
                      {n.pinned && <Pin className="h-3 w-3 text-[#315EEA]" strokeWidth={2} />}
                      {n.starred && <Star className="h-3 w-3 text-[#D97716]" fill="currentColor" />}
                    </div>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {n.content.replace(/[#*_`=]/g, '').slice(0, 90) || 'Empty note'}
                  </p>
                  <p className="mt-1.5 text-[10px] text-zinc-400 tabular-nums">
                    {n.folderName} · {formatDateLabel(new Date(n.updatedAt).toISOString().slice(0, 10))}
                  </p>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Pane 3: Rich Editor & Live Preview */}
        <section className="surface-card flex flex-col gap-3 p-5 lg:col-span-6">
          {!activeNote ? (
            <div className="flex flex-1 flex-col items-center justify-center py-20 text-center">
              <FileText className="mb-3 h-8 w-8 text-zinc-400" strokeWidth={1.5} />
              <p className="font-display text-sm font-bold text-zinc-800 dark:text-zinc-100">
                Select or create a note
              </p>
              <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
                Supports rich formatting, tables, math blocks, highlighted points, embedded diagrams, version recovery, and printable PDF export.
              </p>
            </div>
          ) : (
            <>
              {/* Title + Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent font-display text-lg font-bold text-zinc-900 focus:outline-none dark:text-zinc-50"
                  placeholder="Note Title"
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void db.notebookNotes.update(activeNote.id, { pinned: !activeNote.pinned })}
                    className={`rounded-lg p-1.5 ${activeNote.pinned ? 'text-[#315EEA]' : 'text-zinc-400 hover:text-zinc-700'}`}
                    title="Pin note"
                  >
                    <Pin className="h-4 w-4" strokeWidth={1.85} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void db.notebookNotes.update(activeNote.id, { starred: !activeNote.starred })}
                    className={`rounded-lg p-1.5 ${activeNote.starred ? 'text-[#D97716]' : 'text-zinc-400 hover:text-zinc-700'}`}
                    title="Favourite note"
                  >
                    <Star className="h-4 w-4" fill={activeNote.starred ? 'currentColor' : 'none'} strokeWidth={1.85} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setVersionsOpen(true)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                    title="Version history"
                  >
                    <History className="h-4 w-4" strokeWidth={1.85} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintPreviewOpen(true)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                    title="Export PDF / Print"
                  >
                    <Printer className="h-4 w-4" strokeWidth={1.85} />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await db.notebookNotes.delete(activeNote.id);
                      setActiveNoteId(null);
                      notify({ title: 'Note deleted', message: activeNote.title, tone: 'info' });
                    }}
                    className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                    title="Delete note"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.85} />
                  </button>
                </div>
              </div>

              {/* Meta line */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="text"
                  value={draftFolder}
                  onChange={(e) => setDraftFolder(e.target.value)}
                  placeholder="Folder"
                  className="input-control w-28 px-2.5 py-1 text-[11px]"
                />
                <select
                  value={draftChapterId}
                  onChange={(e) => setDraftChapterId(e.target.value)}
                  className="input-control max-w-[190px] px-2 py-1 text-[11px]"
                >
                  <option value="">Link chapter (optional)</option>
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={draftTags}
                  onChange={(e) => setDraftTags(e.target.value)}
                  placeholder="Tags..."
                  className="input-control min-w-[110px] flex-1 px-2.5 py-1 text-[11px]"
                />
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400 tabular-nums">
                  <Clock className="h-3 w-3" />
                  Saved {savedAtLabel}
                </span>
              </div>

              {/* Formatting Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/90 p-1.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
                <div className="flex flex-wrap items-center gap-0.5">
                  <input ref={imageUploadRef} type="file" accept="image/*" onChange={handleUploadImage} className="hidden" />
                  {[
                    [Bold, 'Bold', () => wrapSelection('**', '**', 'bold')],
                    [Italic, 'Italic', () => wrapSelection('*', '*', 'italic')],
                    [Underline, 'Underline', () => wrapSelection('__', '__', 'underlined')],
                    [Highlighter, 'Highlight Important Point', () => wrapSelection('==', '==', 'important')],
                    [Heading1, 'Heading 1', () => wrapSelection('\n# ', '', 'Heading')],
                    [Heading2, 'Heading 2', () => wrapSelection('\n## ', '', 'Subheading')],
                    [List, 'Bullet List', () => wrapSelection('\n- ', '', 'point')],
                    [ListOrdered, 'Numbered List', () => wrapSelection('\n1. ', '', 'step')],
                    [Quote, 'Callout Quote', () => wrapSelection('\n> ', '', 'key rule')],
                    [Sigma, 'Math Equation Block', () => wrapSelection('\n```formula\n', '\n```\n', 'a² + b² = c²')],
                    [Table2, 'Insert Table', () => wrapSelection('\n| Term | Definition |\n| --- | --- |\n| ', ' | Description |\n', 'Concept')],
                    [Minus, 'Divider', () => wrapSelection('\n---\n', '', '')],
                    [ImagePlus, 'Insert Diagram / Image', () => imageUploadRef.current?.click()],
                  ].map(([Icon, title, fn], idx) => {
                    const Ico = Icon as React.ComponentType<{ className?: string; strokeWidth?: number }>;
                    return (
                      <button
                        key={idx}
                        type="button"
                        title={String(title)}
                        onClick={fn as () => void}
                        className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/[0.09]"
                      >
                        <Ico className="h-3.5 w-3.5" strokeWidth={1.85} />
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-0.5 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-white/[0.06]">
                  {(
                    [
                      ['write', PenLine, 'Write'],
                      ['split', Columns2, 'Split'],
                      ['preview', Eye, 'Preview'],
                    ] as const
                  ).map(([m, Ico, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      title={lbl}
                      onClick={() => setEditorMode(m)}
                      className={`rounded-md p-1 ${editorMode === m ? 'bg-white text-zinc-900 shadow-xs dark:bg-[#131722] dark:text-zinc-50' : 'text-zinc-500'}`}
                    >
                      <Ico className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  ))}
                </div>
              </div>

              {/* Editor + Live Preview */}
              <div className={`grid flex-1 gap-3 ${editorMode === 'split' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
                {editorMode !== 'preview' && (
                  <textarea
                    ref={editorRef}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    placeholder="Start typing your revision notes, formulas, or PYQ solutions..."
                    className="input-control min-h-[380px] w-full resize-none px-4 py-3 font-mono text-xs leading-relaxed"
                  />
                )}
                {editorMode !== 'write' && (
                  <div className="surface-subtle min-h-[380px] max-h-[500px] overflow-y-auto px-4 py-3">
                    <SafeNotePreview content={draftContent} />
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* New Notebook Modal */}
      {nbModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setNbModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form onSubmit={handleCreateNotebook} onClick={(e) => e.stopPropagation()} className="modal-enter surface-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">Create Notebook</h2>
              <button type="button" onClick={() => setNbModalOpen(false)} className="text-zinc-400"><X className="h-4 w-4" /></button>
            </div>
            <input required value={nbTitle} onChange={(e) => setNbTitle(e.target.value)} placeholder="Notebook name" className="input-control w-full px-3 py-2 text-sm" />
            <input value={nbDesc} onChange={(e) => setNbDesc(e.target.value)} placeholder="Short description (optional)" className="input-control w-full px-3 py-2 text-xs" />
            <div className="grid grid-cols-2 gap-2.5">
              <select value={nbSubject} onChange={(e) => setNbSubject(e.target.value)} className="input-control px-3 py-2 text-xs">
                <option value="">All / General</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.shortName}</option>
                ))}
              </select>
              <select value={nbCategory} onChange={(e) => setNbCategory(e.target.value as NotebookCategory)} className="input-control px-3 py-2 text-xs">
                <option value="custom">Custom</option>
                <option value="formula_book">Formula Book</option>
                <option value="revision_notes">Revision Notes</option>
                <option value="important_dates">Important Dates</option>
                <option value="literature">Literature</option>
                <option value="grammar">Grammar</option>
                <option value="pyq_solutions">PYQ Solutions</option>
                <option value="mistake_notebook">Mistake Notebook</option>
              </select>
            </div>
            <div className="flex gap-2">
              {NOTEBOOK_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNbColor(c)}
                  className={`h-7 w-7 rounded-full ${nbColor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNbModalOpen(false)} className="rounded-xl border border-zinc-200 px-4 py-2 text-xs dark:border-white/10">Cancel</button>
              <button type="submit" className="accent-bg rounded-xl px-4 py-2 text-xs font-semibold text-white">Create</button>
            </div>
          </form>
        </div>
      )}

      {/* Version Recovery Modal */}
      {versionsOpen && activeNote && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setVersionsOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div onClick={(e) => e.stopPropagation()} className="modal-enter surface-card max-h-[80vh] w-full max-w-lg space-y-3 overflow-y-auto p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">Version History</h3>
              <button type="button" onClick={() => setVersionsOpen(false)} className="text-zinc-400"><X className="h-4 w-4" /></button>
            </div>
            {(activeNote.versions ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">Previous snapshots appear automatically as you edit.</p>
            ) : (
              activeNote.versions.map((v, idx) => (
                <div key={idx} className="surface-subtle space-y-2 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{new Date(v.savedAt).toLocaleString()}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftTitle(v.title);
                        setDraftContent(v.content);
                        setVersionsOpen(false);
                        notify({ title: 'Version restored', message: 'Autosaved to current note.', tone: 'success' });
                      }}
                      className="accent-text font-semibold hover:underline"
                    >
                      Restore
                    </button>
                  </div>
                  <p className="line-clamp-3 text-[11px] text-zinc-500">{v.content}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Printable PDF Export Modal (safe inside sandboxed iframes — no window.open) */}
      {printPreviewOpen && activeNote && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPrintPreviewOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div onClick={(e) => e.stopPropagation()} className="modal-enter max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-8 text-zinc-900 shadow-2xl">
            <div className="mb-6 flex items-center justify-between border-b border-zinc-200 pb-4 print:hidden">
              <span className="text-xs font-semibold text-zinc-600">Print / Save as PDF Preview</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#315EEA] px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                </button>
                <button type="button" onClick={() => setPrintPreviewOpen(false)} className="rounded-lg border px-3 py-1.5 text-xs">
                  Close
                </button>
              </div>
            </div>
            <h1 className="font-display text-2xl font-bold">{draftTitle}</h1>
            <p className="mt-1 text-xs text-zinc-500">
              {activeNotebook?.title ?? 'Digital Notes'} · {draftFolder} · Saved {savedAtLabel}
            </p>
            <div className="mt-5">
              <SafeNotePreview content={draftContent} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
