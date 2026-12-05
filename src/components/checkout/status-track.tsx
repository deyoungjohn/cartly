"use client";

import { Icon } from "@/components/ui/icons";
import type { TrackStep } from "@/lib/checkout/state";

/**
 * Four-step animated Fiber payment status track ported from Solverr's BandTrack.
 * Smoothly fills the progress line across the Signal Vermilion (#f04e13) header band.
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
      <div className="absolute top-[13px] right-8 left-8 h-[2px] rounded-full bg-white/25" />
      {/* Animated active fill line */}
      <div
        className="absolute top-[13px] left-8 h-[2px] rounded-full bg-white transition-all duration-500 ease-out"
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
                    ? "border-white bg-white text-accent"
                    : isCur
                      ? "border-white bg-accent text-white shadow-[0_0_0_4px_rgba(255,255,255,0.25)]"
                      : isWarn
                        ? "border-amber-200 bg-amber-400 text-stone-950"
                        : isBad
                          ? "border-red-200 bg-red-600 text-white"
                          : "border-white/40 bg-accent text-white/60"
                }`}
              >
                {isDone ? (
                  <Icon name="check" className="size-3.5 stroke-[2.5]" />
                ) : isCur ? (
                  <span className="size-2.5 animate-pulse rounded-full bg-white" />
                ) : isBad || isWarn ? (
                  <Icon name="alert" className="size-3.5" />
                ) : (
                  <span className="size-2 rounded-full bg-white/45" />
                )}
              </span>
              <span
                className={`text-[12px] font-semibold tracking-tight transition-colors duration-300 ${
                  isDone || isCur ? "text-white" : "text-white/70"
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
