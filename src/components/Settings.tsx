import React, { useState } from 'react';
import { Download, Volume2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { playChime, requestNotificationPermission } from '../lib/sound';
import {
  ACCENT_OPTIONS,
  type AppSettings,
  type NavRoute,
} from '../types/study';
import { BackupManager } from './BackupManager';
import { EnvironmentControls } from './EnvironmentControls';

const CUSTOMIZABLE_NAV: Array<{ id: NavRoute; label: string }> = [
  { id: 'focus', label: 'Focus Room' },
  { id: 'planner', label: 'Study Planner' },
  { id: 'subjects', label: 'Subjects & Chapters' },
  { id: 'revisions', label: 'Revision Centre' },
  { id: 'exams', label: 'Exam Countdown' },
  { id: 'mistakes', label: 'Mistake Tracker' },
  { id: 'questions', label: 'Question Bank' },
  { id: 'knowledge', label: 'Knowledge Centre' },
  { id: 'journal', label: 'Daily Journal' },
  { id: 'resources', label: 'Resource Library' },
  { id: 'history', label: 'Study History' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'goals', label: 'Goals & Achievements' },
];

interface SettingsProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

export const Settings: React.FC<SettingsProps> = ({ settings, onUpdateSettings }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [notifStatus, setNotifStatus] = useState<string | null>(null);

  const handleNotifToggle = async () => {
    if (settings.notificationsEnabled) {
      await onUpdateSettings({ notificationsEnabled: false });
      setNotifStatus(null);
      return;
    }
    const perm = await requestNotificationPermission();
    if (perm === 'granted') {
      await onUpdateSettings({ notificationsEnabled: true });
      setNotifStatus('Desktop notifications enabled.');
    } else if (perm === 'denied') {
      setNotifStatus('Notifications are blocked in your browser preferences.');
    } else {
      setNotifStatus('Notifications are not supported in this browser.');
    }
  };

  const toggleHiddenNav = async (id: NavRoute) => {
    const current = settings.hiddenNavItems ?? [];
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    await onUpdateSettings({ hiddenNavItems: next });
  };

  return (
    <div className="space-y-5">
      <div className="surface-card p-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
          Settings
        </h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          All preferences save automatically to your local IndexedDB database.
        </p>
      </div>

      {/* Appearance & Accent Color */}
      <section className="surface-card p-6">
        <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Appearance &amp; Accent Colour
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3">
          <div>
            <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Theme</p>
            <div className="mt-2 inline-flex rounded-xl bg-zinc-200/70 p-1 dark:bg-white/[0.06]">
              {(['dark', 'light'] as const).map((theme) => (
                <button
                  key={theme}
                  type="button"
                  onClick={() => void onUpdateSettings({ theme })}
                  className={`btn-press rounded-lg px-4 py-1.5 text-xs font-medium capitalize transition-colors ${
                    settings.theme === theme
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {theme}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2">
            <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Accent Colour</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ACCENT_OPTIONS.map((opt) => {
                const active = settings.accentColor === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void onUpdateSettings({ accentColor: opt.id })}
                    className={`btn-press inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'accent-border accent-soft-bg text-zinc-900 dark:text-zinc-50'
                        : 'border-zinc-200 text-zinc-600 hover:text-zinc-900 dark:border-white/10 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: opt.hex }} />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Clock & Layout */}
        <div className="mt-6 grid grid-cols-1 gap-5 border-t border-zinc-200/70 pt-5 md:grid-cols-3 dark:border-white/[0.07]">
          <div>
            <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Clock Format</p>
            <div className="mt-2 inline-flex rounded-xl bg-zinc-200/70 p-1 dark:bg-white/[0.06]">
              {(['12h', '24h'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => void onUpdateSettings({ clockFormat: fmt })}
                  className={`btn-press rounded-lg px-4 py-1.5 font-mono text-xs font-medium transition-colors ${
                    settings.clockFormat === fmt
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {fmt === '12h' ? '12-hour' : '24-hour'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col justify-end gap-2 text-xs text-zinc-700 dark:text-zinc-300">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.clockShowSeconds}
                onChange={(e) => void onUpdateSettings({ clockShowSeconds: e.target.checked })}
              />
              Show seconds on Dashboard clock
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.sidebarCollapsed}
                onChange={(e) => void onUpdateSettings({ sidebarCollapsed: e.target.checked })}
              />
              Collapse left sidebar to compact rail
            </label>
          </div>

          <div>
            <label htmlFor="default-rev-interval" className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Default Revision Interval (days)
            </label>
            <input
              id="default-rev-interval"
              type="number"
              min={1}
              max={90}
              value={settings.defaultRevisionIntervalDays}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 1) {
                  void onUpdateSettings({ defaultRevisionIntervalDays: Math.round(v) });
                }
              }}
              className="input-control mt-2 w-full px-3.5 py-2 font-mono text-sm tabular-nums"
            />
          </div>
        </div>
      </section>

      {/* Living Nature Environment & Motion Settings */}
      <EnvironmentControls settings={settings} onUpdateSettings={onUpdateSettings} />

      {/* Workspace Customization: Sidebar Modules */}
      <section className="surface-card p-6">
        <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Customize Sidebar
        </h2>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          Show only the sidebar modules you use daily. Dashboard and Settings always stay visible.
        </p>

        <div className="mt-4">
          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Sidebar Modules</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs text-zinc-700 sm:grid-cols-3 md:grid-cols-4 dark:text-zinc-300">
            {CUSTOMIZABLE_NAV.map((item) => {
              const visible = !(settings.hiddenNavItems ?? []).includes(item.id);
              return (
                <label key={item.id} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => void toggleHiddenNav(item.id)}
                  />
                  <span className="truncate">{item.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/70 pt-3 text-xs text-zinc-700 dark:border-white/[0.07] dark:text-zinc-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.celebrationsEnabled !== false}
              onChange={(e) => void onUpdateSettings({ celebrationsEnabled: e.target.checked })}
            />
            Show calm milestone celebration banners on goal and streak breakthroughs
          </label>
        </div>

        <p className="mt-3 border-t border-zinc-200/70 pt-3 text-[11px] text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
          Keyboard shortcuts: <span className="font-mono">⌘K / Ctrl+K</span> Global Search ·{' '}
          <span className="font-mono">Shift+N</span> Quick Add Task ·{' '}
          <span className="font-mono">Shift+F</span> Focus Room ·{' '}
          <span className="font-mono">Shift+D</span> Dashboard ·{' '}
          <span className="font-mono">Shift+M</span> Mute/Unmute Ambient Audio
        </p>
      </section>

      {/* Timer, Sound & Notification Settings */}
      <section className="surface-card p-6">
        <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Focus Timer, Sound &amp; Notifications
        </h2>

        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
          {[
            { key: 'focusMinutes', label: 'Focus (min)', min: 1, max: 180 },
            { key: 'shortBreakMinutes', label: 'Short Break (min)', min: 1, max: 60 },
            { key: 'longBreakMinutes', label: 'Long Break (min)', min: 5, max: 90 },
            { key: 'sessionsBeforeLongBreak', label: 'Focuses per cycle', min: 2, max: 8 },
          ].map((field) => (
            <div key={field.key}>
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">{field.label}</label>
              <input
                type="number"
                min={field.min}
                max={field.max}
                value={settings.pomodoro[field.key as keyof typeof settings.pomodoro] as number}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  const clamped = Math.min(field.max, Math.max(field.min, Math.round(val)));
                  void onUpdateSettings({
                    pomodoro: { ...settings.pomodoro, [field.key]: clamped },
                  });
                }}
                className="input-control mt-1.5 w-full px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-5 text-xs text-zinc-700 dark:text-zinc-300">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.pomodoro.autoStartBreaks}
              onChange={(e) =>
                void onUpdateSettings({
                  pomodoro: { ...settings.pomodoro, autoStartBreaks: e.target.checked },
                })
              }
            />
            Auto-start breaks
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.pomodoro.autoStartFocus}
              onChange={(e) =>
                void onUpdateSettings({
                  pomodoro: { ...settings.pomodoro, autoStartFocus: e.target.checked },
                })
              }
            />
            Auto-start next focus
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => void onUpdateSettings({ soundEnabled: e.target.checked })}
            />
            Sound alerts
          </label>
          <button
            type="button"
            onClick={() => playChime('complete')}
            className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
          >
            <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Test Chime
          </button>
          <button
            type="button"
            onClick={() => void handleNotifToggle()}
            className="btn-press rounded-lg border border-zinc-200 px-3 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06]"
          >
            {settings.notificationsEnabled ? 'Disable Notifications' : 'Enable Notifications'}
          </button>
        </div>
        {notifStatus && <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{notifStatus}</p>}
      </section>

      {/* Install PWA */}
      {!isInstalled && (isInstallable || isIOS) && (
        <section className="surface-card p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
                Install STUDY OS 2027
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Launch offline as a standalone desktop app on macOS.
              </p>
            </div>
            {isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="btn-press accent-bg inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
              >
                <Download className="h-4 w-4" strokeWidth={1.75} />
                Install App
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowIOSGuide((v) => !v)}
                className="btn-press rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 dark:border-white/10 dark:text-zinc-300"
              >
                How to Install on iOS
              </button>
            )}
          </div>
          {showIOSGuide && (
            <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
              In Safari, tap Share and choose &ldquo;Add to Home Screen&rdquo;.
            </p>
          )}
        </section>
      )}

      {/* Backup, Restore & Reset */}
      <section className="surface-card p-6">
        <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Data Backup, Restore &amp; Reset
        </h2>
        <p className="mt-0.5 mb-4 text-xs text-zinc-500 dark:text-zinc-400">
          Supports v1–v6 JSON backups with pre-restore safety snapshot. Restoring updates all IndexedDB tables atomically.
        </p>
        <BackupManager />
      </section>
    </div>
  );
};
