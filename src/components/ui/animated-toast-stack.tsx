"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export type ToastStatus = "success" | "error" | "info" | "loading" | "neutral";

export type ToastPosition =
  | "top-left"
  | "top-center"
  | "top-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export interface AnimatedToast {
  id: string;
  title: string;
  description?: string;
  status: ToastStatus;
  duration: number;
  createdAt: number;
}

export interface ToastInput {
  id?: string;
  title: string;
  description?: string;
  status?: ToastStatus;
  duration?: number;
}

export interface UseAnimatedToastStackOptions {
  defaultDuration?: number;
  limit?: number;
}

const DEFAULT_DURATION_MS = 3800;

export function useAnimatedToastStack(
  options: UseAnimatedToastStackOptions = {}
) {
  const defaultDuration = options.defaultDuration ?? DEFAULT_DURATION_MS;
  const limit = options.limit ?? 5;

  const [toasts, setToasts] = useState<AnimatedToast[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const remainingRef = useRef<Map<string, number>>(new Map());
  const startedAtRef = useRef<Map<string, number>>(new Map());
  const pausedRef = useRef(false);
  const seqRef = useRef(0);

  const clearTimer = useCallback((id: string) => {
    const t = timersRef.current.get(id);
    if (t !== undefined) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      remainingRef.current.delete(id);
      startedAtRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer]
  );

  const scheduleDismiss = useCallback(
    (id: string, durationMs: number) => {
      clearTimer(id);
      if (durationMs <= 0) {
        remainingRef.current.delete(id);
        return;
      }
      remainingRef.current.set(id, durationMs);
      if (pausedRef.current) return;
      startedAtRef.current.set(id, Date.now());
      const handle = window.setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      timersRef.current.set(id, handle);
    },
    [clearTimer, dismissToast]
  );

  const showToast = useCallback(
    (input: ToastInput): string => {
      const id =
        input.id ?? `cartly-toast-${Date.now()}-${++seqRef.current}`;
      const status: ToastStatus = input.status ?? "neutral";
      const duration =
        input.duration !== undefined
          ? input.duration
          : status === "loading"
            ? 0
            : defaultDuration;

      const nextToast: AnimatedToast = {
        id,
        title: input.title,
        description: input.description,
        status,
        duration,
        createdAt: Date.now(),
      };

      setToasts((prev) => {
        const filtered = prev.filter((t) => t.id !== id);
        const combined = [...filtered, nextToast];
        if (combined.length > limit) {
          const evicted = combined.slice(0, combined.length - limit);
          for (const item of evicted) {
            clearTimer(item.id);
            remainingRef.current.delete(item.id);
            startedAtRef.current.delete(item.id);
          }
          return combined.slice(-limit);
        }
        return combined;
      });

      scheduleDismiss(id, duration);
      return id;
    },
    [clearTimer, defaultDuration, limit, scheduleDismiss]
  );

  const updateToast = useCallback(
    (id: string, patch: Partial<Omit<ToastInput, "id">>) => {
      let nextDuration: number | undefined;
      setToasts((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const status = patch.status ?? item.status;
          const duration =
            patch.duration !== undefined
              ? patch.duration
              : status === "loading"
                ? 0
                : defaultDuration;
          nextDuration = duration;
          return {
            ...item,
            title: patch.title ?? item.title,
            description:
              patch.description !== undefined
                ? patch.description
                : item.description,
            status,
            duration,
          };
        })
      );
      if (nextDuration !== undefined) {
        scheduleDismiss(id, nextDuration);
      }
    },
    [defaultDuration, scheduleDismiss]
  );

  const clearToasts = useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current.clear();
    remainingRef.current.clear();
    startedAtRef.current.clear();
    setToasts([]);
  }, []);

  const pause = useCallback(() => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    const now = Date.now();
    timersRef.current.forEach((handle, id) => {
      window.clearTimeout(handle);
      const started = startedAtRef.current.get(id) ?? now;
      const total = remainingRef.current.get(id) ?? defaultDuration;
      const left = Math.max(400, total - (now - started));
      remainingRef.current.set(id, left);
    });
    timersRef.current.clear();
  }, [defaultDuration]);

  const resume = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    remainingRef.current.forEach((left, id) => {
      if (left <= 0) return;
      startedAtRef.current.set(id, Date.now());
      const handle = window.setTimeout(() => {
        dismissToast(id);
      }, left);
      timersRef.current.set(id, handle);
    });
  }, [dismissToast]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((handle) => window.clearTimeout(handle));
      timers.clear();
    };
  }, []);

  return {
    toasts,
    showToast,
    updateToast,
    dismissToast,
    clearToasts,
    pause,
    resume,
  };
}

const POSITION_CLASS: Record<ToastPosition, string> = {
  "top-left": "left-4 top-4 items-start",
  "top-center": "left-1/2 top-4 -translate-x-1/2 items-center",
  "top-right": "right-4 top-4 items-end",
  "bottom-left": "bottom-5 left-4 items-start",
  "bottom-center": "bottom-5 left-1/2 -translate-x-1/2 items-center",
  "bottom-right": "bottom-5 right-4 items-end",
};

function ToastStatusIcon({ status }: { status: ToastStatus }): ReactNode {
  if (status === "success") {
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-400">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-3.5"
          aria-hidden="true"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-danger-bg text-danger">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-3.5"
          aria-hidden="true"
        >
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </span>
    );
  }
  if (status === "loading") {
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-container text-accent-text">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          className="size-3.5 animate-spin"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 1 1-6.219-8.56" />
        </svg>
      </span>
    );
  }
  if (status === "info") {
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-container text-accent-text">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-3.5"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4" />
          <path d="M12 8h.01" />
        </svg>
      </span>
    );
  }
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-muted">
      <span className="size-2 rounded-full bg-accent" />
    </span>
  );
}

/**
 * BeUI-inspired Animated Toast Stack:
 * Renders toasts inside a single morphing island that springs smoothly
 * between a single toast card and an expanded list on hover/focus/tap.
 */
export function AnimatedToastStack({
  toasts,
  onDismiss,
  position = "bottom-right",
  maxVisible = 4,
  onPause,
  onResume,
}: {
  toasts: AnimatedToast[];
  onDismiss?: (id: string) => void;
  position?: ToastPosition;
  maxVisible?: number;
  onPause?: () => void;
  onResume?: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const collapseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current);
      }
    };
  }, []);

  const visible = toasts.slice(-maxVisible);
  const latest = visible[visible.length - 1];
  const extraCount = Math.max(0, visible.length - 1);

  useEffect(() => {
    if (visible.length <= 1) {
      setExpanded(false);
    }
  }, [visible.length]);

  const handleOpenIsland = () => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (visible.length > 1) setExpanded(true);
    onPause?.();
  };

  const handleCloseIsland = () => {
    collapseTimerRef.current = window.setTimeout(() => {
      setExpanded(false);
      onResume?.();
    }, 120);
  };

  if (!mounted || visible.length === 0) return null;

  const displayed = expanded ? [...visible].reverse() : latest ? [latest] : [];

  return createPortal(
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      onMouseEnter={handleOpenIsland}
      onMouseLeave={handleCloseIsland}
      onFocus={handleOpenIsland}
      onBlur={handleCloseIsland}
      className={cn(
        "pointer-events-none fixed z-[9999] flex flex-col gap-2",
        POSITION_CLASS[position]
      )}
    >
      <div
        className={cn(
          "pointer-events-auto w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[20px] border border-line bg-surface/95 shadow-[0_22px_50px_-14px_rgba(0,0,0,0.55)] backdrop-blur-md transition-[transform,opacity,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        )}
      >
        <div className="flex flex-col divide-y divide-line/80">
          {displayed.map((toast) => (
            <div
              key={toast.id}
              className="flex items-start gap-3 px-3.5 py-3 transition-[transform,opacity,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            >
              <div className="mt-0.5">
                <ToastStatusIcon status={toast.status} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold leading-snug text-fg">
                  {toast.title}
                </p>
                {toast.description ? (
                  <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                    {toast.description}
                  </p>
                ) : null}
              </div>
              {onDismiss ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDismiss(toast.id);
                  }}
                  aria-label="Dismiss notification"
                  className="grid size-6 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-3.5"
                    aria-hidden="true"
                  >
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                </button>
              ) : null}
            </div>
          ))}
        </div>

        {!expanded && extraCount > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="flex w-full items-center justify-between border-t border-line/80 bg-surface-2/60 px-3.5 py-1.5 text-[11px] font-semibold text-muted transition-colors hover:text-fg"
          >
            <span>+{extraCount} more {extraCount === 1 ? "notification" : "notifications"}</span>
            <span>Expand</span>
          </button>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
