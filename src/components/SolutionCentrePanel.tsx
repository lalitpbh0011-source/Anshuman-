import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Lightbulb,
  ListChecks,
  Scale,
  Sigma,
  Sparkles,
} from 'lucide-react';
import type { ArenaQuestion } from '../types/study';

interface SolutionCentrePanelProps {
  question: ArenaQuestion;
}

/** Complete Solution Centre displaying verified answer, steps, formulas, mistakes, alt methods & rubric */
export const SolutionCentrePanel: React.FC<SolutionCentrePanelProps> = ({ question }) => {
  return (
    <div className="surface-subtle space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/70 pb-3 dark:border-white/[0.08]">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4.5 w-4.5 text-[#159653]" strokeWidth={1.9} />
          <h4 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-50">
            Solution Centre
          </h4>
        </div>
        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
          {question.verifiedKey ? 'Verified Key' : 'Model Checklist — Self Evaluate'}
          <span aria-hidden="true"> · </span>
          {question.marks} {question.marks === 1 ? 'mark' : 'marks'}
        </span>
      </div>

      {/* Final Answer */}
      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] p-3.5">
        <p className="text-[11px] font-semibold text-[#159653]">Correct / Model Answer</p>
        <p className="mt-1 text-sm font-medium leading-relaxed text-zinc-900 dark:text-zinc-50">
          {question.answer}
        </p>
      </div>

      {/* Key Formula */}
      {question.formula && (
        <div className="rounded-xl border border-[#315EEA]/25 bg-[#315EEA]/[0.07] p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#315EEA]">
            <Sigma className="h-3.5 w-3.5" strokeWidth={1.85} />
            Key Formula / Equation
          </p>
          <p className="mt-1 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
            {question.formula}
          </p>
        </div>
      )}

      {/* Step-by-step explanation */}
      {question.steps && question.steps.length > 0 && (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <ListChecks className="h-3.5 w-3.5 text-[#078C99]" strokeWidth={1.85} />
            Step-by-Step Explanation
          </p>
          <ol className="space-y-1.5 pl-4 text-xs leading-relaxed text-zinc-700 list-decimal dark:text-zinc-300">
            {question.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>
      )}

      {/* Concept Explanation */}
      {question.conceptExplanation && (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <BookOpen className="h-3.5 w-3.5 text-[#8051C9]" strokeWidth={1.85} />
            Core Concept
          </p>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {question.conceptExplanation}
          </p>
        </div>
      )}

      {/* Alternative Method */}
      {question.alternativeMethod && (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <Sparkles className="h-3.5 w-3.5 text-[#078C99]" strokeWidth={1.85} />
            Alternative Method
          </p>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {question.alternativeMethod}
          </p>
        </div>
      )}

      {/* Important Points */}
      {question.importantPoints && question.importantPoints.length > 0 && (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <Lightbulb className="h-3.5 w-3.5 text-[#D97716]" strokeWidth={1.85} />
            Important Points
          </p>
          <ul className="space-y-1 pl-4 text-xs text-zinc-600 list-disc dark:text-zinc-300">
            {question.importantPoints.map((pt, i) => (
              <li key={i}>{pt}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Common Mistakes */}
      {question.commonMistakes && question.commonMistakes.length > 0 && (
        <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.06] p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-500">
            <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.85} />
            Common Mistakes to Avoid
          </p>
          <ul className="mt-1 space-y-0.5 pl-4 text-xs text-zinc-700 list-disc dark:text-zinc-300">
            {question.commonMistakes.map((cm, i) => (
              <li key={i}>{cm}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Marking Scheme Breakdown */}
      {question.markingScheme && question.markingScheme.length > 0 && (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <Scale className="h-3.5 w-3.5 text-[#315EEA]" strokeWidth={1.85} />
            Suggested Marking Breakdown
          </p>
          <div className="divide-y divide-zinc-200/70 rounded-xl border border-zinc-200/70 bg-white/60 dark:divide-white/[0.06] dark:border-white/[0.08] dark:bg-white/[0.02]">
            {question.markingScheme.map((row, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                <span className="text-zinc-700 dark:text-zinc-300">{row.point}</span>
                <span className="shrink-0 font-mono font-semibold text-[#315EEA] tabular-nums">
                  {row.marks} {row.marks === 1 ? 'mark' : 'marks'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
