/**
 * Scoped class-name tokens for STUDY BUDDY 2.0 (Phase 1.5 AI Digital Pod).
 * Animation keyframes and reduced-motion overrides live in src/index.css.
 */
export const POD_CLASSES = {
  triggerButton:
    'btn-press group relative flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-[#080d18]/92 shadow-[0_16px_40px_-10px_rgba(0,0,0,0.82)] backdrop-blur-2xl transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-400/50 hover:shadow-[0_20px_44px_-12px_rgba(34,211,238,0.34)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 sm:h-16 sm:w-16',
  panelAssistant:
    'pod-panel-enter fixed inset-x-3 bottom-3 z-40 flex max-h-[min(78vh,560px)] flex-col overflow-hidden rounded-[26px] border border-white/12 bg-[#070b14]/95 text-zinc-100 shadow-[0_28px_72px_-16px_rgba(0,0,0,0.9)] backdrop-blur-2xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[344px]',
  panelExpanded:
    'pod-panel-enter fixed inset-x-3 bottom-3 z-40 flex max-h-[min(86vh,700px)] flex-col overflow-hidden rounded-[28px] border border-white/14 bg-[#070b14]/96 text-zinc-100 shadow-[0_32px_84px_-16px_rgba(0,0,0,0.92)] backdrop-blur-2xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[452px]',
  headerBar:
    'flex items-center justify-between gap-2 border-b border-white/[0.08] bg-white/[0.025] px-4 py-2.5',
  stageCard:
    'relative flex flex-col items-center justify-center overflow-hidden border-b border-white/[0.07] px-4 py-2.5',
  iconBtn:
    'btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-zinc-400 transition-colors hover:border-white/10 hover:bg-white/[0.08] hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-cyan-400',
  disabledFutureBtn:
    'inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-500 cursor-not-allowed opacity-80',
  chatInput:
    'w-full rounded-xl border border-white/12 bg-white/[0.045] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-cyan-400/60 focus:bg-white/[0.07] focus:outline-none focus:ring-2 focus:ring-cyan-400/20',
  actionCard:
    'btn-press group flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-2 text-left transition-all hover:border-white/18 hover:bg-white/[0.07] focus-visible:outline-2 focus-visible:outline-cyan-400',
} as const;
