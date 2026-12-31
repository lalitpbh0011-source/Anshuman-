import React from 'react';
import { getStudioEnvironment, type StudioEnvironmentId } from './studioEnvironments';

interface StudioBackdropProps {
  environmentId: StudioEnvironmentId;
  reducedMotion?: boolean;
  lowPower?: boolean;
  intensity?: 'subtle' | 'immersive';
  className?: string;
}

const STAR_SEEDS = [
  { left: '8%', top: '14%', size: 2, delay: '0s' },
  { left: '19%', top: '34%', size: 1.5, delay: '1.1s' },
  { left: '31%', top: '18%', size: 2.2, delay: '2.3s' },
  { left: '46%', top: '10%', size: 1.6, delay: '0.6s' },
  { left: '62%', top: '22%', size: 2.4, delay: '1.8s' },
  { left: '74%', top: '12%', size: 1.5, delay: '3.1s' },
  { left: '86%', top: '28%', size: 2, delay: '0.4s' },
  { left: '91%', top: '52%', size: 1.8, delay: '2.6s' },
  { left: '14%', top: '72%', size: 2, delay: '1.5s' },
  { left: '28%', top: '82%', size: 1.4, delay: '3.4s' },
  { left: '68%', top: '76%', size: 2.1, delay: '0.9s' },
  { left: '82%', top: '68%', size: 1.6, delay: '2.1s' },
];

const RAIN_SEEDS = [
  { left: '8%', top: '-12%', len: 42, delay: '0s', dur: '2.1s' },
  { left: '18%', top: '-8%', len: 30, delay: '0.8s', dur: '2.5s' },
  { left: '27%', top: '-16%', len: 48, delay: '1.4s', dur: '1.9s' },
  { left: '39%', top: '-10%', len: 34, delay: '0.3s', dur: '2.4s' },
  { left: '51%', top: '-14%', len: 44, delay: '1.1s', dur: '2.2s' },
  { left: '62%', top: '-6%', len: 28, delay: '1.9s', dur: '2.7s' },
  { left: '73%', top: '-18%', len: 46, delay: '0.5s', dur: '2.0s' },
  { left: '84%', top: '-10%', len: 36, delay: '1.5s', dur: '2.3s' },
  { left: '93%', top: '-15%', len: 40, delay: '0.2s', dur: '2.6s' },
];

const FIREFLY_SEEDS = [
  { left: '16%', top: '74%', size: 5, delay: '0s' },
  { left: '32%', top: '58%', size: 4, delay: '2.4s' },
  { left: '54%', top: '78%', size: 5.5, delay: '4.1s' },
  { left: '72%', top: '64%', size: 4, delay: '1.5s' },
  { left: '84%', top: '72%', size: 4.5, delay: '3.2s' },
  { left: '22%', top: '34%', size: 3.5, delay: '5.3s' },
];

const BUBBLE_SEEDS = [
  { left: '14%', bottom: '8%', size: 8, delay: '0s' },
  { left: '28%', bottom: '12%', size: 5, delay: '2.1s' },
  { left: '46%', bottom: '4%', size: 7, delay: '4.4s' },
  { left: '66%', bottom: '10%', size: 6, delay: '1.3s' },
  { left: '82%', bottom: '6%', size: 9, delay: '3.5s' },
];

/**
 * Efficient, compositor-only atmospheric backdrop for the 6 Concentration Studio environments.
 * Zero heavy canvas loops or external media required.
 */
export const StudioBackdrop: React.FC<StudioBackdropProps> = ({
  environmentId,
  reducedMotion = false,
  lowPower = false,
  intensity = 'subtle',
  className = '',
}) => {
  const env = getStudioEnvironment(environmentId);
  const animate = !reducedMotion && !lowPower;
  const opacityClass = intensity === 'immersive' ? 'opacity-100' : 'opacity-90';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden ${opacityClass} ${className}`}
      style={{ background: env.baseGradient }}
    >
      {/* Aurora Night ribbons */}
      {env.particleType === 'aurora' && (
        <>
          <div
            className={`absolute -inset-x-24 -top-20 h-[62%] rounded-full blur-3xl ${
              animate ? 'studio-aurora-layer' : ''
            }`}
            style={{
              background:
                'linear-gradient(105deg, transparent 10%, rgba(45,212,191,0.22) 38%, rgba(56,189,248,0.18) 58%, rgba(139,92,246,0.24) 78%, transparent 94%)',
            }}
          />
          <div
            className={`absolute -inset-x-20 top-[14%] h-[42%] rounded-full blur-3xl ${
              animate ? 'studio-aurora-layer-alt' : ''
            }`}
            style={{
              background:
                'linear-gradient(95deg, transparent 12%, rgba(99,102,241,0.2) 44%, rgba(45,212,191,0.16) 72%, transparent 92%)',
            }}
          />
        </>
      )}

      {/* Deep Ocean caustics & gentle rising motes */}
      {env.particleType === 'bubbles' && (
        <>
          <div
            className={`absolute -top-24 left-1/2 h-[55%] w-[120%] -translate-x-1/2 rounded-full blur-3xl ${
              animate ? 'studio-caustic' : ''
            }`}
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(34,211,238,0.22) 0%, rgba(2,132,199,0.08) 55%, transparent 80%)',
            }}
          />
          {animate &&
            BUBBLE_SEEDS.map((b, i) => (
              <span
                key={i}
                className="studio-bubble absolute rounded-full border border-cyan-200/35 bg-cyan-300/10"
                style={{
                  left: b.left,
                  bottom: b.bottom,
                  width: b.size,
                  height: b.size,
                  animationDelay: b.delay,
                }}
              />
            ))}
        </>
      )}

      {/* Midnight Space subtle starfield */}
      {env.particleType === 'stars' &&
        STAR_SEEDS.map((s, i) => (
          <span
            key={i}
            className={`absolute rounded-full bg-sky-100 ${animate ? 'studio-star' : 'opacity-45'}`}
            style={{
              left: s.left,
              top: s.top,
              width: s.size,
              height: s.size,
              animationDelay: s.delay,
            }}
          />
        ))}

      {/* Rainy Window streaks */}
      {env.particleType === 'rain' && animate && (
        <div className="absolute inset-0">
          {RAIN_SEEDS.map((r, i) => (
            <span
              key={i}
              className="studio-rain-drop absolute w-px rounded-full bg-gradient-to-b from-transparent via-sky-200/45 to-transparent"
              style={{
                left: r.left,
                top: r.top,
                height: r.len,
                animationDelay: r.delay,
                animationDuration: r.dur,
                transform: 'rotate(10deg)',
              }}
            />
          ))}
        </div>
      )}

      {/* Forest Calm fireflies */}
      {env.particleType === 'fireflies' && animate && (
        <div className="absolute inset-0">
          {FIREFLY_SEEDS.map((f, i) => (
            <span
              key={i}
              className="studio-firefly absolute rounded-full bg-emerald-300/80 blur-[1px]"
              style={{
                left: f.left,
                top: f.top,
                width: f.size,
                height: f.size,
                animationDelay: f.delay,
                boxShadow: '0 0 10px rgba(52,211,153,0.65)',
              }}
            />
          ))}
        </div>
      )}

      {/* Measured contrast vignette for effortless reading */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,transparent_36%,rgba(0,0,0,0.45)_100%)]" />
    </div>
  );
};
