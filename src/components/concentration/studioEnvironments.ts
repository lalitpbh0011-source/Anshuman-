export type StudioEnvironmentId =
  | 'midnight_space'
  | 'deep_ocean'
  | 'rainy_window'
  | 'forest_calm'
  | 'minimal_dark'
  | 'aurora_night';

export interface StudioEnvironment {
  id: StudioEnvironmentId;
  label: string;
  subtitle: string;
  accentHex: string;
  secondaryHex: string;
  baseGradient: string;
  previewGradient: string;
  particleType: 'stars' | 'bubbles' | 'rain' | 'fireflies' | 'none' | 'aurora';
}

export const STUDIO_ENV_STORAGE_KEY = 'study_os_2027_studio_env';

export const STUDIO_ENVIRONMENTS: readonly StudioEnvironment[] = [
  {
    id: 'midnight_space',
    label: 'Deep Space',
    subtitle: 'Dark cosmic atmosphere with subtle starlight shimmer',
    accentHex: '#38BDF8',
    secondaryHex: '#6366F1',
    baseGradient:
      'radial-gradient(circle at 22% 18%, rgba(56,189,248,0.16), transparent 44%), radial-gradient(circle at 80% 78%, rgba(99,102,241,0.18), transparent 48%), linear-gradient(155deg, #050814 0%, #090e1f 52%, #060914 100%)',
    previewGradient:
      'radial-gradient(circle at 26% 24%, rgba(56,189,248,0.34), transparent 55%), radial-gradient(circle at 78% 80%, rgba(99,102,241,0.36), transparent 58%), linear-gradient(155deg, #050814, #0d142a)',
    particleType: 'stars',
  },
  {
    id: 'deep_ocean',
    label: 'Ocean Depth',
    subtitle: 'Calm deep-blue underwater glow with gentle drifting motes',
    accentHex: '#22D3EE',
    secondaryHex: '#0284C7',
    baseGradient:
      'radial-gradient(circle at 50% 8%, rgba(34,211,238,0.2), transparent 50%), radial-gradient(circle at 75% 82%, rgba(2,132,199,0.22), transparent 50%), linear-gradient(180deg, #061826 0%, #04101d 55%, #020812 100%)',
    previewGradient:
      'radial-gradient(circle at 50% 10%, rgba(34,211,238,0.4), transparent 60%), linear-gradient(180deg, #0a2538, #030b16)',
    particleType: 'bubbles',
  },
  {
    id: 'rainy_window',
    label: 'Rainy Window',
    subtitle: 'Elegant rainy-night glass ambience and cool slate light',
    accentHex: '#60A5FA',
    secondaryHex: '#334155',
    baseGradient:
      'radial-gradient(circle at 18% 12%, rgba(96,165,250,0.16), transparent 45%), radial-gradient(circle at 82% 84%, rgba(51,65,85,0.28), transparent 50%), linear-gradient(160deg, #0c131d 0%, #101926 48%, #090e16 100%)',
    previewGradient:
      'radial-gradient(circle at 22% 18%, rgba(96,165,250,0.28), transparent 55%), linear-gradient(160deg, #162233, #0b111a)',
    particleType: 'rain',
  },
  {
    id: 'forest_calm',
    label: 'Forest Calm',
    subtitle: 'Peaceful evergreen dusk with softly drifting fireflies',
    accentHex: '#34D399',
    secondaryHex: '#0F766E',
    baseGradient:
      'radial-gradient(circle at 24% 20%, rgba(16,185,129,0.16), transparent 46%), radial-gradient(circle at 76% 78%, rgba(15,118,110,0.2), transparent 48%), linear-gradient(165deg, #071310 0%, #0a1916 54%, #060e0d 100%)',
    previewGradient:
      'radial-gradient(circle at 30% 24%, rgba(52,211,153,0.3), transparent 55%), linear-gradient(165deg, #0e2821, #07120f)',
    particleType: 'fireflies',
  },
  {
    id: 'minimal_dark',
    label: 'Minimal Studio',
    subtitle: 'Clean distraction-free dark obsidian studio surface',
    accentHex: '#94A3B8',
    secondaryHex: '#334155',
    baseGradient:
      'radial-gradient(circle at 50% 42%, rgba(148,163,184,0.08), transparent 58%), linear-gradient(180deg, #0b0d12 0%, #07080c 100%)',
    previewGradient:
      'radial-gradient(circle at 50% 36%, rgba(148,163,184,0.18), transparent 62%), linear-gradient(180deg, #171a22, #090b0f)',
    particleType: 'none',
  },
  {
    id: 'aurora_night',
    label: 'Aurora Night',
    subtitle: 'Subtle cyan, teal, and violet aurora curtains at night',
    accentHex: '#2DD4BF',
    secondaryHex: '#8B5CF6',
    baseGradient:
      'radial-gradient(circle at 28% 16%, rgba(45,212,191,0.18), transparent 46%), radial-gradient(circle at 74% 26%, rgba(139,92,246,0.2), transparent 46%), linear-gradient(175deg, #060d1a 0%, #081221 55%, #050914 100%)',
    previewGradient:
      'radial-gradient(circle at 32% 20%, rgba(45,212,191,0.38), transparent 55%), radial-gradient(circle at 74% 30%, rgba(139,92,246,0.36), transparent 56%), linear-gradient(175deg, #091829, #050914)',
    particleType: 'aurora',
  },
] as const;

export function getStudioEnvironment(id: StudioEnvironmentId): StudioEnvironment {
  return STUDIO_ENVIRONMENTS.find((env) => env.id === id) ?? STUDIO_ENVIRONMENTS[0];
}

export function loadSavedStudioEnvironment(): StudioEnvironmentId {
  try {
    const raw = localStorage.getItem(STUDIO_ENV_STORAGE_KEY);
    if (raw && STUDIO_ENVIRONMENTS.some((env) => env.id === raw)) {
      return raw as StudioEnvironmentId;
    }
  } catch {
    // ignore storage errors
  }
  return 'midnight_space';
}

export function saveStudioEnvironment(id: StudioEnvironmentId): void {
  try {
    localStorage.setItem(STUDIO_ENV_STORAGE_KEY, id);
  } catch {
    // ignore storage errors
  }
}
