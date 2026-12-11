"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export interface MotionTabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  disabled?: boolean;
}

export interface MotionTabsProps<T extends string = string> {
  tabs: readonly MotionTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  variant?: "pill" | "segment" | "underline";
  size?: "sm" | "md";
  fullWidth?: boolean;
  className?: string;
}

/**
 * BeUI-inspired Motion Tabs with a springy sliding indicator measured via
 * ResizeObserver. Uses Cartly's high-contrast accent pill (`bg-accent
 * text-accent-ink`) so active tabs stand out unmistakably in Dark & Light modes.
 */
export function MotionTabs<T extends string = string>({
  tabs,
  value,
  onChange,
  ariaLabel,
  variant = "pill",
  size = "md",
  fullWidth = false,
  className = "",
}: MotionTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
  }>({ left: 0, top: 0, width: 0, height: 0, ready: false });

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeEl = tabRefs.current[value];
    if (!container || !activeEl) return;

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();

    setIndicator({
      left: activeRect.left - containerRect.left,
      top: activeRect.top - containerRect.top,
      width: activeRect.width,
      height: activeRect.height,
      ready: true,
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
  }, [measure, tabs]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const ro = new ResizeObserver(() => {
      measure();
    });
    ro.observe(container);
    for (const tab of tabs) {
      const el = tabRefs.current[tab.id];
      if (el) ro.observe(el);
    }

    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, tabs]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabledIndices = tabs
      .map((t, i) => (t.disabled ? -1 : i))
      .filter((i) => i >= 0);
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(index);
    let nextIndex: number | null = null;

    if (e.key === "ArrowRight") {
      nextIndex = enabledIndices[(currentPos + 1) % enabledIndices.length];
    } else if (e.key === "ArrowLeft") {
      nextIndex =
        enabledIndices[
          (currentPos - 1 + enabledIndices.length) % enabledIndices.length
        ];
    } else if (e.key === "Home") {
      nextIndex = enabledIndices[0];
    } else if (e.key === "End") {
      nextIndex = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const target = tabs[nextIndex];
      if (target) {
        onChange(target.id);
        tabRefs.current[target.id]?.focus();
      }
    }
  };

  const containerClasses =
    variant === "underline"
      ? `relative inline-flex items-center gap-1 border-b border-line ${fullWidth ? "flex w-full" : ""}`
      : variant === "segment"
        ? `relative inline-flex items-center rounded-xl border border-line bg-surface-2/80 p-1 ${fullWidth ? "flex w-full" : ""}`
        : `relative inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-line bg-surface-2/70 p-1 ${fullWidth ? "flex w-full" : ""}`;

  const paddingClasses =
    size === "sm"
      ? "px-2.5 py-1 text-[12px]"
      : variant === "segment"
        ? "px-3.5 py-2 text-[13px]"
        : "px-3.5 py-1.5 text-[13px]";

  const radiusClasses =
    variant === "underline"
      ? "rounded-t-lg"
      : variant === "segment"
        ? "rounded-[9px]"
        : "rounded-[8px]";

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`${containerClasses} ${className}`}
    >
      {/* Springy sliding active indicator */}
      {indicator.ready ? (
        <span
          aria-hidden="true"
          className={
            variant === "underline"
              ? "pointer-events-none absolute bottom-0 h-[2.5px] rounded-full bg-accent transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              : `pointer-events-none absolute left-0 top-0 ${radiusClasses} bg-accent shadow-sm transition-[transform,width,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none`
          }
          style={
            variant === "underline"
              ? {
                  transform: `translate3d(${indicator.left}px, 0, 0)`,
                  width: `${indicator.width}px`,
                }
              : {
                  transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
                  width: `${indicator.width}px`,
                  height: `${indicator.height}px`,
                }
          }
        />
      ) : null}

      {tabs.map((tab, idx) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative z-10 inline-flex items-center justify-center whitespace-nowrap font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50 ${paddingClasses} ${radiusClasses} ${
              fullWidth ? "flex-1" : ""
            } ${
              variant === "underline"
                ? active
                  ? "text-accent-text"
                  : "text-muted hover:text-fg"
                : active
                  ? "text-accent-ink"
                  : "text-muted hover:text-fg"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
