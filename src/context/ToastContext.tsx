import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  tone: ToastTone;
  durationMs: number;
}

interface ToastContextValue {
  notify: (input: {
    title: string;
    message?: string;
    tone?: ToastTone;
    durationMs?: number;
  }) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_STYLES: Record<
  ToastTone,
  { accent: string; iconBg: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }
> = {
  success: {
    accent: '#159653',
    iconBg: 'rgba(21, 150, 83, 0.16)',
    Icon: CheckCircle2,
  },
  info: {
    accent: '#315EEA',
    iconBg: 'rgba(49, 94, 234, 0.16)',
    Icon: Info,
  },
  warning: {
    accent: '#D97716',
    iconBg: 'rgba(217, 119, 22, 0.16)',
    Icon: AlertCircle,
  },
  error: {
    accent: '#DC2626',
    iconBg: 'rgba(220, 38, 38, 0.16)',
    Icon: AlertCircle,
  },
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (input: { title: string; message?: string; tone?: ToastTone; durationMs?: number }) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = input.durationMs ?? 4200;
      const item: ToastItem = {
        id,
        title: input.title,
        message: input.message,
        tone: input.tone ?? 'info',
        durationMs,
      };
      setToasts((prev) => [...prev.slice(-3), item]);
      const t = window.setTimeout(() => dismiss(id), durationMs);
      timersRef.current.set(id, t);
    },
    [dismiss]
  );

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ notify, dismiss }}>
      {children}
      {toasts.length > 0 && (
        <div
          className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
          aria-live="polite"
          aria-atomic="false"
        >
          {toasts.map((toast) => {
            const style = TONE_STYLES[toast.tone];
            const Icon = style.Icon;
            return (
              <div
                key={toast.id}
                className="toast-enter surface-card pointer-events-auto relative overflow-hidden"
                role="status"
              >
                <div
                  className="absolute inset-y-0 left-0 w-1"
                  style={{ backgroundColor: style.accent }}
                />
                <div className="flex items-start gap-3 py-3 pl-4 pr-3">
                  <span
                    className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: style.iconBg, color: style.accent }}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                      {toast.title}
                    </p>
                    {toast.message && (
                      <p className="mt-0.5 text-[11px] leading-snug text-zinc-600 dark:text-zinc-300">
                        {toast.message}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => dismiss(toast.id)}
                    aria-label="Dismiss notification"
                    className="btn-press rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
                <div className="h-0.5 w-full bg-zinc-200/50 dark:bg-white/[0.06]">
                  <div
                    className="toast-progress h-full"
                    style={{
                      backgroundColor: style.accent,
                      animationDuration: `${toast.durationMs}ms`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      notify: () => {},
      dismiss: () => {},
    };
  }
  return ctx;
}
