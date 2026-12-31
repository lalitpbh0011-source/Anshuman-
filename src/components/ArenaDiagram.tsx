import React from 'react';
import type { ArenaDiagramSpec } from '../types/study';

interface ArenaDiagramProps {
  spec: ArenaDiagramSpec;
}

/** High-contrast crisp vector diagrams for CBSE Math, Physics & Social Science problems */
export const ArenaDiagram: React.FC<ArenaDiagramProps> = ({ spec }) => {
  const { kind, labels, caption } = spec;

  return (
    <figure className="surface-subtle overflow-hidden p-4">
      <div className="flex items-center justify-center">
        {kind === 'trig_elevation' && (
          <svg viewBox="0 0 320 180" className="h-40 w-full max-w-[340px]" role="img" aria-label={caption}>
            <line x1="36" y1="145" x2="280" y2="145" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="250" y1="145" x2="250" y2="30" stroke="#315EEA" strokeWidth="3.5" strokeLinecap="round" />
            <line x1="65" y1="145" x2="250" y2="30" stroke="#8051C9" strokeWidth="2" strokeDasharray="5 4" />
            <rect x="238" y="133" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-zinc-400" />
            <path d="M 102 145 A 36 36 0 0 0 96 126" fill="none" stroke="#D97716" strokeWidth="2" />
            <text x="58" y="162" fontSize="11" fontWeight="600" fill="currentColor" className="text-zinc-500">P</text>
            <text x="247" y="162" fontSize="11" fontWeight="600" fill="currentColor" className="text-zinc-500">B</text>
            <text x="247" y="22" fontSize="11" fontWeight="600" fill="currentColor" className="text-zinc-500">A</text>
            <text x="108" y="136" fontSize="11" fontWeight="700" fill="#D97716">{labels.angle || 'θ'}</text>
            <text x="142" y="164" fontSize="11" fontWeight="600" fill="currentColor" className="text-zinc-600 dark:text-zinc-300">{labels.base || 'Base'}</text>
            <text x="258" y="92" fontSize="11" fontWeight="700" fill="#315EEA">{labels.height || 'h'}</text>
          </svg>
        )}

        {kind === 'circle_tangent' && (
          <svg viewBox="0 0 320 180" className="h-40 w-full max-w-[340px]" role="img" aria-label={caption}>
            <circle cx="110" cy="92" r="54" fill="rgba(49,94,234,0.08)" stroke="#315EEA" strokeWidth="2.2" />
            <circle cx="110" cy="92" r="3" fill="#315EEA" />
            <line x1="110" y1="92" x2="147" y2="53" stroke="#159653" strokeWidth="2.2" />
            <line x1="147" y1="53" x2="262" y2="92" stroke="#D97716" strokeWidth="2.2" />
            <line x1="110" y1="92" x2="262" y2="92" stroke="#8051C9" strokeWidth="2" strokeDasharray="5 4" />
            <circle cx="147" cy="53" r="3" fill="#159653" />
            <circle cx="262" cy="92" r="3" fill="#D97716" />
            <text x="96" y="106" fontSize="11" fontWeight="700" fill="#315EEA">O</text>
            <text x="145" y="42" fontSize="11" fontWeight="700" fill="#159653">T (90°)</text>
            <text x="268" y="96" fontSize="11" fontWeight="700" fill="#D97716">P</text>
            <text x="115" y="70" fontSize="10" fontWeight="600" fill="#159653">{labels.r || 'r'}</text>
            <text x="196" y="64" fontSize="10" fontWeight="600" fill="#D97716">{labels.pt || 'PT'}</text>
            <text x="172" y="110" fontSize="10" fontWeight="600" fill="#8051C9">{labels.op || 'OP'}</text>
          </svg>
        )}

        {kind === 'concave_mirror' && (
          <svg viewBox="0 0 340 165" className="h-36 w-full max-w-[360px]" role="img" aria-label={caption}>
            <line x1="20" y1="86" x2="310" y2="86" stroke="currentColor" strokeWidth="1.4" className="text-zinc-400" />
            <path d="M 275 24 Q 305 86 275 148" fill="none" stroke="#078C99" strokeWidth="3.5" />
            {/* C, F, P points */}
            <circle cx="120" cy="86" r="3" fill="#8051C9" />
            <circle cx="205" cy="86" r="3" fill="#D97716" />
            <circle cx="290" cy="86" r="3" fill="#078C99" />
            {/* Object & inverted image at C */}
            <line x1="120" y1="86" x2="120" y2="44" stroke="#315EEA" strokeWidth="2.5" />
            <polygon points="120,40 115,49 125,49" fill="#315EEA" />
            <line x1="120" y1="86" x2="120" y2="128" stroke="#159653" strokeWidth="2.5" />
            <polygon points="120,132 115,123 125,123" fill="#159653" />
            {/* Principal rays */}
            <line x1="120" y1="44" x2="281" y2="44" stroke="#315EEA" strokeWidth="1.3" strokeDasharray="4 3" />
            <line x1="281" y1="44" x2="120" y2="128" stroke="#315EEA" strokeWidth="1.3" />
            <text x="108" y="34" fontSize="10" fontWeight="600" fill="#315EEA">Object</text>
            <text x="106" y="148" fontSize="10" fontWeight="600" fill="#159653">Image (C)</text>
            <text x="198" y="102" fontSize="10" fontWeight="700" fill="#D97716">F</text>
            <text x="295" y="102" fontSize="10" fontWeight="700" fill="#078C99">P</text>
            <text x="18" y="20" fontSize="10" fill="currentColor" className="text-zinc-500">{labels.f}</text>
            <text x="145" y="20" fontSize="10" fill="currentColor" className="text-zinc-500">{labels.u}</text>
          </svg>
        )}

        {kind === 'series_parallel_circuit' && (
          <svg viewBox="0 0 340 165" className="h-36 w-full max-w-[360px]" role="img" aria-label={caption}>
            {/* Outer loop */}
            <line x1="40" y1="55" x2="90" y2="55" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="185" y1="55" x2="220" y2="55" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="275" y1="55" x2="300" y2="55" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="300" y1="55" x2="300" y2="132" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="300" y1="132" x2="40" y2="132" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="40" y1="132" x2="40" y2="55" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            {/* Parallel branch */}
            <line x1="90" y1="30" x2="90" y2="80" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="185" y1="30" x2="185" y2="80" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="90" y1="30" x2="115" y2="30" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="160" y1="30" x2="185" y2="30" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="90" y1="80" x2="115" y2="80" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            <line x1="160" y1="80" x2="185" y2="80" stroke="currentColor" strokeWidth="2" className="text-zinc-400" />
            {/* Resistors */}
            <rect x="115" y="20" width="45" height="20" rx="4" fill="rgba(49,94,234,0.16)" stroke="#315EEA" strokeWidth="1.8" />
            <rect x="115" y="70" width="45" height="20" rx="4" fill="rgba(128,81,201,0.16)" stroke="#8051C9" strokeWidth="1.8" />
            <rect x="220" y="45" width="55" height="20" rx="4" fill="rgba(21,150,83,0.16)" stroke="#159653" strokeWidth="1.8" />
            <text x="126" y="34" fontSize="10" fontWeight="700" fill="#315EEA">{labels.r1 || 'R₁'}</text>
            <text x="126" y="84" fontSize="10" fontWeight="700" fill="#8051C9">{labels.r2 || 'R₂'}</text>
            <text x="236" y="59" fontSize="10" fontWeight="700" fill="#159653">{labels.r3 || 'R₃'}</text>
            {/* Battery pill */}
            <rect x="145" y="121" width="52" height="22" rx="6" fill="rgba(217,119,6,0.16)" stroke="#D97716" strokeWidth="1.6" />
            <text x="157" y="136" fontSize="10" fontWeight="700" fill="#D97716">{labels.v || '12 V'}</text>
          </svg>
        )}

        {kind === 'sst_timeline' && (
          <svg viewBox="0 0 380 120" className="h-28 w-full max-w-[420px]" role="img" aria-label={caption}>
            <line x1="28" y1="58" x2="352" y2="58" stroke="#D97716" strokeWidth="2.5" />
            {['t1', 't2', 't3', 't4'].map((key, idx) => {
              const raw = labels[key] || '';
              const [year, label] = raw.split('|');
              const cx = 48 + idx * 94;
              return (
                <g key={key}>
                  <circle cx={cx} cy="58" r="6" fill="#D97716" />
                  <text x={cx} y="40" textAnchor="middle" fontSize="12" fontWeight="700" fill="#D97716">
                    {year}
                  </text>
                  <text x={cx} y="82" textAnchor="middle" fontSize="9.5" fill="currentColor" className="text-zinc-600 dark:text-zinc-300">
                    {label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <figcaption className="mt-2 text-center text-[11px] text-zinc-500 dark:text-zinc-400">
        {caption}
      </figcaption>
    </figure>
  );
};
