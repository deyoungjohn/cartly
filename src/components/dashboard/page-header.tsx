import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icons";

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="mb-5 rounded-card border border-line bg-surface px-5 py-4 shadow-card sm:px-6 sm:py-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="font-heading text-[26px] font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[28px]">
            {title}
          </h1>
          {description ? (
            <div className="mt-0.5 max-w-2xl text-[14px] font-medium text-muted">
              {description}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-label="Notifications"
            className="grid size-9 place-items-center rounded-control border border-line bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Icon name="bell" className="size-4" />
          </button>
          {action}
        </div>
      </div>
    </header>
  );
}
