import React from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  FileQuestion,
  FileText,
  LayoutDashboard,
  NotebookPen,
  Timer,
} from 'lucide-react';
import type { NavRoute } from '../../types/study';
import { POD_QUICK_ACTIONS } from './PodAnimation';
import { POD_CLASSES } from './PodStyles';

const ROUTE_ICONS: Partial<
  Record<NavRoute, React.ComponentType<{ className?: string; strokeWidth?: number }>>
> = {
  dashboard: LayoutDashboard,
  focus: Timer,
  planner: CalendarCheck,
  subjects: BookOpen,
  revisions: CalendarClock,
  questions: FileQuestion,
  notebooks: NotebookPen,
  mock_tests: ClipboardCheck,
  knowledge: FileText,
};

interface PodQuickActionsProps {
  currentRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  onActionTriggered?: () => void;
}

export const PodQuickActions: React.FC<PodQuickActionsProps> = ({
  currentRoute,
  onNavigate,
  onActionTriggered,
}) => {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Verified Study Shortcuts
        </p>
        <span className="text-[10.5px] text-zinc-500">9 modules</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {POD_QUICK_ACTIONS.map((action) => {
          const Icon = ROUTE_ICONS[action.route] ?? LayoutDashboard;
          const active = currentRoute === action.route;

          return (
            <button
              key={action.route}
              type="button"
              onClick={() => {
                onNavigate(action.route);
                onActionTriggered?.();
              }}
              aria-current={active ? 'page' : undefined}
              className={`${POD_CLASSES.actionCard} ${
                active ? 'border-sky-400/45 bg-sky-500/12' : ''
              }`}
            >
              <span
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{
                  backgroundColor: `${action.accentHex}22`,
                  color: action.accentHex,
                }}
              >
                <Icon className="h-4 w-4" strokeWidth={1.85} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-zinc-100">
                  {action.label}
                </span>
                <span className="block truncate text-[10.5px] text-zinc-400">
                  {active ? 'Current page' : action.shortDesc}
                </span>
              </span>
              <ArrowUpRight
                className="h-3.5 w-3.5 shrink-0 text-zinc-500 opacity-0 transition-opacity group-hover:opacity-100"
                strokeWidth={1.8}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};
