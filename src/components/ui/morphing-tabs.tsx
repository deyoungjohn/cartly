"use client";

import {
  useCallback,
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

const TAB_HEIGHT = 48;
const TAB_RADIUS = 16;
const RAIL_HEIGHT = 56;
const LIQUID_JOIN = 20;
const PANEL_RADIUS = 22;

/**
 * BeUI-inspired liquid tab SVG path:
 * Connects the active tab smoothly into the card surface below with concave
 * cubic Bezier shoulders so the selected tab grows organically into its panel.
 */
function buildLiquidTabPath(
  tabLeft: number,
  tabWidth: number,
  surfaceWidth: number
): string {
  if (surfaceWidth <= 0 || tabWidth <= 0) return "";
  const panelLeft = 0;
  const panelRight = surfaceWidth;
  const left = Math.max(panelLeft, Math.min(panelRight - tabWidth, tabLeft));
  const right = left + tabWidth;
  const top = RAIL_HEIGHT - TAB_HEIGHT;
  const bottom = RAIL_HEIGHT;

  const leftJoin = Math.max(panelLeft, left - LIQUID_JOIN);
  const rightJoin = Math.min(panelRight, right + LIQUID_JOIN);
  const leftDepth = Math.min(LIQUID_JOIN, left - leftJoin);
  const rightDepth = Math.min(LIQUID_JOIN, rightJoin - right);
  const leftControl = leftDepth * 0.55;
  const rightControl = rightDepth * 0.55;
  const leftPanelRadius = Math.min(PANEL_RADIUS, leftJoin - panelLeft);
  const rightPanelRadius = Math.min(PANEL_RADIUS, panelRight - rightJoin);

  return [
    `M${panelLeft} ${bottom + PANEL_RADIUS}`,
    `V${bottom + leftPanelRadius}`,
    `Q${panelLeft} ${bottom} ${panelLeft + leftPanelRadius} ${bottom}`,
    `H${leftJoin}`,
    `C${leftJoin + leftControl} ${bottom} ${left} ${bottom - leftDepth + leftControl} ${left} ${bottom - leftDepth}`,
    `V${top + TAB_RADIUS}`,
    `Q${left} ${top} ${left + TAB_RADIUS} ${top}`,
    `H${right - TAB_RADIUS}`,
    `Q${right} ${top} ${right} ${top + TAB_RADIUS}`,
    `V${bottom - rightDepth}`,
    `C${right} ${bottom - rightDepth + rightControl} ${rightJoin - rightControl} ${bottom} ${rightJoin} ${bottom}`,
    `H${panelRight - rightPanelRadius}`,
    `Q${panelRight} ${bottom} ${panelRight} ${bottom + rightPanelRadius}`,
    `V${bottom + PANEL_RADIUS}`,
    "Z",
  ].join(" ");
}

/**
 * BeUI-inspired Morphing Tabs:
 * - On desktop/tablet (md+): renders the liquid folder-tab SVG rail where the
 *   active tab glides smoothly and merges directly into the content surface.
 * - On mobile (< md): renders a clean, touch-friendly horizontal scrollable
 *   pill tab strip above the panel so labels never clip or squash.
 */
export function MorphingTabs<T extends string = string>({
  items,
  value,
  onValueChange,
  ariaLabel = "Settings sections",
  className,
}: MorphingTabsProps<T>) {
  const uid = useId();
  const railRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [surfaceWidth, setSurfaceWidth] = useState(0);
  const [geom, setGeom] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });
  const animRef = useRef<number | null>(null);
  const currentRef = useRef<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });
  const initializedRef = useRef(false);

  const measureActive = useCallback(
    (animate: boolean) => {
      const rail = railRef.current;
      const btn = tabRefs.current[value];
      if (!rail || !btn) return;
      const railRect = rail.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (railRect.width <= 0 || btnRect.width <= 0) return;

      setSurfaceWidth(railRect.width);
      const targetLeft = btnRect.left - railRect.left;
      const targetWidth = btnRect.width;

      if (!animate || !initializedRef.current) {
        initializedRef.current = true;
        currentRef.current = { left: targetLeft, width: targetWidth };
        setGeom({ left: targetLeft, width: targetWidth });
        return;
      }

      if (animRef.current !== null) cancelAnimationFrame(animRef.current);

      const startLeft = currentRef.current.left;
      const startWidth = currentRef.current.width;
      const startTime = performance.now();
      const duration = 260;

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration);
        // Smooth ease-out quintic glide
        const ease = 1 - Math.pow(1 - t, 4);
        const nextLeft = startLeft + (targetLeft - startLeft) * ease;
        const nextWidth = startWidth + (targetWidth - startWidth) * ease;
        currentRef.current = { left: nextLeft, width: nextWidth };
        setGeom({ left: nextLeft, width: nextWidth });
        if (t < 1) {
          animRef.current = requestAnimationFrame(step);
        } else {
          animRef.current = null;
        }
      };

      animRef.current = requestAnimationFrame(step);
    },
    [value]
  );

  useLayoutEffect(() => {
    measureActive(true);
  }, [measureActive]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const onResize = () => measureActive(false);
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(onResize)
        : null;
    ro?.observe(rail);
    window.addEventListener("resize", onResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", onResize);
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    };
  }, [measureActive]);

  const activeItem = items.find((item) => item.id === value) ?? items[0];
  const liquidPath = buildLiquidTabPath(geom.left, geom.width, surfaceWidth);

  return (
    <div className={cn("w-full", className)}>
      {/* Mobile responsive scrollable pill rail (< md) */}
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-1 md:hidden"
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
                "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-2 text-[12.5px] font-semibold transition-all duration-150",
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

      {/* Desktop / tablet BeUI liquid morphing tab rail (md+) */}
      <div
        ref={railRef}
        role="tablist"
        aria-label={ariaLabel}
        style={{ height: `${RAIL_HEIGHT}px` }}
        className="relative hidden w-full items-end gap-1 px-0 md:flex"
      >
        {/* Liquid SVG surface connecting active tab into card below */}
        {surfaceWidth > 0 && liquidPath ? (
          <svg
            aria-hidden="true"
            width={surfaceWidth}
            height={RAIL_HEIGHT + PANEL_RADIUS}
            viewBox={`0 0 ${surfaceWidth} ${RAIL_HEIGHT + PANEL_RADIUS}`}
            className="pointer-events-none absolute left-0 top-0 z-0 overflow-visible"
          >
            <path
              d={liquidPath}
              className="fill-surface stroke-line"
              strokeWidth="1"
            />
          </svg>
        ) : null}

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
                "relative z-10 inline-flex flex-1 items-center justify-center gap-2 rounded-t-[16px] px-3 text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                isActive
                  ? "text-fg"
                  : "text-muted hover:text-fg"
              )}
            >
              {item.icon ? (
                <span
                  className={cn(
                    "shrink-0 transition-colors",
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

      {/* Connected panel surface */}
      {activeItem ? (
        <div
          role="tabpanel"
          id={`${uid}-panel-${activeItem.id}`}
          aria-labelledby={`${uid}-tab-${activeItem.id}`}
          className="relative z-10 rounded-[22px] border border-line bg-surface p-5 shadow-card sm:p-6 md:rounded-t-none md:border-t-0"
        >
          {activeItem.content}
        </div>
      ) : null}
    </div>
  );
}
