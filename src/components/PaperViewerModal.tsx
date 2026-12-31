import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileText,
  FileUp,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { db } from '../db/database';
import { createId } from '../lib/dateUtils';
import type { ArenaQuestion, PaperRepositoryEntry, Subject } from '../types/study';

interface PaperViewerModalProps {
  paper: PaperRepositoryEntry;
  subject?: Subject;
  linkedQuestions: ArenaQuestion[];
  onClose: () => void;
  onCreateMockFromQuestions: (paper: PaperRepositoryEntry, questions: ArenaQuestion[]) => void;
}

/**
 * Lazy-loaded In-App Paper & PDF Viewer.
 * Loads PDF Blobs from IndexedDB ONLY when this modal is mounted, and revokes Object URLs on unmount.
 */
export const PaperViewerModal: React.FC<PaperViewerModalProps> = ({
  paper,
  subject,
  linkedQuestions,
  onClose,
  onCreateMockFromQuestions,
}) => {
  const { notify } = useToast();
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [annotations, setAnnotations] = useState(paper.annotations || '');
  const [searchText, setSearchText] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setAnnotations(paper.annotations || '');
  }, [paper.id, paper.annotations]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (!paper.hasLocalPdf) {
      setPdfUrl(null);
      return;
    }
    setLoadingPdf(true);
    void db.paperFiles
      .where('paperId')
      .equals(paper.id)
      .first()
      .then((rec) => {
        if (!active) return;
        if (rec?.blob) {
          objectUrl = URL.createObjectURL(rec.blob);
          setPdfUrl(objectUrl);
        } else {
          setPdfUrl(null);
        }
      })
      .finally(() => {
        if (active) setLoadingPdf(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [paper.id, paper.hasLocalPdf]);

  const filteredQuestions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return linkedQuestions;
    return linkedQuestions.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.chapterName.toLowerCase().includes(q)
    );
  }, [linkedQuestions, searchText]);

  const handleToggleBookmark = async () => {
    await db.paperRepo.update(paper.id, { bookmarked: !paper.bookmarked, updatedAt: Date.now() });
    notify({
      title: paper.bookmarked ? 'Bookmark removed' : 'Paper bookmarked',
      message: paper.title,
      tone: 'success',
      durationMs: 2200,
    });
  };

  const handleSaveAnnotations = async () => {
    setSavingNotes(true);
    try {
      await db.paperRepo.update(paper.id, { annotations, updatedAt: Date.now() });
      notify({
        title: 'Annotations saved',
        message: 'Stored locally in your offline repository.',
        tone: 'success',
        durationMs: 2000,
      });
    } finally {
      setSavingNotes(false);
    }
  };

  const handleAttachPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      notify({ title: 'PDF required', message: 'Please select an authorised PDF file.', tone: 'warning' });
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      notify({ title: 'File too large', message: 'Local offline PDF limit is 25 MB.', tone: 'warning' });
      return;
    }
    await db.transaction('rw', [db.paperFiles, db.paperRepo], async () => {
      await db.paperFiles.where('paperId').equals(paper.id).delete();
      await db.paperFiles.put({
        id: createId('pfile'),
        paperId: paper.id,
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        size: file.size,
        blob: file,
        uploadedAt: Date.now(),
      });
      await db.paperRepo.update(paper.id, {
        hasLocalPdf: true,
        localFileName: file.name,
        localFileSize: file.size,
        coverageStatus: 'local_pdf_attached',
        updatedAt: Date.now(),
      });
    });
    notify({
      title: 'Authorised PDF attached',
      message: `${file.name} is now available offline inside STUDY OS.`,
      tone: 'success',
    });
  };

  const handleRemoveLocalPdf = async () => {
    await db.transaction('rw', [db.paperFiles, db.paperRepo], async () => {
      await db.paperFiles.where('paperId').equals(paper.id).delete();
      await db.paperRepo.update(paper.id, {
        hasLocalPdf: false,
        localFileName: undefined,
        localFileSize: undefined,
        coverageStatus: linkedQuestions.length > 0 ? 'questions_imported' : 'official_link',
        updatedAt: Date.now(),
      });
    });
    setPdfUrl(null);
    notify({ title: 'Local PDF removed', message: 'Official repository metadata remains intact.', tone: 'info' });
  };

  const handleDownloadLocal = () => {
    if (!pdfUrl || !paper.downloadPermitted) return;
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = paper.localFileName || `${paper.paperCode}_${paper.year}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Paper viewer for ${paper.title}`}
      onClick={onClose}
    >
      <div
        className="modal-enter flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-2xl dark:border-white/[0.1] dark:bg-[#0d1117]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/75 px-5 py-3.5 dark:border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              <span className="font-semibold" style={{ color: subject?.color ?? '#315EEA' }}>
                {subject?.shortName ?? paper.paperCode}
              </span>
              <span>· {paper.year}</span>
              <span>· Code {paper.paperCode || '—'}</span>
              <span>· {paper.paperSet}</span>
              <span>· {paper.maxMarks} Marks</span>
              <span>· {paper.durationMinutes} min</span>
              <span className="uppercase">· {paper.language === 'bilingual' ? 'EN/HI' : paper.language}</span>
            </div>
            <h2 className="mt-0.5 truncate font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              {paper.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleToggleBookmark()}
              className={`btn-press inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                paper.bookmarked
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-500'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" strokeWidth={1.8} />
              {paper.bookmarked ? 'Bookmarked' : 'Bookmark'}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => void handleAttachPdf(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
            >
              <FileUp className="h-3.5 w-3.5" strokeWidth={1.8} />
              {paper.hasLocalPdf ? 'Replace PDF' : 'Attach Local PDF'}
            </button>

            {pdfUrl && paper.downloadPermitted && (
              <button
                type="button"
                onClick={handleDownloadLocal}
                className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-500 hover:bg-emerald-500/20"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
                Download
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close paper viewer"
              className="btn-press rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
            >
              <X className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </div>
        </div>

        {/* Body Split */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Left: In-app PDF Viewer or Authorised Official Link Card */}
          <div className="flex min-h-[340px] flex-col border-b border-zinc-200/75 bg-zinc-50 lg:col-span-8 lg:border-b-0 lg:border-r dark:border-white/[0.08] dark:bg-[#090c11]">
            {loadingPdf ? (
              <div className="flex flex-1 items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
                Loading offline PDF from local storage...
              </div>
            ) : pdfUrl ? (
              <div className="flex flex-1 flex-col">
                <div className="flex items-center justify-between border-b border-zinc-200/60 bg-white/70 px-4 py-1.5 text-[11px] text-zinc-500 dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-zinc-400">
                  <span className="truncate font-medium">
                    Offline Copy: {paper.localFileName}{' '}
                    {paper.localFileSize ? `(${(paper.localFileSize / 1024 / 1024).toFixed(2)} MB)` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveLocalPdf()}
                    className="inline-flex items-center gap-1 text-red-500 hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    Detach
                  </button>
                </div>
                <object
                  data={pdfUrl}
                  type="application/pdf"
                  className="min-h-0 w-full flex-1"
                  aria-label={paper.title}
                >
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                    <FileText className="h-8 w-8 text-zinc-400" />
                    <p className="text-sm text-zinc-600 dark:text-zinc-300">
                      Inline PDF preview is not supported in this browser tab.
                    </p>
                    <button
                      type="button"
                      onClick={handleDownloadLocal}
                      className="btn-press rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white"
                    >
                      Download PDF Copy
                    </button>
                  </div>
                </object>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-[#315EEA]/25 bg-[#315EEA]/10 text-[#315EEA]">
                  <FileText className="h-7 w-7" strokeWidth={1.7} />
                </div>
                <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
                  Authorised Source Reference
                </h3>
                <p className="mt-2 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  To respect CBSE copyright and guarantee accuracy, full official board PDFs are not bundled inside the app.
                  Open the official portal below, download your authorised PDF, and attach it here to read, search, and annotate offline.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <a
                    href={paper.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-4 py-2 text-xs font-semibold text-white hover:opacity-95"
                  >
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.8} />
                    Open Official Source
                  </a>
                  {paper.markingSchemeAvailable && paper.markingSchemeUrl && (
                    <a
                      href={paper.markingSchemeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-500 hover:bg-emerald-500/20"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                      Official Marking Scheme
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-white/15 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                  >
                    <FileUp className="h-3.5 w-3.5" strokeWidth={1.8} />
                    Attach Downloaded PDF
                  </button>
                </div>
                <p className="mt-4 max-w-sm text-[11px] text-zinc-400">
                  Source: {paper.sourceLabel} · {paper.notes}
                </p>
              </div>
            )}
          </div>

          {/* Right: Linked Questions Search + Personal Annotations */}
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 lg:col-span-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Linked Questions ({linkedQuestions.length})
                </h3>
                {linkedQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onCreateMockFromQuestions(paper, linkedQuestions)}
                    className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#315EEA]/12 px-2.5 py-1 text-[11px] font-semibold text-[#315EEA] hover:bg-[#315EEA]/20"
                  >
                    <ClipboardCheck className="h-3 w-3" />
                    Create Mock
                  </button>
                )}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search imported questions in this paper..."
                  className="input-control w-full py-2 pl-8 pr-3 text-xs"
                />
              </div>
              {filteredQuestions.length === 0 ? (
                <p className="surface-subtle p-3 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  No individual questions linked to this paper yet. Use the PYQ Importer inside the Study Arena to add verified questions from this paper set.
                </p>
              ) : (
                <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {filteredQuestions.map((q, idx) => (
                    <li key={q.id} className="surface-subtle p-2.5 text-xs">
                      <div className="flex items-center justify-between text-[10px] font-semibold text-zinc-500">
                        <span>Q{q.questionNumber || idx + 1} · {q.questionType.replace('_', ' ').toUpperCase()}</span>
                        <span>{q.marks}M</span>
                      </div>
                      <p className="mt-1 line-clamp-3 text-zinc-800 dark:text-zinc-200">{q.question}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-1 flex-col space-y-2 border-t border-zinc-200/70 pt-3 dark:border-white/[0.08]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Personal Annotations
                </h3>
                <button
                  type="button"
                  disabled={savingNotes}
                  onClick={() => void handleSaveAnnotations()}
                  className="btn-press rounded-lg bg-[#159653] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {savingNotes ? 'Saving...' : 'Save Notes'}
                </button>
              </div>
              <textarea
                value={annotations}
                onChange={(e) => setAnnotations(e.target.value)}
                placeholder="Write key observations, difficult question numbers, time allocation notes, or marking-scheme tips for this paper..."
                className="input-control min-h-[140px] flex-1 resize-none p-3 text-xs leading-relaxed"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
