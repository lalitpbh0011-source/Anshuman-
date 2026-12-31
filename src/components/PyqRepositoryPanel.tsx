import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  FolderPlus,
  HardDriveDownload,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { VERIFICATION_BADGE_META, resolveVerificationStatus } from '../data/cbsePaperRepository';
import { VERIFIED_PRACTICE_BANK } from '../data/cbsePracticeBank';
import { db } from '../db/database';
import { createId } from '../lib/dateUtils';
import type {
  ArenaQuestion,
  ContentLanguage,
  CustomMockPaper,
  PaperRepositoryEntry,
  PaperTypeCategory,
  PyqCollection,
  Subject,
} from '../types/study';

// Lazy-load the heavy PDF viewer ONLY when a student opens a paper
const PaperViewerModal = React.lazy(() =>
  import('./PaperViewerModal').then((m) => ({ default: m.PaperViewerModal }))
);

interface PyqRepositoryPanelProps {
  subjects: Subject[];
  paperRepo: PaperRepositoryEntry[];
  arenaQuestions: ArenaQuestion[];
  pyqCollections: PyqCollection[];
  onNavigateMockTests: () => void;
  onStartQuestions: (title: string, questions: ArenaQuestion[]) => Promise<void>;
}

const PAPER_TYPES: PaperTypeCategory[] = [
  'Board Exam',
  'Sample Question Paper',
  'Compartment / Supplementary',
  'Additional Practice',
  'User Imported Paper',
];

export const PyqRepositoryPanel: React.FC<PyqRepositoryPanelProps> = ({
  subjects,
  paperRepo,
  arenaQuestions,
  pyqCollections,
  onNavigateMockTests,
  onStartQuestions,
}) => {
  const { notify } = useToast();

  const [subjectFilter, setSubjectFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [langFilter, setLangFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [openPaperId, setOpenPaperId] = useState<string | null>(null);

  // Add paper modal
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubj, setNewSubj] = useState(subjects[0]?.id ?? 'subj_math_041');
  const [newYear, setNewYear] = useState(2025);
  const [newCode, setNewCode] = useState('041');
  const [newSet, setNewSet] = useState('Set 1');
  const [newType, setNewType] = useState<PaperTypeCategory>('Board Exam');
  const [newLang, setNewLang] = useState<ContentLanguage>('en');
  const [newMarks, setNewMarks] = useState(80);
  const [newDuration, setNewDuration] = useState(180);
  const [newUrl, setNewUrl] = useState('https://www.cbse.gov.in/cbsenew/question-paper.html');

  // Custom collection modal
  const [collOpen, setCollOpen] = useState(false);
  const [collName, setCollName] = useState('');
  const [collDesc, setCollDesc] = useState('');
  const [collColor, setCollColor] = useState('#315EEA');

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const years = useMemo(
    () => Array.from(new Set(paperRepo.map((p) => p.year))).sort((a, b) => b - a),
    [paperRepo]
  );

  // Honest Content Source & Verification Audit counts
  const auditStats = useMemo(() => {
    const allQ = [...VERIFIED_PRACTICE_BANK, ...arenaQuestions];
    const counts: Record<string, number> = {
      verified_official: 0,
      official_sample: 0,
      licensed_practice: 0,
      ai_generated: 0,
      student_created: 0,
      unverified_import: 0,
    };
    for (const q of allQ) {
      const st = resolveVerificationStatus(q);
      counts[st] = (counts[st] ?? 0) + 1;
    }
    return {
      officialLinks: paperRepo.length,
      localPdfs: paperRepo.filter((p) => p.hasLocalPdf).length,
      counts,
    };
  }, [paperRepo, arenaQuestions]);

  const filteredPapers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return paperRepo
      .filter((p) => {
        if (subjectFilter !== 'all' && p.subjectId !== subjectFilter) return false;
        if (typeFilter !== 'all' && p.paperType !== typeFilter) return false;
        if (langFilter !== 'all' && p.language !== langFilter && p.language !== 'bilingual') return false;
        if (yearFilter !== 'all' && String(p.year) !== yearFilter) return false;
        if (bookmarkedOnly && !p.bookmarked) return false;
        if (
          q &&
          !`${p.title} ${p.paperCode} ${p.paperSet} ${p.chapterFocus} ${p.notes}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.year - a.year || Number(b.bookmarked) - Number(a.bookmarked));
  }, [paperRepo, subjectFilter, typeFilter, langFilter, yearFilter, bookmarkedOnly, search]);

  const activePaper = useMemo(
    () => paperRepo.find((p) => p.id === openPaperId) ?? null,
    [paperRepo, openPaperId]
  );

  const activePaperQuestions = useMemo(() => {
    if (!activePaper) return [];
    return arenaQuestions.filter(
      (q) =>
        q.paperId === activePaper.id ||
        (q.subjectId === activePaper.subjectId &&
          q.origin === 'user_imported_pyq' &&
          q.examYear === activePaper.year)
    );
  }, [activePaper, arenaQuestions]);

  const handleAddPaper = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const now = Date.now();
    await db.paperRepo.add({
      id: createId('paper'),
      subjectId: newSubj,
      year: newYear,
      paperType: newType,
      title: newTitle.trim(),
      paperCode: newCode.trim(),
      paperSet: newSet.trim() || 'Set 1',
      maxMarks: newMarks,
      durationMinutes: newDuration,
      language: newLang,
      sourceLabel: 'Student-Added Paper Record',
      officialUrl: newUrl.trim() || 'https://www.cbse.gov.in/cbsenew/question-paper.html',
      markingSchemeAvailable: false,
      coverageStatus: 'official_link',
      chapterFocus: 'User-added examination set',
      notes: 'Attach your local PDF inside the viewer for offline access.',
      annotations: '',
      bookmarked: false,
      hasLocalPdf: false,
      downloadPermitted: true,
      createdAt: now,
      updatedAt: now,
    });
    setNewTitle('');
    setAddOpen(false);
    notify({ title: 'Paper added to repository', message: 'Open it to attach a local PDF or add notes.', tone: 'success' });
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collName.trim()) return;
    const now = Date.now();
    await db.pyqCollections.add({
      id: createId('pcoll'),
      name: collName.trim(),
      description: collDesc.trim(),
      color: collColor,
      questionIds: [],
      createdAt: now,
      updatedAt: now,
    });
    setCollName('');
    setCollDesc('');
    setCollOpen(false);
    notify({ title: 'Collection created', message: collName.trim(), tone: 'success' });
  };

  const handleCreateMockFromPaper = async (paper: PaperRepositoryEntry, linked: ArenaQuestion[]) => {
    if (linked.length === 0) return;
    const totalMarks = linked.reduce((s, q) => s + q.marks, 0);
    const now = Date.now();
    const saved: CustomMockPaper = {
      id: createId('mpaper'),
      title: `${paper.title} (Linked Mock)`,
      subjectId: paper.subjectId,
      chapterIds: [],
      pattern: 'custom',
      language: paper.language,
      instructions: 'Generated from questions linked to this repository paper.',
      durationMinutes: Math.max(15, Math.min(paper.durationMinutes, linked.length * 3)),
      targetMarks: totalMarks,
      computedMarks: totalMarks,
      sections: [
        {
          id: createId('sec'),
          label: 'Section A',
          title: 'Paper Questions',
          instructions: 'Attempt all linked questions.',
          questionIds: linked.map((q) => q.id),
        },
      ],
      questions: linked,
      sourceMode: 'pyq_only',
      createdAt: now,
      updatedAt: now,
    };
    await db.mockPapers.add(saved);
    setOpenPaperId(null);
    notify({
      title: 'Mock paper saved',
      message: `${saved.title} (${totalMarks}M) added to Mock Tests.`,
      tone: 'success',
    });
    onNavigateMockTests();
  };

  return (
    <div className="space-y-5">
      {/* Honest Content Source & Coverage Audit */}
      <div className="surface-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#159653]" strokeWidth={1.85} />
            <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
              Source Accuracy &amp; Coverage Audit
            </h3>
          </div>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Zero fabricated papers · Official portals only
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
          <div className="surface-subtle p-3">
            <p className="text-[10px] text-zinc-500">Official Refs</p>
            <p className="font-mono text-lg font-bold text-[#315EEA] tabular-nums">{auditStats.officialLinks}</p>
          </div>
          <div className="surface-subtle p-3">
            <p className="text-[10px] text-zinc-500">Offline PDFs</p>
            <p className="font-mono text-lg font-bold text-[#159653] tabular-nums">{auditStats.localPdfs}</p>
          </div>
          {(['verified_official', 'licensed_practice', 'ai_generated', 'student_created'] as const).map((key) => {
            const meta = VERIFICATION_BADGE_META[key];
            return (
              <div key={key} className="surface-subtle p-3">
                <p className="truncate text-[10px] text-zinc-500">{meta.shortLabel}</p>
                <p className="font-mono text-lg font-bold tabular-nums" style={{ color: meta.color }}>
                  {auditStats.counts[key] ?? 0}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filters & Repository Controls */}
      <div className="surface-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-50">
              Official Paper Repository ({filteredPapers.length})
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Open authorised official CBSE portals, attach downloaded PDFs for offline viewing, search linked questions, and save annotations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="btn-press inline-flex items-center gap-1.5 rounded-xl bg-[#315EEA] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95"
          >
            <Plus className="h-3.5 w-3.5" /> Add Paper Set
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search year, code, set, chapter focus..."
              className="input-control w-full py-2 pl-8 pr-3 text-xs"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="input-control px-2.5 py-2 text-xs"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.shortName}</option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="input-control px-2.5 py-2 text-xs"
          >
            <option value="all">All Paper Types</option>
            {PAPER_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="input-control px-2.5 py-2 font-mono text-xs"
          >
            <option value="all">All Years</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>
          <select
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value)}
            className="input-control px-2.5 py-2 text-xs"
          >
            <option value="all">EN &amp; Hindi</option>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </select>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
          <input
            type="checkbox"
            checked={bookmarkedOnly}
            onChange={(e) => setBookmarkedOnly(e.target.checked)}
          />
          Show bookmarked papers only
        </label>
      </div>

      {/* Paper Cards Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {filteredPapers.map((p) => {
          const subj = subjectMap.get(p.subjectId);
          return (
            <div key={p.id} className="surface-card flex flex-col justify-between gap-3 p-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="rounded px-1.5 py-0.5"
                      style={{
                        backgroundColor: `${subj?.color ?? '#315EEA'}22`,
                        color: subj?.color ?? '#315EEA',
                      }}
                    >
                      {subj?.shortName ?? p.paperCode}
                    </span>
                    <span className="text-zinc-500">{p.year}</span>
                    <span className="text-zinc-400">· {p.paperSet}</span>
                    <span className="uppercase text-zinc-400">· {p.language === 'bilingual' ? 'EN/HI' : p.language}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {p.hasLocalPdf && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/12 px-1.5 py-0.5 text-emerald-500">
                        <HardDriveDownload className="h-2.5 w-2.5" /> Offline
                      </span>
                    )}
                    {p.markingSchemeAvailable && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-[#315EEA]/12 px-1.5 py-0.5 text-[#315EEA]">
                        <CheckCircle2 className="h-2.5 w-2.5" /> MS
                      </span>
                    )}
                  </div>
                </div>
                <h4 className="mt-2 font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
                  {p.title}
                </h4>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {p.chapterFocus} · {p.maxMarks} Marks · {p.durationMinutes} min
                </p>
                <p className="mt-1 text-[11px] text-zinc-400">
                  Source: {p.sourceLabel}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-3 dark:border-white/[0.07]">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOpenPaperId(p.id)}
                    className="btn-press inline-flex items-center gap-1 rounded-lg bg-[#315EEA] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    {p.hasLocalPdf ? 'Read Offline PDF' : 'Open Paper'}
                  </button>
                  <a
                    href={p.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-press inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
                  >
                    <ExternalLink className="h-3 w-3" /> Official Portal
                  </a>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      void db.paperRepo.update(p.id, { bookmarked: !p.bookmarked, updatedAt: Date.now() })
                    }
                    className={`rounded-lg p-1.5 ${
                      p.bookmarked ? 'text-amber-500' : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                    }`}
                    title="Bookmark paper"
                  >
                    <Bookmark className="h-3.5 w-3.5" fill={p.bookmarked ? 'currentColor' : 'none'} />
                  </button>
                  {p.paperType === 'User Imported Paper' && (
                    <button
                      type="button"
                      onClick={() => void db.paperRepo.delete(p.id)}
                      className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-500"
                      title="Delete user paper record"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Personal PYQ Collections */}
      <div className="surface-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
              Personal PYQ Collections ({pyqCollections.length})
            </h3>
            <p className="text-[11px] text-zinc-500">
              Group high-yield PYQs, weak chapters, or teacher-assigned sets for focused revision sprints.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCollOpen(true)}
            className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
          >
            <FolderPlus className="h-3.5 w-3.5" /> New Collection
          </button>
        </div>

        {pyqCollections.length === 0 ? (
          <p className="surface-subtle py-6 text-center text-xs text-zinc-500">
            No custom collections yet. Create one like "Board 5-Mark Derivations" or "Pre-Board Mistakes".
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {pyqCollections.map((c) => {
              const allMap = new Map([...VERIFIED_PRACTICE_BANK, ...arenaQuestions].map((q) => [q.id, q]));
              const items = c.questionIds.map((id) => allMap.get(id)).filter(Boolean) as ArenaQuestion[];
              return (
                <div key={c.id} className="surface-subtle flex flex-col justify-between gap-2 p-3.5 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">{c.name}</p>
                    </div>
                    {c.description && <p className="mt-1 text-[11px] text-zinc-500">{c.description}</p>}
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span className="font-mono text-[11px] text-zinc-500">{items.length} questions</span>
                    <div className="flex items-center gap-1.5">
                      {items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void onStartQuestions(c.name, items)}
                          className="rounded-md bg-[#159653]/15 px-2 py-1 text-[11px] font-semibold text-[#159653]"
                        >
                          <ClipboardCheck className="inline h-3 w-3 mr-0.5" /> Practise
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void db.pyqCollections.delete(c.id)}
                        className="rounded p-1 text-zinc-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Lazy-Loaded Paper Viewer Modal */}
      {activePaper && (
        <React.Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 text-xs text-white">
              Loading Paper Viewer...
            </div>
          }
        >
          <PaperViewerModal
            paper={activePaper}
            subject={subjectMap.get(activePaper.subjectId)}
            linkedQuestions={activePaperQuestions}
            onClose={() => setOpenPaperId(null)}
            onCreateMockFromQuestions={(paper, qs) => void handleCreateMockFromPaper(paper, qs)}
          />
        </React.Suspense>
      )}

      {/* Add Custom Paper Set Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setAddOpen(false)}
        >
          <form
            onSubmit={handleAddPaper}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card w-full max-w-md space-y-3 p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Add Official or Personal Paper Set</h3>
              <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg p-1 text-zinc-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              required
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. CBSE Science 2024 Set 31/2/1"
              className="input-control w-full px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select value={newSubj} onChange={(e) => setNewSubj(e.target.value)} className="input-control px-2.5 py-2 text-xs">
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.shortName}</option>)}
              </select>
              <select value={newType} onChange={(e) => setNewType(e.target.value as PaperTypeCategory)} className="input-control px-2.5 py-2 text-xs">
                {PAPER_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <input type="number" value={newYear} onChange={(e) => setNewYear(Number(e.target.value) || 2025)} placeholder="Year" className="input-control px-2.5 py-2 font-mono text-xs" />
              <input type="text" value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="Code" className="input-control px-2.5 py-2 font-mono text-xs" />
              <input type="text" value={newSet} onChange={(e) => setNewSet(e.target.value)} placeholder="Set" className="input-control px-2.5 py-2 text-xs" />
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <input type="number" value={newMarks} onChange={(e) => setNewMarks(Number(e.target.value) || 80)} placeholder="Marks" className="input-control px-2.5 py-2 font-mono text-xs" />
              <input type="number" value={newDuration} onChange={(e) => setNewDuration(Number(e.target.value) || 180)} placeholder="Min" className="input-control px-2.5 py-2 font-mono text-xs" />
              <select value={newLang} onChange={(e) => setNewLang(e.target.value as ContentLanguage)} className="input-control px-2 py-2 text-xs">
                <option value="en">EN</option>
                <option value="hi">HI</option>
                <option value="bilingual">EN/HI</option>
              </select>
            </div>
            <input
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="Official source URL"
              className="input-control w-full px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddOpen(false)} className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs dark:border-white/10">Cancel</button>
              <button type="submit" className="rounded-xl bg-[#315EEA] px-4 py-1.5 text-xs font-semibold text-white">Add Paper</button>
            </div>
          </form>
        </div>
      )}

      {/* New Collection Modal */}
      {collOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setCollOpen(false)}
        >
          <form
            onSubmit={handleCreateCollection}
            onClick={(e) => e.stopPropagation()}
            className="modal-enter surface-card w-full max-w-sm space-y-3 p-6"
          >
            <h3 className="font-display text-base font-bold">New PYQ Collection</h3>
            <input
              required
              type="text"
              value={collName}
              onChange={(e) => setCollName(e.target.value)}
              placeholder="e.g. Tough Trigonometry 5-Markers"
              className="input-control w-full px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={collDesc}
              onChange={(e) => setCollDesc(e.target.value)}
              placeholder="Optional description"
              className="input-control w-full px-3 py-2 text-xs"
            />
            <div className="flex items-center gap-2">
              {['#315EEA', '#159653', '#D97716', '#C13D7C', '#8051C9', '#078C99'].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setCollColor(hex)}
                  className={`h-6 w-6 rounded-full ${collColor === hex ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCollOpen(false)} className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs dark:border-white/10">Cancel</button>
              <button type="submit" className="rounded-xl bg-[#159653] px-4 py-1.5 text-xs font-semibold text-white">Create</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
