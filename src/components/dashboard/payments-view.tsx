"use client";

import { useState } from "react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PageHeader } from "@/components/dashboard/page-header";
import {
  Card,
  CardHeading,
  Chip,
  PERIOD_LABELS,
  PeriodTabs,
  type Period,
} from "@/components/ui/primitives";
import {
  formatUsd,
  sharePercent,
  type OverviewSnapshot,
} from "@/lib/dashboard/mock-data";

export function PaymentsView({ snapshot }: { snapshot: OverviewSnapshot }) {
  const [period, setPeriod] = useState<Period>("30d");
  const stats = snapshot.periods[period];
  const span = PERIOD_LABELS[period];

  const slices = [
    { name: "Paid", value: stats.checkoutsPaid, color: "var(--chart-1)" },
    {
      name: "Open",
      value: Math.max(0, stats.checkouts - stats.finished),
      color: "var(--chart-2)",
    },
    { name: "Returned", value: stats.refunds, color: "var(--chart-4)" },
    {
      name: "Expired or failed",
      value: stats.expiredOrFailed,
      color: "var(--chart-muted)",
    },
  ];

  return (
    <>
      <PageHeader
        title="Payments"
        description="Every Fiber payment, the product type & asset it was paid with, and its current status. Open one for its cryptographic receipt."
      />

      <div className="flex flex-col gap-4 sm:gap-5">
        {/* Top Row: Payment outcomes donut + 2x2 KPI Grid */}
        <div className="grid gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
            <CardHeading
              icon="activity"
              tint="teal"
              title="Payment outcomes"
              description="Where the payments created in this period stand now."
              aside={
                <PeriodTabs
                  value={period}
                  onChange={setPeriod}
                  label="Payment outcomes period"
                />
              }
            />

            <div className="grid flex-1 items-center gap-6 sm:grid-cols-[minmax(0,210px)_minmax(0,1fr)]">
              {/* SVG Donut */}
              <div className="relative mx-auto grid size-[196px] place-items-center">
                <svg viewBox="0 0 180 180" className="size-full -rotate-90">
                  <circle
                    cx="90"
                    cy="90"
                    r="70"
                    fill="none"
                    stroke="var(--surface-2)"
                    strokeWidth="22"
                  />
                </svg>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-7 text-center">
                  <span className="text-[12px] leading-snug text-muted">
                    {stats.checkouts === 0
                      ? "No payments were created in this period."
                      : `${stats.checkouts} total`}
                  </span>
                </div>
              </div>

              {/* Outcome Legend */}
              <ul className="flex flex-col divide-y divide-line">
                {slices.map((slice) => (
                  <li
                    key={slice.name}
                    className="flex items-center justify-between gap-3 py-2.5 text-[13px] first:pt-0 last:pb-0"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="size-2.5 shrink-0 rounded-[3px]"
                        style={{ background: slice.color }}
                      />
                      <span className="truncate font-medium text-fg">
                        {slice.name}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      <span className="font-semibold text-fg">
                        {slice.value}
                      </span>
                      <span className="w-10 rounded-md bg-surface-2 py-0.5 text-center text-[11px] font-medium text-muted">
                        {sharePercent(slice.value, stats.checkouts)}%
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <div className="grid auto-rows-fr grid-cols-2 gap-4 sm:gap-5">
            <KpiCard
              icon="payments"
              tint="accent"
              label={`Payments created · ${span}`}
              value={stats.checkouts}
            />
            <KpiCard
              icon="trendUp"
              tint="teal"
              label={`Paid revenue · ${span}`}
              value={formatUsd(stats.revenueUsd)}
              chip={<Chip tone="muted">steady</Chip>}
            />
            <KpiCard
              icon="check"
              tint="success"
              label={`Paid · ${span}`}
              value={stats.checkoutsPaid}
              chip={<Chip tone="muted">steady</Chip>}
            />
            <KpiCard
              icon="payouts"
              tint="accent"
              label={`Returned · ${span}`}
              value={stats.refunds}
            />
          </div>
        </div>

        {/* All Payments Table Card */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-fg">All payments</h2>
            <p className="text-[13px] text-muted">
              {snapshot.latestPayments.length}{" "}
              {snapshot.latestPayments.length === 1 ? "payment" : "payments"}
            </p>
          </div>
          <div className="flex min-h-[200px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-12 text-center">
            <p className="text-[14px] font-semibold text-fg">No payments yet</p>
            <p className="mt-1 max-w-md text-[13px] text-muted">
              Create a payment link or call the API; payments appear here as
              soon as a customer opens the checkout.
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
