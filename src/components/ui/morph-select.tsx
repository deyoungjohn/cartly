"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface MorphSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  badge?: string;
  disabled?: boolean;
}

export interface MorphSelectProps<T extends string = string> {
  label?: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<MorphSelectOption<T>>;
  className?: string;
  disabled?: boolean;
  id?: string;
}

/**
 * BeUI-inspired Morph Select:
 * Trigger pill morphs smoothly into an elevated option panel with spring easing,
 * gliding highlight, checkmark indicator, viewport-aware upward/downward placement,
 * and full keyboard navigation.
 */
export function MorphSelect<T extends string = string>({
  label,
  value,
  onChange,
  options,
  className,
  disabled = false,
  id,
}: MorphSelectProps<T>) {
  const [open, setOpen] = React.useState(false);
  const [openUpward, setOpenUpward] = React.useState(false);
  const [activeIdx, setActiveIdx] = React.useState(() =>
    Math.max(0, options.findIndex((o) => o.value === value))
  );
  const rootRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const generatedId = React.useId();
  const controlId = id ?? generatedId;

  const selected = options.find((o) => o.value === value) ?? options[0];

  React.useEffect(() => {
    const idx = options.findIndex((o) => o.value === value);
    if (idx >= 0) setActiveIdx(idx);
  }, [options, value]);

  const updatePlacement = React.useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const estimatedHeight =
      panelRef.current?.offsetHeight || Math.min(options.length * 56 + 16, 280);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const shouldFlipUp =
      spaceBelow < estimatedHeight + 12 && spaceAbove > spaceBelow;
    setOpenUpward(shouldFlipUp);
  }, [options.length]);

  React.useLayoutEffect(() => {
    if (!open) return;
    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    window.addEventListener("scroll", updatePlacement, true);
    return () => {
      window.removeEventListener("resize", updatePlacement);
      window.removeEventListener("scroll", updatePlacement, true);
    };
  }, [open, updatePlacement]);

  React.useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (i + step) % options.length;
            if (!options[next]?.disabled) return next;
          }
          return i;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (i - step + options.length) % options.length;
            if (!options[next]?.disabled) return next;
          }
          return i;
        });
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const opt = options[activeIdx];
        if (opt && !opt.disabled) {
          onChange(opt.value);
          setOpen(false);
        }
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [activeIdx, onChange, open, options]);

  return (
    <div ref={rootRef} className={cn("relative w-full", className)}>
      {label ? (
        <span className="pointer-events-none absolute left-2.5 top-0 z-20 -translate-y-1/2 rounded bg-surface px-1.5 text-[10px] font-medium text-muted">
          {label}
        </span>
      ) : null}

      {/* Trigger surface that morphs into the open panel */}
      <button
        id={controlId}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => {
          if (!open) updatePlacement();
          setOpen((v) => !v);
        }}
        className={cn(
          "flex h-11 w-full items-center justify-between gap-2 rounded-control border border-line bg-surface px-3.5 text-left text-[14px] text-fg shadow-xs outline-none transition-[transform,opacity,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-muted/60 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-50",
          open && "border-accent ring-2 ring-accent/20"
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-fg">
            {selected?.label ?? "Select..."}
          </span>
          {selected?.badge ? (
            <span className="rounded-full bg-accent-container px-2 py-0.5 text-[10px] font-semibold text-accent-text">
              {selected.badge}
            </span>
          ) : null}
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-muted transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
            open && "rotate-180 text-accent-text"
          )}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {/* Morphing dropdown panel (viewport position-aware) */}
      <div
        ref={panelRef}
        role="listbox"
        aria-labelledby={controlId}
        className={cn(
          "absolute left-0 right-0 z-40 max-h-[min(320px,calc(100vh-120px))] overflow-y-auto rounded-[16px] border border-line bg-surface p-1.5 shadow-[0_20px_48px_-16px_rgba(0,0,0,0.45)] transition-[transform,opacity,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
          openUpward
            ? "bottom-[calc(100%+6px)] origin-bottom"
            : "top-[calc(100%+6px)] origin-top",
          open
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : openUpward
              ? "pointer-events-none translate-y-1.5 scale-[0.97] opacity-0"
              : "pointer-events-none -translate-y-1.5 scale-[0.97] opacity-0"
        )}
      >
        {options.map((opt, idx) => {
          const isSelected = opt.value === value;
          const isDisabled = Boolean(opt.disabled);
          const isActive = idx === activeIdx && !isDisabled;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              disabled={isDisabled}
              aria-selected={isSelected}
              aria-disabled={isDisabled || undefined}
              onMouseEnter={() => {
                if (!isDisabled) setActiveIdx(idx);
              }}
              onClick={() => {
                if (isDisabled) return;
                onChange(opt.value);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center justify-between gap-3 rounded-[11px] px-3 py-2.5 text-left transition-colors duration-150",
                isDisabled
                  ? "cursor-not-allowed opacity-45"
                  : isActive
                    ? "bg-surface-2"
                    : "bg-transparent",
                isSelected && !isDisabled && "bg-accent-container/60"
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-fg">
                  <span className="truncate">{opt.label}</span>
                  {opt.badge ? (
                    <span className="rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                      {opt.badge}
                    </span>
                  ) : null}
                </span>
                {opt.description ? (
                  <span className="mt-0.5 block text-[12px] text-muted">
                    {opt.description}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full transition-[transform,opacity,background-color,border-color] duration-150",
                  isSelected
                    ? "scale-100 bg-accent text-accent-ink opacity-100"
                    : "scale-75 opacity-0"
                )}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-3"
                  aria-hidden="true"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
