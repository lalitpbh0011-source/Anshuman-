import React from 'react';
import {
  Check,
  CloudLightning,
  CloudRain,
  Leaf,
  Moon,
  Pause,
  Play,
  SlidersHorizontal,
  Sun,
  Trees,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import {
  getWallpaperById,
  isLivingEnvironment,
  LIVING_ENVIRONMENTS,
  RAINY_FOREST_PRESETS,
  STATIC_WALLPAPERS,
} from '../lib/wallpapers';
import type { AnimationQuality, AppSettings, AudioMixerSettings, WallpaperId } from '../types/study';

interface EnvironmentControlsProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  compact?: boolean;
  onOpenSettings?: () => void;
}

export const EnvironmentControls: React.FC<EnvironmentControlsProps> = ({
  settings,
  onUpdateSettings,
  compact = false,
  onOpenSettings,
}) => {
  const activeWallpaper = getWallpaperById(settings.wallpaperId);
  const isLiving = isLivingEnvironment(settings.wallpaperId);
  const isSoundActive = settings.environmentSoundEnabled && !settings.environmentMuted && isLiving;

  const handleSelectEnvironment = async (id: WallpaperId) => {
    const nextIsLiving = isLivingEnvironment(id);
    if (!nextIsLiving && settings.environmentSoundEnabled) {
      await onUpdateSettings({ wallpaperId: id, environmentSoundEnabled: false });
      return;
    }
    await onUpdateSettings({ wallpaperId: id });
  };

  const handleMixerChange = async (channel: keyof AudioMixerSettings, val: number) => {
    await onUpdateSettings({
      audioMixer: { ...settings.audioMixer, [channel]: val },
    });
  };

  if (compact) {
    return (
      <section className="surface-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-zinc-200/75 bg-zinc-200 shadow-xs dark:border-white/10 dark:bg-zinc-900">
              {activeWallpaper.imageUrl ? (
                <img
                  src={activeWallpaper.imageUrl}
                  alt={activeWallpaper.label}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  className="h-full w-full bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-[#1b1c22] dark:to-[#0d0e11]"
                  style={{
                    backgroundImage:
                      'radial-gradient(circle at 1px 1px, rgba(113,113,122,0.28) 1px, transparent 0)',
                    backgroundSize: '8px 8px',
                  }}
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                {activeWallpaper.isRainyPreset ? (
                  <CloudRain className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                ) : (
                  <Leaf className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                )}
                <span>{activeWallpaper.category}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">
                  {isLiving ? activeWallpaper.soundLabel : 'Static canvas'}
                </span>
              </div>
              <p className="mt-0.5 truncate font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                {activeWallpaper.label}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onUpdateSettings({ ambientMotion: !settings.ambientMotion })}
              className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap shrink-0 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200 dark:hover:bg-white/[0.1]"
            >
              {settings.ambientMotion && !settings.reducedMotion ? (
                <Pause className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {settings.ambientMotion && !settings.reducedMotion ? 'Motion On' : 'Motion Off'}
            </button>

            <button
              type="button"
              disabled={!isLiving}
              onClick={() =>
                void onUpdateSettings({
                  environmentSoundEnabled: !settings.environmentSoundEnabled,
                  environmentMuted: false,
                })
              }
              className={`btn-press inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-45 ${
                isSoundActive
                  ? 'accent-border accent-soft-bg accent-text'
                  : 'border-zinc-200 bg-white/80 text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200 dark:hover:bg-white/[0.1]'
              }`}
            >
              {isSoundActive ? <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} /> : <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />}
              {isSoundActive ? 'Sound On' : 'Sound Off'}
            </button>

            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap shrink-0 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.08]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                Audio Mixer &amp; Settings
              </button>
            )}
          </div>
        </div>

        {/* Rainy Forest Quick Weather Strip */}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {RAINY_FOREST_PRESETS.map((env) => {
            const active = settings.wallpaperId === env.id;
            return (
              <button
                key={env.id}
                type="button"
                onClick={() => void handleSelectEnvironment(env.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'accent-border accent-soft-bg accent-text'
                    : 'border-zinc-200/80 text-zinc-600 hover:text-zinc-900 dark:border-white/10 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {env.label}
              </button>
            );
          })}
          {LIVING_ENVIRONMENTS.slice(0, 2).concat(LIVING_ENVIRONMENTS.slice(4)).map((env) => {
            const active = settings.wallpaperId === env.id;
            return (
              <button
                key={env.id}
                type="button"
                onClick={() => void handleSelectEnvironment(env.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'accent-border accent-soft-bg accent-text'
                    : 'border-zinc-200/80 text-zinc-600 hover:text-zinc-900 dark:border-white/10 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {env.label}
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section className="surface-card p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
            Rainy Forest &amp; Living Environments
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Offline animated scenes optimized for Apple Silicon. Simulated rain and lightning are ambient visuals only and do not represent live weather. Audio never autoplays.
          </p>
        </div>

        <div className="inline-flex shrink-0 rounded-xl bg-zinc-200/75 p-1 dark:bg-white/[0.06]">
          <button
            type="button"
            onClick={() => void onUpdateSettings({ theme: 'light' })}
            className={`btn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              settings.theme === 'light' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
            Day
          </button>
          <button
            type="button"
            onClick={() => void onUpdateSettings({ theme: 'dark' })}
            className={`btn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              settings.theme === 'dark' ? 'bg-zinc-800 text-zinc-50 shadow-xs' : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
            Night
          </button>
        </div>
      </div>

      {/* 5 Rainy Forest Weather Presets */}
      <div className="mt-5">
        <p className="mb-2.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
          Rainy Forest Weather Presets
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {RAINY_FOREST_PRESETS.map((env) => {
            const active = settings.wallpaperId === env.id;
            return (
              <button
                key={env.id}
                type="button"
                onClick={() => void handleSelectEnvironment(env.id)}
                className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
                  active
                    ? 'accent-border ring-2 ring-[var(--accent-soft)] shadow-sm'
                    : 'border-zinc-200/85 hover:border-zinc-300 dark:border-white/10 dark:hover:border-white/25'
                }`}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-900">
                  <img
                    src={env.imageUrl!}
                    alt={env.label}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                  {active && (
                    <span className="accent-bg absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full text-white shadow-sm">
                      <Check className="h-3 w-3" strokeWidth={2.25} />
                    </span>
                  )}
                  <div className="absolute inset-x-2.5 bottom-2">
                    <p className="truncate text-xs font-semibold text-white">{env.label}</p>
                    <p className="truncate text-[10px] text-zinc-200/90">
                      {active ? 'Active' : env.soundLabel}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Living Nature Collection */}
      <div className="mt-5">
        <p className="mb-2.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
          More Living Nature Scenes
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {LIVING_ENVIRONMENTS.map((env) => {
            const active = settings.wallpaperId === env.id;
            return (
              <button
                key={env.id}
                type="button"
                onClick={() => void handleSelectEnvironment(env.id)}
                className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
                  active
                    ? 'accent-border ring-2 ring-[var(--accent-soft)] shadow-sm'
                    : 'border-zinc-200/85 hover:border-zinc-300 dark:border-white/10 dark:hover:border-white/25'
                }`}
              >
                <div className="relative aspect-video w-full overflow-hidden bg-zinc-900">
                  <img
                    src={env.imageUrl!}
                    alt={env.label}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                  {active && (
                    <span className="accent-bg absolute right-1.5 top-1.5 inline-flex h-4.5 w-4.5 items-center justify-center rounded-full text-white shadow-sm">
                      <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                    </span>
                  )}
                  <span className="absolute inset-x-2 bottom-1.5 truncate text-[11px] font-medium text-white">
                    {env.label}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Static Backdrops */}
      <div className="mt-5">
        <p className="mb-2.5 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          Minimal &amp; Static Canvases
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {STATIC_WALLPAPERS.map((wp) => {
            const active = settings.wallpaperId === wp.id;
            return (
              <button
                key={wp.id}
                type="button"
                onClick={() => void handleSelectEnvironment(wp.id)}
                className={`overflow-hidden rounded-xl border px-3 py-2.5 text-left text-xs transition-colors ${
                  active
                    ? 'accent-border accent-soft-bg font-medium text-zinc-900 dark:text-zinc-50'
                    : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 dark:border-white/10 dark:text-zinc-400'
                }`}
              >
                <p className="truncate font-medium">{wp.label}</p>
                <p className="text-[11px] text-zinc-500">{wp.category}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Independent Ambient Audio Mixer */}
      <div className="mt-6 border-t border-zinc-200/70 pt-5 dark:border-white/[0.07]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              Independent Ambient Audio Mixer
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Blend forest ambience, rain, wind, and distant thunder offline.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!isLiving}
              onClick={() =>
                void onUpdateSettings({
                  environmentSoundEnabled: !settings.environmentSoundEnabled,
                  environmentMuted: false,
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-45 ${
                isSoundActive
                  ? 'accent-border accent-soft-bg accent-text'
                  : 'border-zinc-200 text-zinc-700 dark:border-white/10 dark:text-zinc-300'
              }`}
            >
              {isSoundActive ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              {isSoundActive ? 'Sound On' : 'Start Sound'}
            </button>
            <button
              type="button"
              disabled={!isLiving || !settings.environmentSoundEnabled}
              onClick={() => void onUpdateSettings({ environmentMuted: !settings.environmentMuted })}
              className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 disabled:opacity-45 dark:border-white/10 dark:text-zinc-300"
            >
              {settings.environmentMuted ? 'Unmute' : 'Mute'}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="surface-subtle p-3">
            <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>Master Volume</span>
              <span className="font-mono tabular-nums">{Math.round(settings.environmentSoundVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.environmentSoundVolume}
              onChange={(e) => void onUpdateSettings({ environmentSoundVolume: Number(e.target.value) })}
              className="mt-1.5 w-full cursor-pointer"
              style={{ accentColor: 'var(--accent)' }}
            />
          </div>
          {([
            ['rain', 'Rain', CloudRain],
            ['wind', 'Wind', Wind],
            ['thunder', 'Distant Thunder', CloudLightning],
            ['forest', 'Forest Ambience', Trees],
          ] as Array<[keyof AudioMixerSettings, string, React.ComponentType<{ className?: string; strokeWidth?: number }>]>).map(
            ([key, label, ChannelIcon]) => (
              <div key={key} className="surface-subtle p-3">
                <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <ChannelIcon className="h-3 w-3" strokeWidth={1.75} />
                    {label}
                  </span>
                  <span className="font-mono tabular-nums">{Math.round(settings.audioMixer[key] * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.audioMixer[key]}
                  onChange={(e) => void handleMixerChange(key, Number(e.target.value))}
                  className="mt-1.5 w-full cursor-pointer"
                  style={{ accentColor: 'var(--accent)' }}
                />
              </div>
            )
          )}
        </div>
      </div>

      {/* Visual & Performance Sliders */}
      <div className="mt-6 grid grid-cols-1 gap-5 border-t border-zinc-200/70 pt-5 md:grid-cols-4 dark:border-white/[0.07]">
        <div>
          <div className="flex justify-between text-xs text-zinc-600 dark:text-zinc-400">
            <span>Brightness</span>
            <span className="font-mono tabular-nums">{Math.round(settings.wallpaperBrightness * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.35}
            max={1.15}
            step={0.05}
            value={settings.wallpaperBrightness}
            onChange={(e) => void onUpdateSettings({ wallpaperBrightness: Number(e.target.value) })}
            className="mt-2 w-full"
            style={{ accentColor: 'var(--accent)' }}
          />
        </div>
        <div>
          <div className="flex justify-between text-xs text-zinc-600 dark:text-zinc-400">
            <span>Blur</span>
            <span className="font-mono tabular-nums">{settings.wallpaperBlur}px</span>
          </div>
          <input
            type="range"
            min={0}
            max={24}
            step={1}
            value={settings.wallpaperBlur}
            onChange={(e) => void onUpdateSettings({ wallpaperBlur: Number(e.target.value) })}
            className="mt-2 w-full"
            style={{ accentColor: 'var(--accent)' }}
          />
        </div>
        <div>
          <div className="flex justify-between text-xs text-zinc-600 dark:text-zinc-400">
            <span>Speed</span>
            <span className="font-mono tabular-nums">{settings.environmentSpeed.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.1}
            value={settings.environmentSpeed}
            onChange={(e) => void onUpdateSettings({ environmentSpeed: Number(e.target.value) })}
            className="mt-2 w-full"
            style={{ accentColor: 'var(--accent)' }}
          />
        </div>
        <div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">Animation Quality</p>
          <div className="mt-2 inline-flex rounded-lg bg-zinc-200/70 p-0.5 dark:bg-white/[0.06]">
            {(['low', 'balanced', 'high'] as AnimationQuality[]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void onUpdateSettings({ environmentQuality: q })}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize ${
                  settings.environmentQuality === q
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Toggles */}
      <div className="mt-5 flex flex-wrap items-center gap-6 border-t border-zinc-200/70 pt-4 text-xs text-zinc-700 dark:border-white/[0.07] dark:text-zinc-300">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.ambientMotion}
            onChange={(e) => void onUpdateSettings({ ambientMotion: e.target.checked })}
          />
          Animation enabled
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.environmentReflections}
            onChange={(e) => void onUpdateSettings({ environmentReflections: e.target.checked })}
          />
          Water reflections
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.environmentLowPower}
            onChange={(e) => void onUpdateSettings({ environmentLowPower: e.target.checked })}
          />
          Low-performance mode (30 fps cap)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.reducedMotion}
            onChange={(e) => void onUpdateSettings({ reducedMotion: e.target.checked })}
          />
          Reduced motion
        </label>
      </div>
    </section>
  );
};
