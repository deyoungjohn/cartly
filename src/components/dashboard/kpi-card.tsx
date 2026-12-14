import type { ReactNode } from "react";
import type { IconName } from "@/components/ui/icons";
import { Card, IconBox, type IconTint } from "@/components/ui/primitives";
import {
  formatAssetTotalLines,
  type AssetTotals,
} from "@/lib/dashboard/mock-data";

export function StackedAssetTotals({
  totals,
  size = "kpi",
}: {
  totals: AssetTotals;
  size?: "hero" | "kpi";
}) {
  const lines = formatAssetTotalLines(totals);
  const multi = lines.length > 1;
  const sizeClass =
    size === "hero"
      ? multi
        ? "text-xl leading-tight sm:text-2xl"
        : "text-3xl leading-none"
      : multi
        ? "text-[15px] leading-snug sm:text-[17px]"
        : "text-xl leading-none sm:text-2xl";

  return (
    <span
      className={`flex flex-col font-heading font-semibold tracking-tight tabular-nums text-fg ${
        multi ? "gap-0.5" : ""
      } ${sizeClass}`}
    >
      {lines.map((line) => (
        <span key={line} className="whitespace-nowrap">
          {line}
        </span>
      ))}
    </span>
  );
}

export function KpiCard({
  icon,
  tint = "teal",
  label,
  value,
  chip,
}: {
  icon: IconName;
  tint?: IconTint;
  label: string;
  value: ReactNode;
  chip?: ReactNode;
}) {
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5">
      <IconBox name={icon} tint={tint} />
      <p className="mt-4 text-[13px] font-medium text-muted">{label}</p>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1.5 pt-1.5">
        <div className="font-heading text-xl font-semibold tracking-tight tabular-nums text-fg sm:text-2xl">
          {value}
        </div>
        {chip}
      </div>
    </Card>
  );
}
