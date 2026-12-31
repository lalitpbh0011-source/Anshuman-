import React, { useId } from 'react';
import { POD_STATE_META, type PodState } from './PodAnimation';
import { usePodAudioLevels } from './PodStateManager';

interface PodFaceProps {
  state: PodState;
  size?: 'compact' | 'assistant' | 'hero';
  reducedMotion?: boolean;
  /** Real active concentration session ring (0–1) */
  focusActive?: boolean;
  focusProgress?: number;
  focusAccentColor?: string;
  /** Real-time Web Audio AnalyserNode amplitude (0–1) when speaking aloud */
  speechLevel?: number;
  className?: string;
}

/**
 * STUDY BUDDY 2.0 — Sculpted futuristic 3D-inspired AI companion.
 * Pure layered React + SVG + GPU CSS animations (zero static images or heavy 3D libs).
 */
export const PodFace: React.FC<PodFaceProps> = React.memo(({
  state,
  size = 'hero',
  reducedMotion = false,
  focusActive = false,
  focusProgress = 0,
  focusAccentColor,
  speechLevel,
  className = '',
}) => {
  const rawId = useId();
  const uid = rawId.replace(/:/g, '');
  const meta = POD_STATE_META[state];

  const isCompact = size === 'compact';
  const dim = size === 'compact' ? 48 : size === 'assistant' ? 108 : 158;
  const activeAccent = focusActive && focusAccentColor ? focusAccentColor : meta.accentHex;
  const bodyAnimClass = reducedMotion ? '' : meta.bodyAnimClass;
  const canBlink = !reducedMotion && (state === 'idle' || state === 'encouraging' || state === 'listening');
  const canGaze = !reducedMotion && (state === 'idle' || state === 'thinking');

  const glowId = `p2-glow-${uid}`;
  const shellId = `p2-shell-${uid}`;
  const collarId = `p2-collar-${uid}`;
  const rimId = `p2-rim-${uid}`;
  const visorId = `p2-visor-${uid}`;
  const domeSheenId = `p2-sheen-${uid}`;
  const auraId = `p2-aura-${uid}`;
  const eyeGradId = `p2-eye-${uid}`;

  // Concentration ring geometry (only drawn when a real focus session is active)
  const focusRingR = 64;
  const focusRingC = 2 * Math.PI * focusRingR;
  const clampedFocus = Math.min(1, Math.max(0, focusProgress));
  const focusOffset = focusRingC * (1 - clampedFocus);

  return (
    <div
      className={`relative inline-flex select-none items-center justify-center ${className}`}
      style={{ width: dim, height: dim }}
      role="img"
      aria-label={focusActive ? `${meta.ariaStatus} Focus session active.` : meta.ariaStatus}
    >
      <svg
        viewBox="0 0 156 156"
        className="h-full w-full overflow-visible"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={auraId} cx="50%" cy="46%" r="52%">
            <stop offset="0%" stopColor={activeAccent} stopOpacity={state === 'sleeping' ? '0.16' : '0.32'} />
            <stop offset="56%" stopColor={meta.haloColor} stopOpacity="0.11" />
            <stop offset="100%" stopColor={meta.haloColor} stopOpacity="0" />
          </radialGradient>

          {/* Sculpted obsidian + titanium spherical shading */}
          <radialGradient id={shellId} cx="36%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#3B4B6B" />
            <stop offset="32%" stopColor="#1A2438" />
            <stop offset="72%" stopColor="#0D1424" />
            <stop offset="100%" stopColor="#060A14" />
          </radialGradient>

          <linearGradient id={collarId} x1="48" y1="108" x2="108" y2="132" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="45%" stopColor="#141E30" />
            <stop offset="100%" stopColor="#090E1A" />
          </linearGradient>

          <linearGradient id={rimId} x1="30" y1="22" x2="124" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E2E8F0" stopOpacity="0.52" />
            <stop offset="38%" stopColor={activeAccent} stopOpacity="0.62" />
            <stop offset="78%" stopColor="#334155" stopOpacity="0.34" />
            <stop offset="100%" stopColor={activeAccent} stopOpacity="0.38" />
          </linearGradient>

          <linearGradient id={visorId} x1="78" y1="36" x2="78" y2="104" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#050912" />
            <stop offset="52%" stopColor="#0B1325" />
            <stop offset="100%" stopColor="#11203A" />
          </linearGradient>

          <linearGradient id={domeSheenId} x1="44" y1="38" x2="104" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <stop offset="40%" stopColor="#E0F2FE" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <linearGradient id={eyeGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#F0F9FF" stopOpacity="0.98" />
            <stop offset="28%" stopColor={meta.eyeColor} />
            <stop offset="100%" stopColor={meta.irisSecondary} />
          </linearGradient>

          <filter id={glowId} x="-55%" y="-55%" width="210%" height="210%">
            <feGaussianBlur stdDeviation="2.8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Soft ambient back glow */}
        <circle cx="78" cy="74" r="64" fill={`url(#${auraId})`} />

        {/* Real Concentration Studio active progress ring */}
        {focusActive && (
          <g>
            <circle
              cx="78"
              cy="76"
              r={focusRingR}
              stroke="rgba(255,255,255,0.12)"
              strokeWidth={isCompact ? 3.5 : 2.2}
              fill="none"
            />
            <circle
              cx="78"
              cy="76"
              r={focusRingR}
              stroke={activeAccent}
              strokeWidth={isCompact ? 3.8 : 2.6}
              strokeLinecap="round"
              strokeDasharray={focusRingC}
              strokeDashoffset={focusOffset}
              transform="rotate(-90 78 76)"
              fill="none"
            />
          </g>
        )}

        {/* Ground contact shadow */}
        {!isCompact && (
          <ellipse
            cx="78"
            cy="142"
            rx="34"
            ry="6"
            fill="#000000"
            opacity="0.48"
            className={reducedMotion ? '' : 'pod-shadow-breath'}
          />
        )}

        {/* Sculpted floating crown halo arc */}
        {!isCompact && state !== 'sleeping' && (
          <g className={reducedMotion ? '' : state === 'thinking' ? 'pod-orbit' : 'pod-halo-breath'}>
            <ellipse
              cx="78"
              cy="72"
              rx="60"
              ry="20"
              transform="rotate(-11 78 72)"
              stroke={activeAccent}
              strokeOpacity={state === 'thinking' ? '0.68' : '0.32'}
              strokeWidth={state === 'thinking' ? '1.8' : '1.15'}
              strokeDasharray={state === 'thinking' ? '7 8' : '28 18'}
              fill="none"
            />
            <circle cx="136" cy="60" r={state === 'thinking' ? 3.4 : 2.2} fill={activeAccent} opacity="0.92" />
          </g>
        )}

        {/* Encouraging / Alert outer pulse ring */}
        {(state === 'encouraging' || state === 'alert') && !focusActive && (
          <circle
            cx="78"
            cy="72"
            r="59"
            stroke={meta.accentHex}
            strokeWidth={state === 'alert' ? '1.7' : '1.3'}
            strokeOpacity="0.42"
            className={reducedMotion ? '' : 'pod-ring-pulse'}
          />
        )}

        {/* Main Animated Body Group */}
        <g className={bodyAnimClass}>
          {/* Sculpted floating lower collar / compact torso pedestal */}
          {!isCompact && (
            <g className={reducedMotion ? '' : 'pod-collar-float'}>
              <path
                d="M52 118 C52 112 63 111 78 111 C93 111 104 112 104 118 L99 127 C95 131 87 132 78 132 C69 132 61 131 57 127 Z"
                fill={`url(#${collarId})`}
                stroke={activeAccent}
                strokeOpacity="0.28"
                strokeWidth="1.1"
              />
              {/* Chest subtle energy core bar */}
              <rect
                x="65"
                y="119"
                width="26"
                height="3.6"
                rx="1.8"
                fill={activeAccent}
                opacity={state === 'sleeping' ? '0.22' : '0.78'}
              />
              {/* Soft underside ambient bounce */}
              <ellipse cx="78" cy="129.5" rx="16" ry="2.2" fill={activeAccent} opacity="0.2" />
            </g>
          )}

          {/* Listening acoustic wave arcs */}
          {state === 'listening' && (
            <g stroke={meta.accentHex} strokeWidth="1.9" strokeLinecap="round" fill="none">
              <path
                d="M17 58 C10 66 10 80 17 88"
                className={reducedMotion ? '' : 'pod-ear-wave-1'}
                opacity="0.7"
              />
              <path
                d="M9 51 C0 63 0 83 9 95"
                className={reducedMotion ? '' : 'pod-ear-wave-2'}
                opacity="0.45"
              />
              <path
                d="M139 58 C146 66 146 80 139 88"
                className={reducedMotion ? '' : 'pod-ear-wave-1'}
                opacity="0.7"
              />
              <path
                d="M147 51 C156 63 156 83 147 95"
                className={reducedMotion ? '' : 'pod-ear-wave-2'}
                opacity="0.45"
              />
            </g>
          )}

          {/* Crown sensor fin / luminous beacon */}
          <path
            d="M66 24 C69 17 87 17 90 24"
            fill="#172236"
            stroke={activeAccent}
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
          <rect
            x="72"
            y="18.2"
            width="12"
            height="3.2"
            rx="1.6"
            fill={activeAccent}
            opacity={state === 'sleeping' ? '0.32' : '0.96'}
            filter={isCompact ? undefined : `url(#${glowId})`}
          />

          {/* Sculpted aerodynamic side acoustic wing-ears */}
          <g>
            <path
              d="M27 52 C19 52 15 58 15 68 V76 C15 86 20 92 27 92 Z"
              fill="#101829"
              stroke={activeAccent}
              strokeOpacity="0.42"
              strokeWidth="1.25"
            />
            <rect
              x="19.5"
              y="62"
              width="3.2"
              height="20"
              rx="1.6"
              fill={activeAccent}
              opacity={state === 'sleeping' ? '0.26' : '0.92'}
            />
          </g>
          <g>
            <path
              d="M129 52 C137 52 141 58 141 68 V76 C141 86 136 92 129 92 Z"
              fill="#101829"
              stroke={activeAccent}
              strokeOpacity="0.42"
              strokeWidth="1.25"
            />
            <rect
              x="133.3"
              y="62"
              width="3.2"
              height="20"
              rx="1.6"
              fill={activeAccent}
              opacity={state === 'sleeping' ? '0.26' : '0.92'}
            />
          </g>

          {/* Sculpted 3D-inspired obsidian head shell */}
          <path
            d="M78 24 C109 24 130 40 130 69 C130 96 111 112 78 112 C45 112 26 96 26 69 C26 40 47 24 78 24 Z"
            fill={`url(#${shellId})`}
            stroke={`url(#${rimId})`}
            strokeWidth="1.8"
          />

          {/* Subtle metallic top crown highlight */}
          <path
            d="M46 34 C58 27 98 27 110 34"
            stroke="#FFFFFF"
            strokeOpacity="0.18"
            strokeWidth="1.4"
            strokeLinecap="round"
          />

          {/* Inner curved OLED glass dome visor */}
          <path
            d="M78 39 C104 39 119 50 119 71 C119 91 103 102 78 102 C53 102 37 91 37 71 C37 50 52 39 78 39 Z"
            fill={`url(#${visorId})`}
            stroke={activeAccent}
            strokeOpacity={state === 'sleeping' ? '0.2' : '0.38'}
            strokeWidth="1.15"
          />

          {/* Delicate curved specular lens reflection */}
          <path
            d="M50 45 C62 41 94 41 106 45 C110 47 111 52 106 54 C90 60 66 60 50 54 C45 52 46 47 50 45 Z"
            fill={`url(#${domeSheenId})`}
          />

          {/* Subtle left/right bottom bounce light inside visor */}
          <ellipse
            cx="78"
            cy="96"
            rx="24"
            ry="4"
            fill={activeAccent}
            opacity={state === 'sleeping' ? '0.06' : '0.16'}
          />

          {/* Animated Expressive Eyebrows, Eyes & Mouth */}
          <g filter={isCompact ? undefined : `url(#${glowId})`}>
            {/* IDLE — calm warm luminous eyes, relaxed brows, serene smile */}
            {state === 'idle' && (
              <>
                <path
                  d="M51 52 Q59 49 67 51.5"
                  stroke={meta.eyeColor}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  opacity="0.58"
                />
                <path
                  d="M89 51.5 Q97 49 105 52"
                  stroke={meta.eyeColor}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  opacity="0.58"
                />
                <g className={canBlink ? 'pod-eye-blink' : ''}>
                  <g className={canGaze ? 'pod-eye-gaze' : ''}>
                    {/* Left iris */}
                    <rect x="50" y="57" width="19" height="23" rx="9.5" fill={`url(#${eyeGradId})`} />
                    <circle cx="56" cy="63" r="3.4" fill="#FFFFFF" opacity="0.95" />
                    <circle cx="63" cy="72" r="1.5" fill="#E0F2FE" opacity="0.72" />
                    {/* Right iris */}
                    <rect x="87" y="57" width="19" height="23" rx="9.5" fill={`url(#${eyeGradId})`} />
                    <circle cx="93" cy="63" r="3.4" fill="#FFFFFF" opacity="0.95" />
                    <circle cx="100" cy="72" r="1.5" fill="#E0F2FE" opacity="0.72" />
                  </g>
                </g>
                <path
                  d="M69 87 Q78 92 87 87"
                  stroke={meta.eyeColor}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  opacity="0.82"
                />
              </>
            )}

            {/* LISTENING — alert attentive lifted brows, wide luminous cyan eyes */}
            {state === 'listening' && (
              <>
                <path
                  d="M50 49 Q59 45 68 49"
                  stroke={meta.eyeColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity="0.78"
                />
                <path
                  d="M88 49 Q97 45 106 49"
                  stroke={meta.eyeColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity="0.78"
                />
                <g className={canBlink ? 'pod-eye-blink' : ''}>
                  <rect x="48" y="55" width="21" height="25" rx="10.5" fill={`url(#${eyeGradId})`} />
                  <circle cx="58.5" cy="65" r="4.8" fill="#CCFBF1" opacity="0.94" />
                  <circle cx="54.5" cy="60.5" r="2.2" fill="#FFFFFF" opacity="0.96" />
                  <rect x="87" y="55" width="21" height="25" rx="10.5" fill={`url(#${eyeGradId})`} />
                  <circle cx="97.5" cy="65" r="4.8" fill="#CCFBF1" opacity="0.94" />
                  <circle cx="93.5" cy="60.5" r="2.2" fill="#FFFFFF" opacity="0.96" />
                </g>
                <ellipse cx="78" cy="87.5" rx="4.2" ry="3.2" fill="none" stroke={meta.eyeColor} strokeWidth="2.3" />
              </>
            )}

            {/* THINKING — asymmetric curious brows, upward gaze, 3-dot neural pulse */}
            {state === 'thinking' && (
              <>
                <path
                  d="M50 51 Q59 46 67 51"
                  stroke={meta.eyeColor}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  opacity="0.82"
                />
                <path
                  d="M89 53 L105 50"
                  stroke={meta.eyeColor}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  opacity="0.72"
                />
                <g className={canGaze ? 'pod-eye-gaze' : ''}>
                  <rect x="51" y="56" width="18" height="20" rx="9" fill={`url(#${eyeGradId})`} />
                  <circle cx="62" cy="61" r="3" fill="#FFFFFF" opacity="0.94" />
                  <rect x="88" y="58" width="17" height="17" rx="8.5" fill={`url(#${eyeGradId})`} />
                  <circle cx="98" cy="62" r="2.6" fill="#FFFFFF" opacity="0.92" />
                </g>
                <circle cx="68" cy="87" r="2.8" fill={meta.eyeColor} className={reducedMotion ? '' : 'pod-think-dot-1'} />
                <circle cx="78" cy="87" r="2.8" fill={meta.eyeColor} className={reducedMotion ? '' : 'pod-think-dot-2'} />
                <circle cx="88" cy="87" r="2.8" fill={meta.eyeColor} className={reducedMotion ? '' : 'pod-think-dot-3'} />
              </>
            )}

            {/* SPEAKING — bright expressive eyes + 7-bar harmonic OLED waveform mouth */}
            {state === 'speaking' && (
              <>
                <path
                  d="M51 51 Q59 48 67 51"
                  stroke={meta.eyeColor}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  opacity="0.74"
                />
                <path
                  d="M89 51 Q97 48 105 51"
                  stroke={meta.eyeColor}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  opacity="0.74"
                />
                <rect x="50" y="56" width="19" height="21" rx="9.5" fill={`url(#${eyeGradId})`} />
                <circle cx="56" cy="62" r="3.2" fill="#FFFFFF" opacity="0.95" />
                <rect x="87" y="56" width="19" height="21" rx="9.5" fill={`url(#${eyeGradId})`} />
                <circle cx="93" cy="62" r="3.2" fill="#FFFFFF" opacity="0.95" />
                {[
                  { x: 58, h: 6, delay: '0s', weight: 0.44 },
                  { x: 64, h: 11, delay: '0.1s', weight: 0.68 },
                  { x: 70, h: 15, delay: '0.2s', weight: 0.88 },
                  { x: 76, h: 18, delay: '0.3s', weight: 1.0 },
                  { x: 82, h: 15, delay: '0.4s', weight: 0.86 },
                  { x: 88, h: 11, delay: '0.5s', weight: 0.66 },
                  { x: 94, h: 6, delay: '0.6s', weight: 0.42 },
                ].map((bar) => {
                  const hasLiveAmplitude = typeof speechLevel === 'number' && !reducedMotion;
                  const level = hasLiveAmplitude
                    ? Math.min(1, Math.max(0, speechLevel))
                    : 0;
                  const dynamicHeight = hasLiveAmplitude
                    ? 3.4 + (bar.h * 1.15 - 3.4) * Math.min(1, level * bar.weight * 1.35)
                    : bar.h;
                  return (
                    <rect
                      key={bar.x}
                      x={bar.x}
                      y={87 - dynamicHeight / 2}
                      width="3.4"
                      height={dynamicHeight}
                      rx="1.7"
                      fill={meta.eyeColor}
                      className={
                        hasLiveAmplitude || reducedMotion ? '' : 'pod-mouth-bar'
                      }
                      style={
                        hasLiveAmplitude || reducedMotion
                          ? undefined
                          : { animationDelay: bar.delay }
                      }
                    />
                  );
                })}
              </>
            )}

            {/* HAPPY — joyful lifted brows, radiant curved eyes, warm blush, wide grin */}
            {state === 'happy' && (
              <>
                <path
                  d="M49 51 Q59 44 69 51"
                  stroke={meta.eyeColor}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  opacity="0.82"
                />
                <path
                  d="M87 51 Q97 44 107 51"
                  stroke={meta.eyeColor}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  opacity="0.82"
                />
                <path
                  d="M49 71 Q59 53 69 71"
                  stroke={meta.eyeColor}
                  strokeWidth="5.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M87 71 Q97 53 107 71"
                  stroke={meta.eyeColor}
                  strokeWidth="5.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <ellipse cx="48" cy="79" rx="5" ry="2.4" fill="#34D399" opacity="0.34" />
                <ellipse cx="108" cy="79" rx="5" ry="2.4" fill="#34D399" opacity="0.34" />
                <path
                  d="M65 82 Q78 96 91 82"
                  stroke={meta.eyeColor}
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            )}

            {/* ENCOURAGING — warm wink + confident lifted brow + heartening smile */}
            {state === 'encouraging' && (
              <>
                <path
                  d="M49 51 Q59 46 69 51"
                  stroke={meta.eyeColor}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  opacity="0.82"
                />
                <path
                  d="M88 53 Q97 48 106 52"
                  stroke={meta.eyeColor}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  opacity="0.82"
                />
                <g className={canBlink ? 'pod-eye-blink' : ''}>
                  <rect x="50" y="57" width="19" height="22" rx="9.5" fill={`url(#${eyeGradId})`} />
                  <circle cx="56" cy="63" r="3.4" fill="#FFFFFF" opacity="0.95" />
                  <path
                    d="M87 69 Q97 54 107 69"
                    stroke={meta.eyeColor}
                    strokeWidth="5"
                    strokeLinecap="round"
                    fill="none"
                  />
                </g>
                <path
                  d="M67 84 Q78 93 89 84"
                  stroke={meta.eyeColor}
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            )}

            {/* ALERT — focused angled brows, sharp amber-rose attentive eyes, signal cue */}
            {state === 'alert' && (
              <>
                <path
                  d="M49 50 L68 55"
                  stroke={meta.eyeColor}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  opacity="0.88"
                />
                <path
                  d="M107 50 L88 55"
                  stroke={meta.eyeColor}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  opacity="0.88"
                />
                <path d="M50 58 L69 62 L69 73 Q59 79 50 73 Z" fill={`url(#${eyeGradId})`} />
                <path d="M106 58 L87 62 L87 73 Q97 79 106 73 Z" fill={`url(#${eyeGradId})`} />
                <circle cx="59" cy="66.5" r="2.4" fill="#FFFFFF" />
                <circle cx="97" cy="66.5" r="2.4" fill="#FFFFFF" />
                <rect x="75.8" y="81" width="4.4" height="7.5" rx="2.2" fill={meta.eyeColor} />
                <circle cx="78" cy="92.5" r="2.1" fill={meta.eyeColor} />
              </>
            )}

            {/* SLEEPING — relaxed eyebrows, peaceful curved eyelids, serene mouth */}
            {state === 'sleeping' && (
              <>
                <path
                  d="M52 58 Q59 55 66 58"
                  stroke={meta.eyeColor}
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  opacity="0.45"
                />
                <path
                  d="M90 58 Q97 55 104 58"
                  stroke={meta.eyeColor}
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  opacity="0.45"
                />
                <path
                  d="M49 69 Q59 77 69 69"
                  stroke={meta.eyeColor}
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  fill="none"
                  opacity="0.82"
                />
                <path
                  d="M87 69 Q97 77 107 69"
                  stroke={meta.eyeColor}
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  fill="none"
                  opacity="0.82"
                />
                <path
                  d="M72 86 Q78 88.5 84 86"
                  stroke={meta.eyeColor}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.62"
                />
              </>
            )}
          </g>

          {/* Subtle ambient sparkles for Happy / Encouraging */}
          {(state === 'happy' || state === 'encouraging') && !isCompact && (
            <g fill={meta.accentHex}>
              <path
                d="M126 30 L128 35.5 L133.5 37.5 L128 39.5 L126 45 L124 39.5 L118.5 37.5 L124 35.5 Z"
                className={reducedMotion ? '' : 'pod-sparkle-1'}
              />
              <path
                d="M28 35 L29.6 39 L33.6 40.6 L29.6 42.2 L28 46.2 L26.4 42.2 L22.4 40.6 L26.4 39 Z"
                className={reducedMotion ? '' : 'pod-sparkle-2'}
              />
            </g>
          )}

          {/* Floating Zzz for Sleeping */}
          {state === 'sleeping' && (
            <g fill="#A5B4FC" fontFamily="var(--font-display)" fontWeight="700">
              <text
                x="118"
                y="42"
                fontSize={isCompact ? '18' : '14'}
                className={reducedMotion ? '' : 'pod-zzz-1'}
              >
                z
              </text>
              {!isCompact && (
                <text x="130" y="29" fontSize="18" className={reducedMotion ? '' : 'pod-zzz-2'}>
                  Z
                </text>
              )}
            </g>
          )}
        </g>
      </svg>
    </div>
  );
});

export const PodFaceLive: React.FC<Omit<PodFaceProps, 'speechLevel'>> = React.memo((props) => {
  const { speechLevel } = usePodAudioLevels();
  return <PodFace {...props} speechLevel={speechLevel} />;
});
