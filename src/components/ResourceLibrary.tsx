import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  File,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderOpen,
  Globe,
  HardDrive,
  Hash,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db, deleteResourceWithFile } from '../db/database';
import { createId, formatDateLabel, getLocalDateKey } from '../lib/dateUtils';
import { getSubjectColor, hexToRgba, SubjectIconTile } from '../lib/subjectTheme';
import type { Chapter, ResourceItem, ResourceType, Subject } from '../types/study';

interface ResourceLibraryProps {
  subjects: Subject[];
  chapters: Chapter[];
  resources: ResourceItem[];
}

const RESOURCE_TYPES: Array<{
  id: ResourceType;
  label: string;
  color: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'pdf', label: 'PDF Resource', color: '#DC2626', icon: FileText },
  { id: 'doc', label: 'Document', color: '#315EEA', icon: File },
  { id: 'book', label: 'Book / NCERT', color: '#159653', icon: BookOpen },
  { id: 'image', label: 'Image / Diagram', color: '#8051C9', icon: ImageIcon },
  { id: 'sheet', label: 'Practice Sheet', color: '#D97716', icon: FileSpreadsheet },
  { id: 'video', label: 'Video Lecture', color: '#C13D7C', icon: Video },
  { id: 'link', label: 'External Link', color: '#078C99', icon: Globe },
];

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function detectTypeFromFile(file: File): ResourceType {
  const mime = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/.test(name)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov)$/.test(name)) return 'video';
  if (/\.(csv|xlsx?|ods)$/.test(name)) return 'sheet';
  return 'doc';
}

export const ResourceLibrary: React.FC<ResourceLibraryProps> = ({
  subjects,
  chapters,
  resources,
}) => {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Navigation & Filters
  const [scope, setScope] = useState<'all' | 'starred' | 'recent' | 'completed'>('all');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [selectedChapter, setSelectedChapter] = useState('all');
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [filterType, setFilterType] = useState<'all' | ResourceType>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [dragActive, setDragActive] = useState(false);

  // Storage quota info (real browser API if available)
  const [storageEstimate, setStorageEstimate] = useState<{ usage?: number; quota?: number } | null>(null);

  // Modal Add/Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState(() => subjects[0]?.id ?? '');
  const [chapterId, setChapterId] = useState('');
  const [type, setType] = useState<ResourceType>('link');
  const [category, setCategory] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [urlOrRef, setUrlOrRef] = useState('');
  const [notes, setNotes] = useState('');
  const [pendingUploadFile, setPendingUploadFile] = useState<File | null>(null);

  // Preview Modal
  const [previewResource, setPreviewResource] = useState<ResourceItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTextContent, setPreviewTextContent] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => setStorageEstimate({ usage: est.usage, quota: est.quota }))
        .catch(() => setStorageEstimate(null));
    }
  }, [resources.length]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const formChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === (subjectId || subjects[0]?.id))
        .sort((a, b) => a.order - b.order),
    [chapters, subjectId, subjects]
  );

  const allTags = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of resources) {
      for (const t of r.tags ?? []) {
        const clean = t.trim();
        if (clean) map.set(clean, (map.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [resources]);

  const stats = useMemo(() => {
    const storedFiles = resources.filter((r) => Boolean(r.fileId));
    const totalStoredBytes = storedFiles.reduce((acc, r) => acc + (r.fileSizeBytes ?? 0), 0);
    return {
      total: resources.length,
      storedCount: storedFiles.length,
      totalStoredBytes,
      starred: resources.filter((r) => r.starred).length,
      completed: resources.filter((r) => r.completed).length,
    };
  }, [resources]);

  const recentlyOpened = useMemo(
    () =>
      resources
        .filter((r) => Boolean(r.lastOpenedAt))
        .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
        .slice(0, 4),
    [resources]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...resources].filter((r) => {
      if (scope === 'starred' && !r.starred) return false;
      if (scope === 'completed' && !r.completed) return false;
      if (scope === 'recent' && !r.lastOpenedAt) return false;
      if (selectedSubject !== 'all' && r.subjectId !== selectedSubject) return false;
      if (selectedChapter !== 'all' && r.chapterId !== selectedChapter) return false;
      if (filterType !== 'all' && r.type !== filterType) return false;
      if (tagFilter && !(r.tags ?? []).includes(tagFilter)) return false;
      if (q) {
        const hay = `${r.title} ${r.notes} ${r.category ?? ''} ${r.fileName ?? ''} ${r.urlOrRef} ${(r.tags ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (scope === 'recent') {
      return list.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    }
    return list.sort(
      (a, b) =>
        Number(Boolean(b.starred)) - Number(Boolean(a.starred)) ||
        Number(a.completed) - Number(b.completed) ||
        b.createdAt - a.createdAt
    );
  }, [resources, scope, selectedSubject, selectedChapter, filterType, tagFilter, search]);

  const parseTags = (raw: string) =>
    Array.from(
      new Set(
        raw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setSubjectId(selectedSubject !== 'all' ? selectedSubject : subjects[0]?.id ?? '');
    setChapterId(selectedChapter !== 'all' ? selectedChapter : '');
    setType('link');
    setCategory('');
    setTagsRaw('');
    setUrlOrRef('');
    setNotes('');
    setPendingUploadFile(null);
  };

  const openCreateModal = (initialType: ResourceType = 'link') => {
    resetForm();
    setType(initialType);
    setModalOpen(true);
  };

  const openEditModal = (res: ResourceItem) => {
    setEditingId(res.id);
    setTitle(res.title);
    setSubjectId(res.subjectId || subjects[0]?.id || '');
    setChapterId(res.chapterId ?? '');
    setType(res.type);
    setCategory(res.category ?? '');
    setTagsRaw((res.tags ?? []).join(', '));
    setUrlOrRef(res.urlOrRef);
    setNotes(res.notes);
    setPendingUploadFile(null);
    setModalOpen(true);
  };

  const saveUploadedFilesDirectly = async (files: FileList | File[]) => {
    const targetSubject = selectedSubject !== 'all' ? selectedSubject : subjects[0]?.id || '';
    const targetChapter = selectedChapter !== 'all' ? selectedChapter : null;
    let added = 0;

    for (const file of Array.from(files)) {
      if (file.size > 40 * 1024 * 1024) {
        notify({
          title: 'File too large',
          message: `${file.name} exceeds 40 MB browser limit.`,
          tone: 'warning',
        });
        continue;
      }
      const resId = createId('res');
      const fileId = createId('file');
      const detectedType = detectTypeFromFile(file);
      const now = Date.now();
      const cleanTitle = file.name.replace(/\.[^.]+$/, '') || file.name;

      await db.transaction('rw', [db.resources, db.resourceFiles], async () => {
        await db.resourceFiles.put({
          id: fileId,
          resourceId: resId,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          blob: file,
          createdAt: now,
        });
        await db.resources.add({
          id: resId,
          title: cleanTitle,
          subjectId: targetSubject,
          chapterId: targetChapter,
          type: detectedType,
          category: 'Uploaded File',
          tags: [],
          urlOrRef: file.name,
          notes: '',
          completed: false,
          starred: false,
          fileId,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSizeBytes: file.size,
          lastOpenedAt: null,
          openCount: 0,
          createdAt: now,
          updatedAt: now,
        });
      });
      added += 1;
    }

    if (added > 0) {
      notify({
        title: added === 1 ? 'File uploaded to library' : `${added} files uploaded`,
        tone: 'success',
      });
    }
  };

  const handleSaveResource = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim() || pendingUploadFile?.name.replace(/\.[^.]+$/, '') || '';
    if (!cleanTitle) return;

    const now = Date.now();
    const tags = parseTags(tagsRaw);

    try {
      if (editingId) {
        const existing = resources.find((r) => r.id === editingId);
        let filePatch: Partial<ResourceItem> = {};
        if (pendingUploadFile) {
          const newFileId = createId('file');
          await db.transaction('rw', [db.resources, db.resourceFiles], async () => {
            if (existing?.fileId) {
              await db.resourceFiles.delete(existing.fileId);
            }
            await db.resourceFiles.put({
              id: newFileId,
              resourceId: editingId,
              fileName: pendingUploadFile.name,
              mimeType: pendingUploadFile.type || 'application/octet-stream',
              sizeBytes: pendingUploadFile.size,
              blob: pendingUploadFile,
              createdAt: now,
            });
          });
          filePatch = {
            fileId: newFileId,
            fileName: pendingUploadFile.name,
            mimeType: pendingUploadFile.type || 'application/octet-stream',
            fileSizeBytes: pendingUploadFile.size,
            urlOrRef: urlOrRef.trim() || pendingUploadFile.name,
          };
        }

        await db.resources.update(editingId, {
          title: cleanTitle,
          subjectId: subjectId || subjects[0]?.id || '',
          chapterId: chapterId || null,
          type,
          category: category.trim() || undefined,
          tags,
          urlOrRef: urlOrRef.trim(),
          notes: notes.trim(),
          updatedAt: now,
          ...filePatch,
        });
        notify({ title: 'Resource updated', message: cleanTitle, tone: 'success' });
      } else {
        const resId = createId('res');
        let fileId: string | null = null;
        if (pendingUploadFile) {
          fileId = createId('file');
          await db.resourceFiles.put({
            id: fileId,
            resourceId: resId,
            fileName: pendingUploadFile.name,
            mimeType: pendingUploadFile.type || 'application/octet-stream',
            sizeBytes: pendingUploadFile.size,
            blob: pendingUploadFile,
            createdAt: now,
          });
        }

        await db.resources.add({
          id: resId,
          title: cleanTitle,
          subjectId: subjectId || subjects[0]?.id || '',
          chapterId: chapterId || null,
          type,
          category: category.trim() || undefined,
          tags,
          urlOrRef: urlOrRef.trim() || pendingUploadFile?.name || '',
          notes: notes.trim(),
          completed: false,
          starred: false,
          fileId,
          fileName: pendingUploadFile?.name,
          mimeType: pendingUploadFile?.type || undefined,
          fileSizeBytes: pendingUploadFile?.size,
          lastOpenedAt: null,
          openCount: 0,
          createdAt: now,
          updatedAt: now,
        });
        notify({ title: 'Resource saved', message: cleanTitle, tone: 'success' });
      }
      setModalOpen(false);
      resetForm();
    } catch {
      notify({
        title: 'Save failed',
        message: 'Could not save resource locally.',
        tone: 'error',
      });
    }
  };

  const recordOpen = async (res: ResourceItem) => {
    await db.resources.update(res.id, {
      lastOpenedAt: Date.now(),
      openCount: (res.openCount ?? 0) + 1,
    });
  };

  const handleOpenPreview = async (res: ResourceItem) => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setPreviewTextContent(null);
    setPreviewResource(res);
    setPreviewLoading(true);
    await recordOpen(res);

    try {
      if (res.fileId) {
        const stored = await db.resourceFiles.get(res.fileId);
        if (stored?.blob) {
          const mime = (stored.mimeType || res.mimeType || '').toLowerCase();
          const name = (stored.fileName || res.fileName || '').toLowerCase();
          const isText =
            mime.startsWith('text/') ||
            mime === 'application/json' ||
            /\.(txt|md|csv|json|py|js|ts|html)$/.test(name);
          if (isText && stored.sizeBytes <= 2 * 1024 * 1024) {
            const text = await stored.blob.text();
            setPreviewTextContent(text);
          } else {
            const url = URL.createObjectURL(stored.blob);
            setPreviewUrl(url);
          }
        }
      }
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setPreviewTextContent(null);
    setPreviewResource(null);
  };

  const handleDownloadFile = async (res: ResourceItem) => {
    if (!res.fileId) return;
    const stored = await db.resourceFiles.get(res.fileId);
    if (!stored?.blob) {
      notify({
        title: 'File not found',
        message: 'Stored binary data for this file is unavailable.',
        tone: 'error',
      });
      return;
    }
    await recordOpen(res);
    const url = URL.createObjectURL(stored.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = stored.fileName || res.fileName || `${res.title}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDeleteResource = async (res: ResourceItem) => {
    await deleteResourceWithFile(res.id);
    setConfirmDeleteId(null);
    if (previewResource?.id === res.id) closePreview();
    notify({ title: 'Resource removed', message: res.title, tone: 'info' });
  };

  const clearFilters = () => {
    setScope('all');
    setSelectedSubject('all');
    setSelectedChapter('all');
    setFilterType('all');
    setTagFilter(null);
    setSearch('');
  };

  const hasActiveFilters =
    scope !== 'all' ||
    selectedSubject !== 'all' ||
    selectedChapter !== 'all' ||
    filterType !== 'all' ||
    tagFilter !== null ||
    search.trim().length > 0;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="surface-card overflow-hidden">
        <div
          className="h-1 w-full"
          style={{
            background: 'linear-gradient(90deg, #159653 0%, #078C99 50%, #315EEA 100%)',
          }}
        />
        <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: 'rgba(21, 150, 83, 0.12)',
                borderColor: 'rgba(21, 150, 83, 0.28)',
                color: '#159653',
              }}
            >
              <FolderOpen className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
                Resource Library
              </h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                Organize PDFs, NCERT books, diagrams, documents, and external study links by subject &amp; chapter with offline previews.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.gif,.svg"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void saveUploadedFilesDirectly(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-[#159653]/40 bg-[#159653]/12 px-3.5 py-2 text-xs font-semibold text-[#159653] hover:bg-[#159653]/20 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
              Upload File
            </button>
            <button
              type="button"
              onClick={() => openCreateModal('link')}
              className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Add Resource
            </button>
          </div>
        </div>

        {/* Summary & Real Storage Stats */}
        <div className="grid grid-cols-2 divide-y divide-zinc-200/60 border-t border-zinc-200/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-white/[0.06] dark:border-white/[0.07]">
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Total Resources</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-zinc-900 tabular-nums dark:text-zinc-50">
              {stats.total}
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Uploaded Offline Files</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-[#315EEA] tabular-nums">
              {stats.storedCount}
              <span className="ml-1.5 text-xs font-normal text-zinc-400">
                ({formatBytes(stats.totalStoredBytes)})
              </span>
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Completed / Favourites</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-[#159653] tabular-nums">
              {stats.completed}
              <span className="ml-1.5 text-xs font-normal text-amber-500">
                · {stats.starred} ★
              </span>
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <HardDrive className="h-3 w-3" strokeWidth={1.75} />
              Browser Storage
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold text-zinc-800 tabular-nums dark:text-zinc-200">
              {storageEstimate?.usage !== undefined
                ? `${formatBytes(storageEstimate.usage)}${
                    storageEstimate.quota ? ` / ${formatBytes(storageEstimate.quota)}` : ''
                  }`
                : formatBytes(stats.totalStoredBytes)}
            </p>
          </div>
        </div>
      </section>

      {/* Recently Opened Strip */}
      {recentlyOpened.length > 0 && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {recentlyOpened.map((res) => {
            const subj = subjects.find((s) => s.id === res.subjectId);
            const tMeta = RESOURCE_TYPES.find((t) => t.id === res.type) ?? RESOURCE_TYPES[0];
            const TIcon = tMeta.icon;
            return (
              <button
                key={res.id}
                type="button"
                onClick={() => void handleOpenPreview(res)}
                className="surface-card card-interactive flex items-center gap-3 p-3.5 text-left"
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: hexToRgba(tMeta.color, 0.14),
                    color: tMeta.color,
                  }}
                >
                  <TIcon className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    {res.title}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {subj?.shortName ?? 'Subject'} · Opened{' '}
                    {res.lastOpenedAt ? formatDateLabel(getLocalDateKey(res.lastOpenedAt)) : 'recently'}
                  </p>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Main Split Layout: Subject/Chapter Folders + Resources Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Folder Tree */}
        <aside className="surface-card space-y-3 p-4 lg:col-span-4 xl:col-span-3">
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['all', 'All Files'],
                ['starred', 'Favourites'],
                ['recent', 'Recent'],
                ['completed', 'Completed'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setScope(k)}
                className={`btn-press rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                  scope === k
                    ? 'accent-bg text-white'
                    : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-300'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="space-y-0.5 border-t border-zinc-200/60 pt-3 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setSelectedSubject('all');
                setSelectedChapter('all');
              }}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold ${
                selectedSubject === 'all'
                  ? 'accent-soft-bg accent-text'
                  : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.05]'
              }`}
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                All Subject Folders
              </span>
              <span className="font-mono text-[11px] tabular-nums">{resources.length}</span>
            </button>

            {subjects.map((subj) => {
              const color = getSubjectColor(subj);
              const subjRes = resources.filter((r) => r.subjectId === subj.id);
              const subjChapters = chapters
                .filter((c) => c.subjectId === subj.id)
                .sort((a, b) => a.order - b.order);
              const isSelected = selectedSubject === subj.id;
              const isExpanded = Boolean(expandedSubjects[subj.id] || isSelected);

              return (
                <div key={subj.id}>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSubject(subj.id);
                        setSelectedChapter('all');
                        setExpandedSubjects((p) => ({ ...p, [subj.id]: true }));
                      }}
                      className={`flex min-w-0 flex-1 items-center justify-between rounded-xl px-2.5 py-2 text-xs ${
                        isSelected && selectedChapter === 'all'
                          ? 'font-semibold text-zinc-900 dark:text-white'
                          : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.04]'
                      }`}
                      style={
                        isSelected && selectedChapter === 'all'
                          ? { backgroundColor: hexToRgba(color, 0.14) }
                          : undefined
                      }
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate">{subj.shortName}</span>
                      </span>
                      <span className="ml-2 font-mono text-[11px] tabular-nums opacity-75">
                        {subjRes.length}
                      </span>
                    </button>
                    {subjChapters.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSubjects((p) => ({ ...p, [subj.id]: !isExpanded }))
                        }
                        className="rounded p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                        aria-label={`Toggle ${subj.shortName} chapters`}
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  {isExpanded && subjChapters.length > 0 && (
                    <div className="ml-3 space-y-0.5 border-l border-zinc-200/70 pl-2.5 dark:border-white/[0.08]">
                      {subjChapters.map((ch) => {
                        const cnt = subjRes.filter((r) => r.chapterId === ch.id).length;
                        const activeCh = isSelected && selectedChapter === ch.id;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => {
                              setSelectedSubject(subj.id);
                              setSelectedChapter(ch.id);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] ${
                              activeCh
                                ? 'accent-soft-bg accent-text font-semibold'
                                : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.04]'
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

          {allTags.length > 0 && (
            <div className="border-t border-zinc-200/60 pt-3 dark:border-white/[0.06]">
              <p className="mb-2 flex items-center gap-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                <Hash className="h-3 w-3" strokeWidth={1.75} />
                Tags
              </p>
              <div className="flex flex-wrap gap-1.5">
                {allTags.map(([tag, cnt]) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTagFilter((p) => (p === tag ? null : tag))}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                      tagFilter === tag
                        ? 'accent-bg text-white'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-400'
                    }`}
                  >
                    #{tag} ({cnt})
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Right Library Workspace */}
        <div className="space-y-4 lg:col-span-8 xl:col-span-9">
          {/* Drag-and-Drop File Upload Zone + Search Bar */}
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.length) {
                void saveUploadedFilesDirectly(e.dataTransfer.files);
              }
            }}
            className={`surface-card space-y-3 p-4 transition-colors ${
              dragActive ? 'accent-border ring-2 ring-[var(--accent)]' : ''
            }`}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search PDFs, documents, links, tags, or notes..."
                  className="input-control w-full py-1.5 pl-8 pr-3 text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <Filter className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value as 'all' | ResourceType)}
                  className="input-control px-3 py-1.5 text-xs"
                >
                  <option value="all">All Types</option>
                  {RESOURCE_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="btn-press inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  Reset
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-zinc-300/80 px-3.5 py-2 text-[11px] text-zinc-500 dark:border-white/15 dark:text-zinc-400">
              <span>
                Drop PDFs, images, or study documents anywhere here to save them offline in your library.
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="accent-text font-semibold hover:underline"
              >
                Browse files
              </button>
            </div>
          </section>

          {/* Resource Cards */}
          {filtered.length === 0 ? (
            <section className="surface-card flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-zinc-200/80 bg-zinc-100/80 text-zinc-400 dark:border-white/10 dark:bg-white/[0.04]">
                <FolderOpen className="h-6 w-6" strokeWidth={1.75} />
              </div>
              <h3 className="mt-4 font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                {resources.length === 0
                  ? 'Your Study Resource Library is Empty'
                  : 'No resources match this selection'}
              </h3>
              <p className="mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
                {resources.length === 0
                  ? 'Upload PDFs, reference diagrams, and documents for offline preview, or bookmark NCERT & video links.'
                  : 'Try switching folders or clearing active search filters.'}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200"
                >
                  Upload File
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('link')}
                  className="btn-press accent-bg rounded-xl px-4 py-2 text-xs font-semibold text-white"
                >
                  Add Link / Reference
                </button>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filtered.map((res) => {
                const subj = subjects.find((s) => s.id === res.subjectId);
                const ch = res.chapterId ? chapters.find((c) => c.id === res.chapterId) : null;
                const subjColor = getSubjectColor(subj, res.subjectId);
                const tMeta = RESOURCE_TYPES.find((t) => t.id === res.type) ?? RESOURCE_TYPES[0];
                const TIcon = tMeta.icon;
                const isLink = isSafeHttpUrl(res.urlOrRef);

                return (
                  <article key={res.id} className="surface-card flex flex-col justify-between p-5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                            style={{
                              backgroundColor: hexToRgba(tMeta.color, 0.13),
                              borderColor: hexToRgba(tMeta.color, 0.28),
                              color: tMeta.color,
                            }}
                          >
                            <TIcon className="h-5 w-5" strokeWidth={1.75} />
                          </span>
                          <div className="min-w-0">
                            <h3
                              className={`truncate font-display text-sm font-bold ${
                                res.completed
                                  ? 'line-through text-zinc-400'
                                  : 'text-zinc-900 dark:text-zinc-50'
                              }`}
                              title={res.title}
                            >
                              {res.title}
                            </h3>
                            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span className="font-semibold" style={{ color: subjColor }}>
                                {subj?.shortName ?? 'Subject'}
                              </span>
                              {ch ? ` · ${ch.name}` : ''} · {tMeta.label}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void db.resources.update(res.id, { starred: !res.starred })
                            }
                            className={`btn-press rounded-lg p-1.5 ${
                              res.starred
                                ? 'text-amber-400'
                                : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                            }`}
                            aria-label="Favourite resource"
                          >
                            <Star
                              className="h-4 w-4"
                              strokeWidth={1.75}
                              fill={res.starred ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void db.resources.update(res.id, { completed: !res.completed })
                            }
                            className={`btn-press flex h-6 w-6 items-center justify-center rounded-lg border ${
                              res.completed
                                ? 'border-transparent bg-[#159653] text-white'
                                : 'border-zinc-300 text-zinc-400 hover:border-zinc-400 dark:border-white/20'
                            }`}
                            aria-label={res.completed ? 'Mark incomplete' : 'Mark complete'}
                            title={res.completed ? 'Completed' : 'Mark as completed'}
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </div>
                      </div>

                      {res.notes && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                          {res.notes}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {res.fileSizeBytes && (
                          <span className="font-mono tabular-nums">
                            {formatBytes(res.fileSizeBytes)}
                          </span>
                        )}
                        {res.category && (
                          <>
                            {res.fileSizeBytes && <span aria-hidden="true">·</span>}
                            <span>{res.category}</span>
                          </>
                        )}
                        {(res.tags ?? []).map((tag) => (
                          <span key={tag} className="text-zinc-400">
                            #{tag}
                          </span>
                        ))}
                        {res.lastOpenedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3 w-3" strokeWidth={1.75} />
                              Opened {formatDateLabel(getLocalDateKey(res.lastOpenedAt))}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Card Actions */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/60 pt-3 dark:border-white/[0.06]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {res.fileId && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleOpenPreview(res)}
                              className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                            >
                              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadFile(res)}
                              className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                            >
                              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                              Download
                            </button>
                          </>
                        )}

                        {isLink && (
                          <a
                            href={res.urlOrRef}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void recordOpen(res)}
                            className="btn-press accent-text inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-semibold dark:border-white/10"
                          >
                            Open Link
                            <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                          </a>
                        )}

                        {!res.fileId && !isLink && res.urlOrRef && (
                          <span className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            Ref: {res.urlOrRef}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(res)}
                          className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                          aria-label={`Edit ${res.title}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        {confirmDeleteId === res.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteResource(res)}
                              className="btn-press rounded-lg bg-red-600 px-2 py-1 text-xs font-semibold text-white"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 text-xs text-zinc-500"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(res.id)}
                            className="btn-press rounded-lg p-1.5 text-zinc-400 hover:text-red-500"
                            aria-label={`Delete ${res.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Resource Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit resource' : 'Add resource'}
        >
          <form
            onSubmit={handleSaveResource}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card max-h-[90vh] w-full max-w-xl overflow-y-auto p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                {editingId ? 'Edit Study Resource' : 'Add Study Resource'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.08]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Resource Title *
                </label>
                <input
                  autoFocus
                  type="text"
                  required={!pendingUploadFile}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. NCERT Exemplar — Electricity Chapter 12"
                  className="input-control mt-1 w-full px-3.5 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Subject</label>
                  <select
                    value={subjectId}
                    onChange={(e) => {
                      setSubjectId(e.target.value);
                      setChapterId('');
                    }}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shortName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Chapter</label>
                  <select
                    value={chapterId}
                    onChange={(e) => setChapterId(e.target.value)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="">Any chapter</option>
                    {formChapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Type</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as ResourceType)}
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  >
                    {RESOURCE_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="e.g. Textbook, Sample Paper, Notes"
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    placeholder="e.g. PYQ, Formula, Diagrams"
                    className="input-control mt-1 w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  External URL or Book Page Reference
                </label>
                <input
                  type="text"
                  value={urlOrRef}
                  onChange={(e) => setUrlOrRef(e.target.value)}
                  placeholder="https://... or NCERT Page 184–202"
                  className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Attach Local File (PDF, Image, Document — stored offline)
                </label>
                <div className="mt-1 flex items-center gap-3">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.gif,.svg"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      if (f && f.size > 40 * 1024 * 1024) {
                        notify({
                          title: 'File too large',
                          message: `${f.name} exceeds 40 MB browser limit.`,
                          tone: 'warning',
                        });
                        e.target.value = '';
                        setPendingUploadFile(null);
                        return;
                      }
                      setPendingUploadFile(f);
                      if (f) {
                        setType(detectTypeFromFile(f));
                        if (!title.trim()) setTitle(f.name.replace(/\.[^.]+$/, ''));
                      }
                    }}
                    className="input-control flex-1 px-3 py-1.5 text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-200/80 file:px-2.5 file:py-1 file:text-xs file:font-semibold dark:file:bg-white/10 dark:file:text-zinc-200"
                  />
                  {pendingUploadFile && (
                    <span className="font-mono text-[11px] text-[#159653] tabular-nums">
                      {formatBytes(pendingUploadFile.size)}
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Description / Study Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Key sections to solve, important pages, or summary..."
                  className="input-control mt-1 w-full px-3.5 py-2 text-xs"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press accent-bg rounded-xl px-5 py-2 text-xs font-semibold text-white"
              >
                {editingId ? 'Save Changes' : 'Save Resource'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Real File Preview Modal */}
      {previewResource && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={closePreview}
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewResource.title}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-zinc-200/70 pb-3 dark:border-white/[0.08]">
              <div className="flex min-w-0 items-center gap-3">
                <SubjectIconTile
                  subject={subjects.find((s) => s.id === previewResource.subjectId)}
                  size="sm"
                />
                <div className="min-w-0">
                  <h2 className="truncate font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                    {previewResource.title}
                  </h2>
                  <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {previewResource.fileName ?? previewResource.urlOrRef}
                    {previewResource.fileSizeBytes
                      ? ` · ${formatBytes(previewResource.fileSizeBytes)}`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewResource.fileId && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadFile(previewResource)}
                    className="btn-press accent-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={closePreview}
                  className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.08]"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="mt-4 flex-1 overflow-auto">
              {previewLoading ? (
                <div className="flex h-64 items-center justify-center text-xs text-zinc-500">
                  Loading preview...
                </div>
              ) : previewTextContent !== null ? (
                <pre className="surface-subtle max-h-[68vh] overflow-auto whitespace-pre-wrap p-4 font-mono text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                  {previewTextContent}
                </pre>
              ) : previewUrl &&
                (previewResource.type === 'image' ||
                  (previewResource.mimeType ?? '').startsWith('image/')) ? (
                <div className="flex justify-center rounded-xl bg-black/20 p-3">
                  <img
                    src={previewUrl}
                    alt={previewResource.title}
                    className="max-h-[68vh] rounded-lg object-contain"
                  />
                </div>
              ) : previewUrl &&
                (previewResource.type === 'pdf' ||
                  previewResource.mimeType === 'application/pdf') ? (
                <iframe
                  src={previewUrl}
                  title={previewResource.title}
                  className="h-[70vh] w-full rounded-xl border border-zinc-200/70 bg-white dark:border-white/10"
                />
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  <File className="mb-3 h-8 w-8 text-zinc-400" strokeWidth={1.5} />
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Inline preview is not supported for this file format ({previewResource.mimeType || 'binary'}).
                  </p>
                  <p className="mt-1">Use the Download button above to open it locally.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
