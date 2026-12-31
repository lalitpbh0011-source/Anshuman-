import React from 'react';
import {
  BookOpen,
  BookOpenText,
  Calculator,
  FlaskConical,
  Globe,
  Languages,
  Laptop,
} from 'lucide-react';
import type { Subject } from '../types/study';

export const SUBJECT_COLOR_PALETTE = {
  math: '#315EEA',
  science: '#159653',
  sst: '#D97716',
  english: '#C13D7C',
  hindi: '#8051C9',
  it: '#078C99',
} as const;

export const SUBJECT_COLOR_OPTIONS = [
  { label: 'Mathematics Blue', hex: '#315EEA' },
  { label: 'Science Green', hex: '#159653' },
  { label: 'Social Science Orange', hex: '#D97716' },
  { label: 'English Pink', hex: '#C13D7C' },
  { label: 'Hindi Purple', hex: '#8051C9' },
  { label: 'IT Teal', hex: '#078C99' },
  { label: 'Slate Indigo', hex: '#4F46E5' },
  { label: 'Crimson Red', hex: '#DC2626' },
];

export type SubjectKey = 'math' | 'science' | 'sst' | 'english' | 'hindi' | 'it' | 'other';

export function resolveSubjectKey(subject?: Partial<Subject> | string | null): SubjectKey {
  const token =
    typeof subject === 'string'
      ? subject.toLowerCase()
      : `${subject?.id ?? ''} ${subject?.code ?? ''} ${subject?.shortName ?? ''} ${subject?.name ?? ''}`.toLowerCase();

  if (token.includes('math') || token.includes('041')) return 'math';
  if (token.includes('science') && !token.includes('social')) return 'science';
  if (token.includes('086')) return 'science';
  if (token.includes('social') || token.includes('sst') || token.includes('087')) return 'sst';
  if (token.includes('english') || token.includes('184')) return 'english';
  if (token.includes('hindi') || token.includes('002')) return 'hindi';
  if (token.includes('402') || token.includes('information technology') || /\bit\b/.test(token)) {
    return 'it';
  }
  return 'other';
}

export function getSubjectColor(subject?: Partial<Subject> | null, fallbackId?: string): string {
  const key = resolveSubjectKey(subject ?? fallbackId);
  if (key !== 'other') return SUBJECT_COLOR_PALETTE[key];
  return subject?.color || '#4F46E5';
}

export function getSubjectIconComponent(
  subject?: Partial<Subject> | string | null
): React.ComponentType<{ className?: string; strokeWidth?: number }> {
  const key = resolveSubjectKey(subject);
  switch (key) {
    case 'math':
      return Calculator;
    case 'science':
      return FlaskConical;
    case 'sst':
      return Globe;
    case 'english':
      return BookOpenText;
    case 'hindi':
      return Languages;
    case 'it':
      return Laptop;
    default:
      return BookOpen;
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length !== 6) return `rgba(49, 94, 234, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((v) => !Number.isFinite(v))) return `rgba(49, 94, 234, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface SubjectIconBadgeProps {
  subject?: Partial<Subject> | null;
  fallbackLabel?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const SubjectIconTile: React.FC<SubjectIconBadgeProps> = ({
  subject,
  fallbackLabel,
  size = 'md',
}) => {
  const color = getSubjectColor(subject, fallbackLabel);
  const Icon = getSubjectIconComponent(subject ?? fallbackLabel);
  const dims =
    size === 'sm' ? 'h-7 w-7 rounded-lg' : size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-9 w-9 rounded-xl';
  const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center shadow-xs ${dims}`}
      style={{
        backgroundColor: hexToRgba(color, 0.14),
        color,
        border: `1px solid ${hexToRgba(color, 0.3)}`,
      }}
      aria-hidden="true"
    >
      <Icon className={iconSize} strokeWidth={1.75} />
    </span>
  );
};

interface StatusIndicatorProps {
  label: string;
  tone: 'blue' | 'green' | 'amber' | 'rose' | 'purple' | 'teal' | 'pink' | 'neutral';
}

const TONE_MAP: Record<StatusIndicatorProps['tone'], { bg: string; text: string; border: string }> = {
  blue: { bg: 'rgba(49,94,234,0.14)', text: '#315EEA', border: 'rgba(49,94,234,0.32)' },
  green: { bg: 'rgba(21,150,83,0.14)', text: '#159653', border: 'rgba(21,150,83,0.32)' },
  amber: { bg: 'rgba(217,119,22,0.14)', text: '#D97716', border: 'rgba(217,119,22,0.32)' },
  rose: { bg: 'rgba(220,38,38,0.14)', text: '#DC2626', border: 'rgba(220,38,38,0.32)' },
  purple: { bg: 'rgba(128,81,201,0.14)', text: '#8051C9', border: 'rgba(128,81,201,0.32)' },
  teal: { bg: 'rgba(7,140,153,0.14)', text: '#078C99', border: 'rgba(7,140,153,0.32)' },
  pink: { bg: 'rgba(193,61,124,0.14)', text: '#C13D7C', border: 'rgba(193,61,124,0.32)' },
  neutral: { bg: 'rgba(100,116,139,0.12)', text: '#64748b', border: 'rgba(100,116,139,0.28)' },
};

export const StatusLabel: React.FC<StatusIndicatorProps> = ({ label, tone }) => {
  const s = TONE_MAP[tone];
  return (
    <span
      className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap"
      style={{ backgroundColor: s.bg, color: s.text, border: `1px solid ${s.border}` }}
    >
      {label}
    </span>
  );
};
