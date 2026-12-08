"use client";

import { Icon } from "@/components/ui/icons";
import type { TrackStep } from "@/lib/checkout/state";

/**
 * Four-step animated Fiber payment status track.
 * Adapts cleanly to both pure light and dark checkout surfaces while keeping
 * Cartly's Amazon Orange accent for active and completed steps.
 */
export function CheckoutStatusTrack({
  steps,
  currentIndex,
}: {
  steps: TrackStep[];
  currentIndex: number;
}) {
  const fillPercent =
    currentIndex <= 0 ? 0 : (currentIndex / (steps.length - 1)) * 100;

  return (
    <div
      role="group"
      aria-label="Fiber payment progress"
      className="relative w-full max-w-[540px] px-2"
    >
      {/* Background track line */}
      <div className="absolute top-[13px] right-8 left-8 h-[2px] rounded-full bg-line" />
      {/* Animated active fill line */}
      <div
        className="absolute top-[13px] left-8 h-[2px] rounded-full bg-accent transition-all duration-500 ease-out"
        style={{
          width: `calc((100% - 4rem) * ${fillPercent / 100})`,
        }}
      />

      <ol className="relative grid grid-cols-4 gap-2">
        {steps.map((step) => {
          const isDone = step.state === "done";
          const isCur = step.state === "cur";
          const isWarn = step.state === "warn";
          const isBad = step.state === "bad";

          return (
            <li key={step.key} className="flex flex-col items-center gap-2">
              <span
                className={`relative grid size-7 place-items-center rounded-full border-2 transition-all duration-300 ${
                  isDone
                    ? "border-accent bg-accent text-accent-ink"
                    : isCur
                      ? "border-accent bg-surface text-accent shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_22%,transparent)]"
                      : isWarn
                        ? "border-warn bg-warn-bg text-warn"
                        : isBad
                          ? "border-danger bg-danger text-white"
                          : "border-line bg-surface text-muted"
                }`}
              >
                {isDone ? (
                  <Icon name="check" className="size-3.5 stroke-[2.5]" />
                ) : isCur ? (
                  <span className="size-2.5 animate-pulse rounded-full bg-accent" />
                ) : isBad || isWarn ? (
                  <Icon name="alert" className="size-3.5" />
                ) : (
                  <span className="size-2 rounded-full bg-muted/50" />
                )}
              </span>
              <span
                className={`text-[12px] font-semibold tracking-tight transition-colors duration-300 ${
                  isDone || isCur ? "text-fg" : "text-muted"
                }`}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
