"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export interface MorphingTabsItem<T extends string = string> {
  id: T;
  label: string;
  shortLabel?: string;
  icon?: ReactNode;
  content: ReactNode;
  disabled?: boolean;
}

export interface MorphingTabsProps<T extends string = string> {
  items: ReadonlyArray<MorphingTabsItem<T>>;
  value: T;
  onValueChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

const TAB_HEIGHT = 46;
const TAB_RADIUS = 15;
const RAIL_HEIGHT = 52;
const LIQUID_JOIN = 18;
const PANEL_RADIUS = 20;

/**
 * Builds ONE continuous closed SVG path spanning the active liquid folder-tab
 * AND the entire connected panel below it. Because both the tab notch and all
 * four panel corners are drawn in one path, there are zero rough 90-degree
 * seams or corners poking out when a middle tab is active.
 */
function buildFullLiquidSurfacePath(
  tabLeft: number,
  tabWidth: number,
  surfaceWidth: number,
  surfaceHeight: number
): string {
  if (surfaceWidth <= 0 || surfaceHeight <= RAIL_HEIGHT + PANEL_RADIUS || tabWidth <= 0) {
    return "";
  }

  // Inset by 0.5px so the 1px stroke renders crisply without clipping
  const panelLeft = 0.5;
  const panelRight = surfaceWidth - 0.5;
  const panelBottom = surfaceHeight - 0.5;
  const usableWidth = panelRight - panelLeft;

  const clampedWidth = Math.min(tabWidth, usableWidth);
  const left = Math.max(panelLeft, Math.min(panelRight - clampedWidth, tabLeft));
  const right = left + clampedWidth;
  const top = RAIL_HEIGHT - TAB_HEIGHT + 0.5;
  const bottom = RAIL_HEIGHT;

  const leftJoin = Math.max(panelLeft, left - LIQUID_JOIN);
  const rightJoin = Math.min(panelRight, right + LIQUID_JOIN);
  const leftDepth = Math.min(LIQUID_JOIN, left - leftJoin);
  const rightDepth = Math.min(LIQUID_JOIN, rightJoin - right);
  const leftControl = leftDepth * 0.58;
  const rightControl = rightDepth * 0.58;

  const leftSpace = Math.max(0, leftJoin - panelLeft);
  const rightSpace = Math.max(0, panelRight - rightJoin);
  const leftPanelRadius = Math.min(PANEL_RADIUS, leftSpace);
  const rightPanelRadius = Math.min(PANEL_RADIUS, rightSpace);
  const bottomRadius = Math.min(
    PANEL_RADIUS,
    usableWidth / 2,
    Math.max(0, (panelBottom - bottom) / 2)
  );

  const segments: string[] = [];

  // Start at bottom-left straight edge, travel up the left wall
  segments.push(`M${panelLeft} ${panelBottom - bottomRadius}`);

  if (left <= panelLeft + 1) {
    // Active tab is flush with the left edge: rise straight into tab top-left
    segments.push(`V${top + TAB_RADIUS}`);
  } else {
    segments.push(`V${bottom + leftPanelRadius}`);
    if (leftPanelRadius > 0.5) {
      segments.push(
        `Q${panelLeft} ${bottom} ${panelLeft + leftPanelRadius} ${bottom}`
      );
    }
    segments.push(`H${leftJoin}`);
    segments.push(
      `C${leftJoin + leftControl} ${bottom} ${left} ${bottom - leftDepth + leftControl} ${left} ${bottom - leftDepth}`
    );
    segments.push(`V${top + TAB_RADIUS}`);
  }

  // Active tab top edge
  segments.push(`Q${left} ${top} ${left + TAB_RADIUS} ${top}`);
  segments.push(`H${right - TAB_RADIUS}`);
  segments.push(`Q${right} ${top} ${right} ${top + TAB_RADIUS}`);

  // Descend right shoulder into right wall
  if (right >= panelRight - 1) {
    // Active tab is flush with the right edge: drop straight down the right wall
    segments.push(`V${panelBottom - bottomRadius}`);
  } else {
    segments.push(`V${bottom - rightDepth}`);
    segments.push(
      `C${right} ${bottom - rightDepth + rightControl} ${rightJoin - rightControl} ${bottom} ${rightJoin} ${bottom}`
    );
    segments.push(`H${panelRight - rightPanelRadius}`);
    if (rightPanelRadius > 0.5) {
      segments.push(
        `Q${panelRight} ${bottom} ${panelRight} ${bottom + rightPanelRadius}`
      );
    }
    segments.push(`V${panelBottom - bottomRadius}`);
  }

  // Bottom-right corner, bottom edge, bottom-left corner
  segments.push(
    `Q${panelRight} ${panelBottom} ${panelRight - bottomRadius} ${panelBottom}`
  );
  segments.push(`H${panelLeft + bottomRadius}`);
  segments.push(
    `Q${panelLeft} ${panelBottom} ${panelLeft} ${panelBottom - bottomRadius}`
  );
  segments.push("Z");

  return segments.join(" ");
}

/**
 * BeUI-inspired Morphing Tabs wrapped in a unified recessed parent frame:
 * - Outer parent div wraps both the tab rail and content panel so inactive tabs
 *   sit cleanly inside the frame with zero rough outer edges when any tab is active.
 * - On desktop/tablet (md+): a single continuous liquid SVG path smoothly glides
 *   between tabs via requestAnimationFrame and merges seamlessly into the panel.
 * - On mobile (< md): a touch-friendly horizontal scrollable pill strip above
 *   the rounded panel.
 */
export function MorphingTabs<T extends string = string>({
  items,
  value,
  onValueChange,
  ariaLabel = "Settings sections",
  className,
}: MorphingTabsProps<T>) {
  const uid = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const valueRef = useRef<T>(value);
  valueRef.current = value;

  const [surfaceSize, setSurfaceSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [geom, setGeom] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });
  const [panelVisible, setPanelVisible] = useState(true);

  const animRef = useRef<number | null>(null);
  const currentRef = useRef<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });
  const initializedRef = useRef(false);
  const lastWidthRef = useRef(0);

  // Animate the liquid tab smoothly whenever `value` changes
  useLayoutEffect(() => {
    const rail = railRef.current;
    const container = containerRef.current;
    const btn = tabRefs.current[value];
    if (!rail || !container || !btn) return;

    const railRect = rail.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    if (railRect.width <= 0 || btnRect.width <= 0) return;

    lastWidthRef.current = containerRect.width;
    setSurfaceSize({
      width: containerRect.width,
      height: containerRect.height,
    });

    const targetLeft = btnRect.left - railRect.left;
    const targetWidth = btnRect.width;

    if (!initializedRef.current) {
      initializedRef.current = true;
      currentRef.current = { left: targetLeft, width: targetWidth };
      setGeom({ left: targetLeft, width: targetWidth });
      return;
    }

    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }

    const startLeft = currentRef.current.left;
    const startWidth = currentRef.current.width;
    const startTime = performance.now();
    const duration = 340;

    // Subtle content cross-fade on tab switch
    setPanelVisible(false);
    const fadeFrame = requestAnimationFrame(() => setPanelVisible(true));

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Smooth quintic ease-out glide matching BeUI spring feel
      const ease = 1 - Math.pow(1 - t, 4);
      const nextLeft = startLeft + (targetLeft - startLeft) * ease;
      const nextWidth = startWidth + (targetWidth - startWidth) * ease;
      currentRef.current = { left: nextLeft, width: nextWidth };
      setGeom({ left: nextLeft, width: nextWidth });

      if (t < 1) {
        animRef.current = requestAnimationFrame(step);
      } else {
        currentRef.current = { left: targetLeft, width: targetWidth };
        setGeom({ left: targetLeft, width: targetWidth });
        animRef.current = null;
      }
    };

    animRef.current = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(fadeFrame);
    };
  }, [value]);

  // Mount-only ResizeObserver: tracks container height changes and window resizes
  // WITHOUT tearing down or cancelling the active tab glide animation on tab switches.
  useEffect(() => {
    const container = containerRef.current;
    const rail = railRef.current;
    if (!container || !rail) return;

    const syncDimensions = () => {
      const containerRect = container.getBoundingClientRect();
      const railRect = rail.getBoundingClientRect();
      if (containerRect.width <= 0) return;

      setSurfaceSize((prev) =>
        Math.abs(prev.width - containerRect.width) > 0.5 ||
        Math.abs(prev.height - containerRect.height) > 0.5
          ? { width: containerRect.width, height: containerRect.height }
          : prev
      );

      // Only snap tab X/width when container width actually changed (e.g. viewport resize)
      // and no active tab transition is currently running.
      const widthChanged = Math.abs(containerRect.width - lastWidthRef.current) > 0.5;
      if ((widthChanged || !initializedRef.current) && animRef.current === null) {
        lastWidthRef.current = containerRect.width;
        const btn = tabRefs.current[valueRef.current];
        if (btn && railRect.width > 0) {
          const btnRect = btn.getBoundingClientRect();
          if (btnRect.width > 0) {
            const left = btnRect.left - railRect.left;
            const width = btnRect.width;
            initializedRef.current = true;
            currentRef.current = { left, width };
            setGeom({ left, width });
          }
        }
      }
    };

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(syncDimensions)
        : null;
    ro?.observe(container);
    window.addEventListener("resize", syncDimensions);

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncDimensions);
      if (animRef.current !== null) {
        cancelAnimationFrame(animRef.current);
        animRef.current = null;
      }
    };
  }, []);

  const activeItem = items.find((item) => item.id === value) ?? items[0];
  const liquidPath = buildFullLiquidSurfacePath(
    geom.left,
    geom.width,
    surfaceSize.width,
    surfaceSize.height
  );

  return (
    <div
      className={cn(
        "w-full overflow-hidden rounded-[26px] border border-line bg-surface-2/65 p-1.5 shadow-card sm:p-2",
        className
      )}
    >
      {/* Mobile responsive scrollable pill rail (< md) */}
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 md:hidden"
      >
        {items.map((item) => {
          const isActive = item.id === activeItem?.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${uid}-m-tab-${item.id}`}
              aria-selected={isActive}
              aria-controls={`${uid}-panel-${item.id}`}
              disabled={item.disabled}
              onClick={() => onValueChange(item.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-2 text-[12.5px] font-semibold transition-colors duration-200",
                isActive
                  ? "border-accent bg-accent text-accent-ink shadow-xs"
                  : "border-line bg-surface text-muted hover:border-muted/50 hover:text-fg"
              )}
            >
              {item.icon ? (
                <span className="shrink-0 opacity-90">{item.icon}</span>
              ) : null}
              <span>{item.shortLabel ?? item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Unified inner surface wrapping desktop tab rail + connected panel */}
      <div ref={containerRef} className="relative w-full">
        {/* Single seamless liquid SVG surface behind tabs + panel (md+) */}
        {surfaceSize.width > 0 && liquidPath ? (
          <svg
            aria-hidden="true"
            width={surfaceSize.width}
            height={surfaceSize.height}
            viewBox={`0 0 ${surfaceSize.width} ${surfaceSize.height}`}
            className="pointer-events-none absolute inset-0 z-0 hidden md:block"
          >
            <path
              d={liquidPath}
              className="fill-surface stroke-line"
              strokeWidth="1"
            />
          </svg>
        ) : null}

        {/* Desktop / tablet BeUI liquid morphing tab rail (md+) */}
        <div
          ref={railRef}
          role="tablist"
          aria-label={ariaLabel}
          style={{ height: `${RAIL_HEIGHT}px` }}
          className="relative z-10 hidden w-full items-end gap-1 px-0 md:flex"
        >
          {items.map((item) => {
            const isActive = item.id === activeItem?.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  tabRefs.current[item.id] = el;
                }}
                type="button"
                role="tab"
                id={`${uid}-tab-${item.id}`}
                aria-selected={isActive}
                aria-controls={`${uid}-panel-${item.id}`}
                disabled={item.disabled}
                style={{ height: `${TAB_HEIGHT}px` }}
                onClick={() => onValueChange(item.id)}
                className={cn(
                  "relative z-10 inline-flex flex-1 items-center justify-center gap-2 rounded-t-[15px] px-3 text-[13px] font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                  isActive ? "text-fg" : "text-muted hover:text-fg"
                )}
              >
                {item.icon ? (
                  <span
                    className={cn(
                      "shrink-0 transition-colors duration-200",
                      isActive ? "text-accent-text" : "text-muted"
                    )}
                  >
                    {item.icon}
                  </span>
                ) : null}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Connected panel content */}
        {activeItem ? (
          <div
            role="tabpanel"
            id={`${uid}-panel-${activeItem.id}`}
            aria-labelledby={`${uid}-tab-${activeItem.id}`}
            className={cn(
              "relative z-10 rounded-[20px] border border-line bg-surface p-5 sm:p-6 md:rounded-none md:border-0 md:bg-transparent",
              "transition-[opacity,transform] duration-200 ease-out",
              panelVisible
                ? "translate-y-0 opacity-100"
                : "translate-y-1 opacity-0"
            )}
          >
            {activeItem.content}
          </div>
        ) : null}
      </div>
    </div>
  );
}
