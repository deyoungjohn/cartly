"use client";

import type { CSSProperties } from "react";

export interface DotMatrixLoaderProps {
  /** Base square size in px. Everything scales from this. Default: 20 */
  size?: number;
  /** Seconds per animation cycle. Default: 1.1 */
  speed?: number;
  /** Accessible label announced to screen readers. */
  label?: string;
  /** Extra classes merged onto the root element (e.g. text-accent). */
  className?: string;
}

/**
 * 3x3 diagonal-wave Dot Matrix loader adapted from BeUI (beui.dev/components/motion/loader).
 * Cells light in order of their Manhattan distance from the top-left corner.
 */
export function DotMatrixLoader({
  size = 20,
  speed = 1.1,
  label = "Loading",
  className = "",
}: DotMatrixLoaderProps) {
  const n = 3;
  const gap = size * 0.14;
  const dot = (size - gap * (n - 1)) / n;
  const cells = Array.from({ length: n * n }, (_, idx) => idx);

  return (
    <span
      role="status"
      aria-label={label}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      <span
        className="grid"
        style={{
          gap,
          gridTemplateColumns: `repeat(${n}, ${dot}px)`,
        }}
      >
        {cells.map((idx) => {
          const x = idx % n;
          const y = Math.floor(idx / n);
          const delay = ((x + y) / (2 * (n - 1))) * speed;
          const style: CSSProperties = {
            width: dot,
            height: dot,
            animationDuration: `${speed}s`,
            animationDelay: `${delay}s`,
          };
          return (
            <span
              key={idx}
              className="beui-dot-matrix-cell rounded-full bg-current"
              style={style}
            />
          );
        })}
      </span>
    </span>
  );
}
