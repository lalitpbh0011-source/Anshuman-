import type { LivingEnvironmentId, WallpaperId } from '../types/study';

export interface WallpaperOption {
  id: WallpaperId;
  label: string;
  category: 'Minimal' | 'Nature' | 'Space' | 'Abstract' | 'Living Nature' | 'Rainy Forest';
  imageUrl: string | null;
  preferredTheme: 'light' | 'dark' | 'both';
  isLiving?: boolean;
  isRainyPreset?: boolean;
  description?: string;
  soundLabel?: string;
}

export const RAINY_FOREST_PRESETS: Array<WallpaperOption & { id: LivingEnvironmentId; isLiving: true; isRainyPreset: true }> = [
  {
    id: 'rain_morning',
    label: 'Morning Rain',
    category: 'Rainy Forest',
    imageUrl: '/src/assets/images/rain_morning_scene_1798608570433.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    isRainyPreset: true,
    description: 'Soft misty morning light, fine steady rainfall, drifting canopy leaves.',
    soundLabel: 'Forest, light rain & gentle breeze',
  },
  {
    id: 'rain_heavy',
    label: 'Heavy Rain',
    category: 'Rainy Forest',
    imageUrl: '/src/assets/images/rain_heavy_scene_1798608570511.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    isRainyPreset: true,
    description: 'Dense dual-layer rainfall, thick fog banks, subtle water reflections.',
    soundLabel: 'Heavy rain, canopy & wind',
  },
  {
    id: 'rain_thunderstorm',
    label: 'Thunderstorm',
    category: 'Rainy Forest',
    imageUrl: '/src/assets/images/rain_thunderstorm_scene_1798608569467.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    isRainyPreset: true,
    description: 'Dark storm clouds, driving rain, occasional simulated distant lightning.',
    soundLabel: 'Storm rain, wind & distant thunder',
  },
  {
    id: 'rain_evening',
    label: 'Evening Rain',
    category: 'Rainy Forest',
    imageUrl: '/src/assets/images/rain_evening_scene_1798608570861.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    isRainyPreset: true,
    description: 'Warm twilight amber haze across evergreens with calm wind-driven rain.',
    soundLabel: 'Evening forest, steady rain & breeze',
  },
  {
    id: 'rain_night',
    label: 'Night Rain',
    category: 'Rainy Forest',
    imageUrl: '/src/assets/images/rain_night_scene_1798608571402.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    isRainyPreset: true,
    description: 'Deep nocturnal blue pines, quiet rainfall, moonlit water reflections.',
    soundLabel: 'Night forest, gentle rain & wind',
  },
];

export const LIVING_ENVIRONMENTS: Array<WallpaperOption & { id: LivingEnvironmentId; isLiving: true }> = [
  {
    id: 'peaceful_meadow',
    label: 'Peaceful Meadow',
    category: 'Living Nature',
    imageUrl: '/src/assets/images/env_peaceful_meadow_1798568393283.jpg',
    preferredTheme: 'light',
    isLiving: true,
    description: 'Sunlit rolling hills, moving clouds, gentle breeze, swaying grass.',
    soundLabel: 'Gentle wind & birds',
  },
  {
    id: 'deep_forest',
    label: 'Deep Forest',
    category: 'Living Nature',
    imageUrl: '/src/assets/images/env_deep_forest_1798568392745.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    description: 'Tall evergreens, drifting leaves, sunlight rays, soft forest mist.',
    soundLabel: 'Forest ambience & breeze',
  },
  {
    id: 'rainy_forest',
    label: 'Rainy Forest',
    category: 'Living Nature',
    imageUrl: '/src/assets/images/env_rainy_forest_1798568394337.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    description: 'Steady rainfall streaks, drifting fog, cool wet evergreen canopy.',
    soundLabel: 'Steady rainfall & forest',
  },
  {
    id: 'storm_atmosphere',
    label: 'Storm Atmosphere',
    category: 'Living Nature',
    imageUrl: '/src/assets/images/env_storm_atmosphere_1798568394406.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    description: 'Dark storm clouds, rainfall, occasional simulated distant lightning.',
    soundLabel: 'Rainfall & distant thunder',
  },
  {
    id: 'mountain_serenity',
    label: 'Mountain Serenity',
    category: 'Living Nature',
    imageUrl: '/src/assets/images/env_mountain_serenity_1798568395081.jpg',
    preferredTheme: 'both',
    isLiving: true,
    description: 'Alpine peaks, pine shoreline, shimmering water ripples, valley mist.',
    soundLabel: 'Alpine breeze & calm water',
  },
  {
    id: 'night_forest',
    label: 'Night Forest',
    category: 'Living Nature',
    imageUrl: '/src/assets/images/env_night_forest_1798568393572.jpg',
    preferredTheme: 'dark',
    isLiving: true,
    description: 'Moonlit pines, twinkling stars, drifting fireflies, quiet haze.',
    soundLabel: 'Night breeze & crickets',
  },
];

export const STATIC_WALLPAPERS: WallpaperOption[] = [
  {
    id: 'minimal',
    label: 'Minimal Canvas',
    category: 'Minimal',
    imageUrl: null,
    preferredTheme: 'both',
    description: 'Clean distraction-free solid surface.',
  },
  {
    id: 'architectural_light',
    label: 'Frosted Light',
    category: 'Abstract',
    imageUrl: '/src/assets/images/bg_architectural_light_1798562335721.jpg',
    preferredTheme: 'light',
  },
  {
    id: 'calm_lake',
    label: 'Alpine Lake',
    category: 'Nature',
    imageUrl: '/src/assets/images/bg_calm_lake_1798562336258.jpg',
    preferredTheme: 'both',
  },
  {
    id: 'nordic_forest',
    label: 'Nordic Mist',
    category: 'Nature',
    imageUrl: '/src/assets/images/bg_nordic_forest_1798562334232.jpg',
    preferredTheme: 'dark',
  },
  {
    id: 'deep_cosmos',
    label: 'Deep Cosmos',
    category: 'Space',
    imageUrl: '/src/assets/images/bg_deep_cosmos_1798562334391.jpg',
    preferredTheme: 'dark',
  },
];

export const WALLPAPERS: WallpaperOption[] = [
  ...RAINY_FOREST_PRESETS,
  ...LIVING_ENVIRONMENTS,
  ...STATIC_WALLPAPERS,
];

export function getWallpaperById(id: WallpaperId): WallpaperOption {
  return WALLPAPERS.find((w) => w.id === id) ?? RAINY_FOREST_PRESETS[0];
}

export function isLivingEnvironment(id: WallpaperId): id is LivingEnvironmentId {
  return (
    RAINY_FOREST_PRESETS.some((env) => env.id === id) ||
    LIVING_ENVIRONMENTS.some((env) => env.id === id)
  );
}
