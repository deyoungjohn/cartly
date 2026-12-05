import type { ReactNode } from "react";
import type { IconName } from "@/components/ui/icons";
import { Card, IconBox, type IconTint } from "@/components/ui/primitives";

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
  value: string | number;
  chip?: ReactNode;
}) {
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5">
      <IconBox name={icon} tint={tint} />
      <p className="mt-4 text-[13px] font-medium text-muted">{label}</p>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1 pt-1.5">
        <span className="font-heading text-xl font-semibold tracking-tight tabular-nums text-fg sm:text-2xl">
          {value}
        </span>
        {chip}
      </div>
    </Card>
  );
}
