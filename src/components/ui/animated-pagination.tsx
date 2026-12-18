"use client";

import { cn } from "@/lib/utils";

export interface AnimatedPaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  className?: string;
}

function buildPageList(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

/**
 * BeUI-inspired Animated Pagination:
 * Compact pill rail with spring-eased active highlight, smart ellipsis,
 * keyboard-accessible prev/next buttons, and range summary.
 */
export function AnimatedPagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  className,
}: AnimatedPaginationProps) {
  if (totalPages <= 1) return null;

  const pages = buildPageList(currentPage, totalPages);
  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, currentPage * pageSize);

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 pt-4",
        className,
      )}
    >
      <p className="text-[12px] tabular-nums text-muted">
        Showing <strong className="font-semibold text-fg">{startItem}–{endItem}</strong> of{" "}
        <strong className="font-semibold text-fg">{totalItems}</strong>
      </p>

      <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface-2/50 p-1">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          aria-label="Previous page"
          className="grid size-8 place-items-center rounded-lg text-muted transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        {pages.map((entry, idx) =>
          entry === "ellipsis" ? (
            <span
              key={`ellipsis-${idx}`}
              className="grid size-8 place-items-center text-[12px] text-muted"
              aria-hidden="true"
            >
              …
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              onClick={() => onPageChange(entry)}
              aria-current={entry === currentPage ? "page" : undefined}
              className={cn(
                "grid h-8 min-w-8 place-items-center rounded-lg px-2 text-[12px] font-semibold tabular-nums transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                entry === currentPage
                  ? "scale-[1.03] bg-accent text-accent-ink shadow-xs"
                  : "text-muted hover:bg-surface hover:text-fg",
              )}
            >
              {entry}
            </button>
          ),
        )}

        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          aria-label="Next page"
          className="grid size-8 place-items-center rounded-lg text-muted transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>
    </nav>
  );
}
