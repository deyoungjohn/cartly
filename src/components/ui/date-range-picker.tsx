"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface DateRange {
  /** Inclusive start date in YYYY-MM-DD (UTC). */
  from: string;
  /** Inclusive end date in YYYY-MM-DD (UTC). */
  to: string;
}

export interface DateRangePreset {
  label: string;
  value: DateRange;
}

export interface DateRangePickerProps {
  label?: string;
  value: DateRange | null;
  onValueChange: (range: DateRange | null) => void;
  presets?: ReadonlyArray<DateRangePreset>;
  placeholder?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  closeOnSelect?: boolean;
  className?: string;
  id?: string;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) };
}

function todayUtcIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatShortDate(iso: string, includeYear = true): string {
  const p = parseIsoParts(iso);
  if (!p) return iso;
  const base = `${SHORT_MONTHS[p.month] ?? ""} ${p.day}`;
  return includeYear ? `${base}, ${p.year}` : base;
}

function formatRangeTrigger(range: DateRange | null, placeholder: string): string {
  if (!range || !range.from) return placeholder;
  if (!range.to || range.from === range.to) return formatShortDate(range.from, true);
  const a = parseIsoParts(range.from);
  const b = parseIsoParts(range.to);
  if (a && b && a.year === b.year) {
    return `${formatShortDate(range.from, false)} – ${formatShortDate(range.to, true)}`;
  }
  return `${formatShortDate(range.from, true)} – ${formatShortDate(range.to, true)}`;
}

function buildMonthCells(year: number, month: number): Array<{ iso: string; day: number; inMonth: boolean }> {
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];

  for (let i = firstDow - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(Date.UTC(year, month - 1, d));
    cells.push({
      iso: toIsoDate(prevDate.getUTCFullYear(), prevDate.getUTCMonth(), prevDate.getUTCDate()),
      day: d,
      inMonth: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      iso: toIsoDate(year, month, d),
      day: d,
      inMonth: true,
    });
  }

  let nextDay = 1;
  while (cells.length % 7 !== 0 || cells.length < 42) {
    const nextDate = new Date(Date.UTC(year, month + 1, nextDay));
    cells.push({
      iso: toIsoDate(nextDate.getUTCFullYear(), nextDate.getUTCMonth(), nextDate.getUTCDate()),
      day: nextDay,
      inMonth: false,
    });
    nextDay++;
  }

  return cells;
}

/**
 * BeUI-inspired Motion Date Range Picker:
 * Trigger pill morphs smoothly into a popover calendar with spring easing,
 * hover range preview, quick-pick presets, summary header, and keyboard dismiss.
 */
export function DateRangePicker({
  label,
  value,
  onValueChange,
  presets = [],
  placeholder = "Select dates",
  min,
  max,
  disabled = false,
  closeOnSelect = true,
  className,
  id,
}: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [draftStart, setDraftStart] = React.useState<string | null>(null);
  const [hoverIso, setHoverIso] = React.useState<string | null>(null);

  const initialParts = parseIsoParts(value?.to || value?.from || todayUtcIso()) ?? {
    year: new Date().getUTCFullYear(),
    month: new Date().getUTCMonth(),
    day: 1,
  };
  const [viewYear, setViewYear] = React.useState(initialParts.year);
  const [viewMonth, setViewMonth] = React.useState(initialParts.month);

  const rootRef = React.useRef<HTMLDivElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = React.useState<{
    side: "top" | "bottom";
    align: "left" | "right";
  }>({ side: "bottom", align: "left" });
  const generatedId = React.useId();
  const controlId = id ?? generatedId;
  const todayIso = React.useMemo(() => todayUtcIso(), []);

  React.useEffect(() => {
    if (!open) {
      setDraftStart(null);
      setHoverIso(null);
      return;
    }
    const anchor = parseIsoParts(value?.to || value?.from || todayUtcIso());
    if (anchor) {
      setViewYear(anchor.year);
      setViewMonth(anchor.month);
    }
  }, [open, value?.from, value?.to]);

  React.useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const triggerEl = rootRef.current;
      if (!triggerEl) return;
      const rect = triggerEl.getBoundingClientRect();
      const popHeight = popoverRef.current?.offsetHeight || 390;
      const popWidth = popoverRef.current?.offsetWidth || 316;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const side: "top" | "bottom" =
        spaceBelow < popHeight + 16 && spaceAbove > spaceBelow ? "top" : "bottom";
      const align: "left" | "right" =
        rect.left + popWidth > window.innerWidth - 16 && rect.right - popWidth >= 16
          ? "right"
          : "left";
      setPlacement((prev) =>
        prev.side === side && prev.align === align ? prev : { side, align },
      );
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const cells = React.useMemo(
    () => buildMonthCells(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const activeRange: DateRange | null = React.useMemo(() => {
    if (draftStart) {
      if (hoverIso) {
        return hoverIso < draftStart
          ? { from: hoverIso, to: draftStart }
          : { from: draftStart, to: hoverIso };
      }
      return { from: draftStart, to: draftStart };
    }
    return value;
  }, [draftStart, hoverIso, value]);

  const isDisabledDay = (iso: string): boolean => {
    if (min && iso < min) return true;
    if (max && iso > max) return true;
    return false;
  };

  const handleDayClick = (iso: string) => {
    if (isDisabledDay(iso)) return;
    if (!draftStart) {
      setDraftStart(iso);
      return;
    }
    const next: DateRange =
      iso < draftStart ? { from: iso, to: draftStart } : { from: draftStart, to: iso };
    setDraftStart(null);
    setHoverIso(null);
    onValueChange(next);
    if (closeOnSelect) setOpen(false);
  };

  const handlePresetClick = (preset: DateRangePreset) => {
    setDraftStart(null);
    setHoverIso(null);
    onValueChange(preset.value);
    const p = parseIsoParts(preset.value.to);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month);
    }
    if (closeOnSelect) setOpen(false);
  };

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const isPresetActive = (preset: DateRangePreset) =>
    !!value && value.from === preset.value.from && value.to === preset.value.to;

  return (
    <div ref={rootRef} className={cn("relative w-full", className)}>
      {label ? (
        <span className="pointer-events-none absolute left-2.5 top-0 z-20 -translate-y-1/2 rounded bg-surface px-1.5 text-[10px] font-medium text-muted">
          {label}
        </span>
      ) : null}

      <button
        id={controlId}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-11 w-full items-center justify-between gap-2.5 rounded-control border border-line bg-surface px-3.5 text-left text-[14px] text-fg shadow-xs outline-none transition-[transform,opacity,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-muted/60 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-50",
          open && "border-accent ring-2 ring-accent/20",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-4 shrink-0 text-muted"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="18" rx="2.5" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
          <span
            className={cn(
              "truncate font-medium tabular-nums",
              value ? "text-fg" : "text-muted",
            )}
          >
            {formatRangeTrigger(value, placeholder)}
          </span>
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn(
            "size-4 shrink-0 text-muted transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
            open && "rotate-180 text-accent-text",
          )}
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {/* BeUI-style viewport-aware morphing popover calendar */}
      <div
        ref={popoverRef}
        role="dialog"
        aria-label={label ?? "Choose a date range"}
        aria-hidden={!open}
        className={cn(
          "absolute z-50 w-[316px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-line bg-surface p-3.5 shadow-[0_24px_48px_-16px_rgba(0,0,0,0.32)] transition-[transform,opacity,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
          placement.side === "top"
            ? "bottom-[calc(100%+8px)]"
            : "top-[calc(100%+8px)]",
          placement.align === "right" ? "right-0" : "left-0",
          placement.side === "top" && placement.align === "right" && "origin-bottom-right",
          placement.side === "top" && placement.align === "left" && "origin-bottom-left",
          placement.side === "bottom" && placement.align === "right" && "origin-top-right",
          placement.side === "bottom" && placement.align === "left" && "origin-top-left",
          open
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : placement.side === "top"
              ? "pointer-events-none translate-y-1.5 scale-[0.96] opacity-0"
              : "pointer-events-none -translate-y-1.5 scale-[0.96] opacity-0",
        )}
      >
        {/* Selection Summary */}
        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-surface-2/70 px-3 py-2 text-[12px]">
          <span className="truncate font-medium tabular-nums text-fg">
            {draftStart
              ? `${formatShortDate(draftStart, true)} – Pick end date`
              : activeRange
                ? `${formatShortDate(activeRange.from, true)} – ${formatShortDate(activeRange.to, true)}`
                : "Pick start & end date"}
          </span>
          {(value || draftStart) ? (
            <button
              type="button"
              onClick={() => {
                setDraftStart(null);
                setHoverIso(null);
                onValueChange(null);
              }}
              className="shrink-0 text-[11px] font-semibold text-muted transition-colors hover:text-fg"
            >
              Clear
            </button>
          ) : null}
        </div>

        {/* Month Navigation Header */}
        <div className="mb-2 flex items-center justify-between px-1">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Previous month"
            className="grid size-7 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <span className="text-[13px] font-semibold tracking-tight text-fg">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </span>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Next month"
            className="grid size-7 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        </div>

        {/* Weekday Header */}
        <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-muted">
          {WEEKDAYS.map((wd) => (
            <span key={wd} className="py-1">
              {wd}
            </span>
          ))}
        </div>

        {/* Day Grid */}
        <div className="grid grid-cols-7 gap-y-0.5">
          {cells.map((cell) => {
            const disabledDay = isDisabledDay(cell.iso);
            const isStart = activeRange?.from === cell.iso;
            const isEnd = activeRange?.to === cell.iso;
            const isInRange =
              !!activeRange && cell.iso > activeRange.from && cell.iso < activeRange.to;
            const isToday = cell.iso === todayIso;

            return (
              <button
                key={cell.iso}
                type="button"
                disabled={disabledDay}
                onMouseEnter={() => {
                  if (draftStart) setHoverIso(cell.iso);
                }}
                onClick={() => handleDayClick(cell.iso)}
                aria-label={cell.iso}
                aria-pressed={isStart || isEnd}
                className={cn(
                  "relative flex h-8 w-full items-center justify-center text-[12px] tabular-nums transition-colors duration-150",
                  !cell.inMonth && !isStart && !isEnd && "text-muted/45",
                  cell.inMonth && !isStart && !isEnd && "text-fg",
                  isInRange && "bg-accent/15 text-fg",
                  isStart && isEnd && "rounded-lg bg-accent font-semibold text-accent-ink shadow-xs",
                  isStart && !isEnd && "rounded-l-lg bg-accent font-semibold text-accent-ink shadow-xs",
                  isEnd && !isStart && "rounded-r-lg bg-accent font-semibold text-accent-ink shadow-xs",
                  !isStart && !isEnd && !isInRange && !disabledDay && "rounded-lg hover:bg-surface-2",
                  isToday && !isStart && !isEnd && "ring-1 ring-inset ring-accent/60 font-semibold",
                  disabledDay && "cursor-not-allowed opacity-35",
                )}
              >
                {cell.day}
              </button>
            );
          })}
        </div>

        {/* Quick-Pick Presets */}
        {presets.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
            {presets.map((preset) => {
              const active = isPresetActive(preset);
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handlePresetClick(preset)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-[transform,opacity,background-color,border-color] duration-150",
                    active
                      ? "border-accent bg-accent text-accent-ink shadow-xs"
                      : "border-line bg-surface-2/60 text-muted hover:border-accent/50 hover:text-fg",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
