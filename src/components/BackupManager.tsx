import React, { useRef, useState } from 'react';
import { AlertTriangle, Download, RotateCcw, ShieldCheck, Upload } from 'lucide-react';
import {
  analyzeBackupDiff,
  db,
  exportFullBackup,
  resetApplicationData,
  restoreFullBackup,
  runDataIntegrityCheck,
  validateBackupJson,
  type BackupDiffSummary,
  type BackupValidationResult,
  type IntegrityReport,
} from '../db/database';
import { escapeCsvCell, getLocalDateKey } from '../lib/dateUtils';
import type { BackupImportMode } from '../types/study';

export const BackupManager: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<BackupValidationResult | null>(null);
  const [pendingDiff, setPendingDiff] = useState<BackupDiffSummary | null>(null);
  const [importMode, setImportMode] = useState<BackupImportMode>('merge');
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [showResetBox, setShowResetBox] = useState(false);

  const handleExportJson = async () => {
    setErrorMessage(null);
    const backup = await exportFullBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `study-os-2027-backup-${getLocalDateKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(
      `Complete v${backup.schemaVersion} JSON backup downloaded (${backup.data.sessions.length} sessions, ${backup.data.breakSessions?.length ?? 0} breaks).`
    );
  };

  const handleExportCsv = async () => {
    setErrorMessage(null);
    const sessions = await db.sessions.toArray();
    const headers = [
      'Session ID',
      'Date',
      'Start Time',
      'End Time',
      'Duration (Minutes)',
      'Paused Duration (Minutes)',
      'Subject',
      'Chapter',
      'Type',
      'Status',
      'Notes',
    ];
    const rows = sessions
      .sort((a, b) => b.startTimestamp - a.startTimestamp)
      .map((s) => [
        s.id,
        s.date,
        new Date(s.startTimestamp).toISOString(),
        new Date(s.endTimestamp).toISOString(),
        (s.durationSeconds / 60).toFixed(2),
        ((s.pausedDurationSeconds ?? 0) / 60).toFixed(2),
        s.subjectName,
        s.chapterName,
        s.sessionType,
        s.completionStatus,
        s.notes,
      ]);
    const csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `study-os-2027-sessions-${getLocalDateKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${sessions.length} study session records to CSV.`);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setPendingRestore(null);
    setPendingDiff(null);
    setImportMode('merge');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const validation = validateBackupJson(text);
      if (!validation.valid || !validation.backup) {
        setErrorMessage(validation.error ?? 'Backup file failed validation.');
      } else {
        const diff = await analyzeBackupDiff(validation.backup);
        setPendingRestore(validation);
        setPendingDiff(diff);
      }
    } catch {
      setErrorMessage('Could not read or analyze the selected backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore?.backup) return;
    setErrorMessage(null);
    try {
      const result = await restoreFullBackup(pendingRestore.backup, importMode);
      const modeLabel = importMode === 'merge' ? 'merged' : 'restored';
      setPendingRestore(null);
      setPendingDiff(null);
      setStatusMessage(
        importMode === 'merge'
          ? `Backup ${modeLabel} safely: ${result.imported} new record(s) added, ${result.skippedDuplicates} existing duplicate(s) skipped.`
          : `Backup ${modeLabel} atomically: ${result.imported} record(s) loaded.`
      );
    } catch (err) {
      setErrorMessage(
        `${err instanceof Error ? err.message : 'Failed to restore backup.'} Existing local data was left unchanged.`
      );
    }
  };

  const handleResetApp = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') return;
    await resetApplicationData();
    setShowResetBox(false);
    setResetConfirmText('');
    setIntegrityReport(null);
    setStatusMessage('Application data reset to default CBSE Class 10 starter structure.');
  };

  const handleIntegrityCheck = async () => {
    setErrorMessage(null);
    const report = await runDataIntegrityCheck();
    setIntegrityReport(report);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void handleExportJson()}
          className="btn-press inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
          Export Full JSON Backup
        </button>

        <button
          type="button"
          onClick={() => void handleExportCsv()}
          className="btn-press inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
        >
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
          Export Sessions CSV
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="btn-press inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
        >
          <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
          Restore JSON Backup
        </button>

        <button
          type="button"
          onClick={() => void handleIntegrityCheck()}
          className="btn-press inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
        >
          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
          Check Data Integrity
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => void handleFileSelected(e)}
        />
      </div>

      {integrityReport && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            integrityReport.healthy
              ? 'border-emerald-300/60 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200'
              : 'border-amber-300/60 bg-amber-50/80 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200'
          }`}
        >
          <p className="font-semibold">
            {integrityReport.healthy
              ? `Database healthy · ${integrityReport.totalRecords} records verified`
              : `Integrity check found ${integrityReport.issues.length} issue(s)`}
            <span className="ml-2 font-normal opacity-75">Checked at {integrityReport.checkedAt}</span>
          </p>
          {integrityReport.issues.length > 0 && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
              {integrityReport.issues.map((issue, idx) => (
                <li key={idx}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {statusMessage && (
        <p className="rounded-xl border border-emerald-300/60 bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p className="rounded-xl border border-red-300/60 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMessage}
        </p>
      )}

      {pendingRestore?.summary && (
        <div className="space-y-3 rounded-xl border border-blue-300/70 bg-blue-50/70 p-4 text-xs text-zinc-800 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-zinc-200">
          <div>
            <p className="font-semibold">
              Validated v{pendingRestore.summary.schemaVersion} backup (exported{' '}
              {pendingRestore.summary.exportedAt})
            </p>
            <p className="mt-1 tabular-nums text-zinc-600 dark:text-zinc-300">
              {pendingRestore.summary.subjects} subjects · {pendingRestore.summary.chapters} chapters ·{' '}
              {pendingRestore.summary.sessions} sessions · {pendingRestore.summary.breakSessions} breaks ·{' '}
              {pendingRestore.summary.tasks} tasks · {pendingRestore.summary.revisions} revisions ·{' '}
              {pendingRestore.summary.testResults} test scores
            </p>
            <p className="mt-0.5 tabular-nums text-zinc-600 dark:text-zinc-300">
              {pendingRestore.summary.exams} exams · {pendingRestore.summary.mistakes} mistakes ·{' '}
              {pendingRestore.summary.questions} questions · {pendingRestore.summary.notes} notes ·{' '}
              {pendingRestore.summary.journals} journals · {pendingRestore.summary.resources} resources
              {pendingRestore.summary.hasProfile ? ' · academic profile included' : ''}
            </p>
          </div>

          {pendingRestore.summary.duplicateIdsInFile > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                Detected <strong className="font-mono">{pendingRestore.summary.duplicateIdsInFile}</strong>{' '}
                duplicate ID(s) inside the backup file. Duplicate entries will be skipped automatically.
              </span>
            </div>
          )}

          {pendingDiff && (
            <div className="surface-subtle grid grid-cols-2 gap-2 rounded-lg p-3 tabular-nums sm:grid-cols-4">
              <div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Total New</p>
                <p className="font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  +{pendingDiff.newRecords}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Existing Duplicates</p>
                <p className="font-mono text-sm font-semibold text-amber-700 dark:text-amber-400">
                  {pendingDiff.existingDuplicates}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Sessions (new / dup)</p>
                <p className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {pendingDiff.sessionsNew} / {pendingDiff.sessionsDuplicate}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Chapters (new / dup)</p>
                <p className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {pendingDiff.chaptersNew} / {pendingDiff.chaptersDuplicate}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="font-medium text-zinc-700 dark:text-zinc-300">Import Mode</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 transition-colors ${
                  importMode === 'merge'
                    ? 'border-blue-500 bg-white dark:bg-zinc-900'
                    : 'border-zinc-200/80 bg-white/50 dark:border-white/10 dark:bg-zinc-900/40'
                }`}
              >
                <input
                  type="radio"
                  name="backup-import-mode"
                  value="merge"
                  checked={importMode === 'merge'}
                  onChange={() => setImportMode('merge')}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-semibold text-zinc-900 dark:text-zinc-100">
                    Merge &amp; Skip Duplicates (Recommended)
                  </span>
                  <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                    Keeps your current records and adds only new items from the backup.
                  </span>
                </span>
              </label>
              <label
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 transition-colors ${
                  importMode === 'replace'
                    ? 'border-red-500 bg-white dark:bg-zinc-900'
                    : 'border-zinc-200/80 bg-white/50 dark:border-white/10 dark:bg-zinc-900/40'
                }`}
              >
                <input
                  type="radio"
                  name="backup-import-mode"
                  value="replace"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-semibold text-zinc-900 dark:text-zinc-100">
                    Replace All Records
                  </span>
                  <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                    Atomically swaps local records with this backup (rolls back on error).
                  </span>
                </span>
              </label>
            </div>
          </div>

          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Supports v1, v2, v3, v4, and v5 backups. Existing data is protected if validation or writing fails.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleConfirmRestore()}
              className={`btn-press rounded-lg px-3.5 py-1.5 text-xs font-medium text-white ${
                importMode === 'replace'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {importMode === 'merge' ? 'Confirm Safe Merge' : 'Confirm Full Replace'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingRestore(null);
                setPendingDiff(null);
              }}
              className="btn-press rounded-lg border border-zinc-300 px-3.5 py-1.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="border-t border-zinc-200/70 pt-4 dark:border-zinc-800">
        {!showResetBox ? (
          <button
            type="button"
            onClick={() => setShowResetBox(true)}
            className="btn-press inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Reset Application Data
          </button>
        ) : (
          <div className="space-y-2 rounded-xl border border-red-300/70 bg-red-50/70 p-4 dark:border-red-900/60 dark:bg-red-950/30">
            <p className="text-xs font-medium text-red-900 dark:text-red-200">
              This permanently clears all local sessions, breaks, notes, tasks, and test scores. Type RESET to confirm.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="Type RESET"
                className="input-control rounded-lg border-red-300 px-3 py-1.5 text-xs dark:border-red-800"
              />
              <button
                type="button"
                disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}
                onClick={() => void handleResetApp()}
                className="btn-press rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
              >
                Permanently Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowResetBox(false);
                  setResetConfirmText('');
                }}
                className="btn-press px-2 py-1.5 text-xs text-zinc-600 dark:text-zinc-400"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

