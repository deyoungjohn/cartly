"use client";

import { useState } from "react";
import { KpiCard, StackedAssetTotals } from "@/components/dashboard/kpi-card";
import { OrdersTable } from "@/components/dashboard/orders-table";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatementsCard } from "@/components/dashboard/statements-card";
import {
  Card,
  CardHeading,
  Chip,
  PERIOD_LABELS,
  PeriodTabs,
  type Period,
} from "@/components/ui/primitives";
import {
  sharePercent,
  type OverviewSnapshot,
} from "@/lib/dashboard/mock-data";

export function PaymentsView({ snapshot }: { snapshot: OverviewSnapshot }) {
  const [period, setPeriod] = useState<Period>("30d");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PAID" | "PENDING" | "EXPIRED">("ALL");
  const allRows = snapshot.allOrders ?? snapshot.latestPayments;
  const filteredRows = allRows.filter((row) => {
    if (statusFilter === "ALL") return true;
    if (statusFilter === "EXPIRED") return row.status === "EXPIRED" || row.status === "FAILED";
    return row.status === statusFilter;
  });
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

  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;
  const donutSegments =
    stats.checkouts > 0
      ? slices
          .filter((s) => s.value > 0)
          .map((slice) => {
            const fraction = slice.value / stats.checkouts;
            const dashLength = fraction * circumference;
            const dashOffset = -cumulativeFraction * circumference;
            cumulativeFraction += fraction;
            return {
              ...slice,
              dashArray: `${dashLength} ${circumference - dashLength}`,
              dashOffset,
            };
          })
      : [];

  return (
    <>
      <PageHeader
        title="Sales"
        description="Every Fiber sale, the product type & asset it was paid with, and its current status. Open one for its cryptographic receipt."
      />

      <div className="flex flex-col gap-4 sm:gap-5">
        {/* Top Row: Sales outcomes donut + 2x2 KPI Grid */}
        <div className="grid gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
            <CardHeading
              icon="activity"
              tint="teal"
              title="Sales outcomes"
              description="Where the sales created in this period stand now."
              aside={
                <PeriodTabs
                  value={period}
                  onChange={setPeriod}
                  label="Sales outcomes period"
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
                    r={radius}
                    fill="none"
                    stroke="var(--surface-2)"
                    strokeWidth="22"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.name}
                      cx="90"
                      cy="90"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="22"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                    />
                  ))}
                </svg>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-11 text-center">
                  <span className="max-w-[96px] text-[11px] leading-[1.35] text-muted">
                    {stats.checkouts === 0
                      ? "No sales were created in this period."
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
              label={`Sales created | ${span}`}
              value={stats.checkouts}
            />
            <KpiCard
              icon="trendUp"
              tint="teal"
              label={`Revenue | ${span}`}
              value={<StackedAssetTotals totals={stats.revenueByAsset} size="kpi" />}
              chip={<Chip tone="muted">{stats.checkoutsPaid > 0 ? "live" : "steady"}</Chip>}
            />
            <KpiCard
              icon="check"
              tint="success"
              label={`Paid | ${span}`}
              value={stats.checkoutsPaid}
              chip={<Chip tone="muted">{stats.checkoutsPaid > 0 ? "live" : "steady"}</Chip>}
            />
            <KpiCard
              icon="payouts"
              tint="accent"
              label={`Returned | ${span}`}
              value={stats.refunds}
            />
          </div>
        </div>

        {/* All Sales Table Card */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-fg">All checkouts &amp; sales</h2>
              <p className="text-[13px] text-muted">
                {filteredRows.length}{" "}
                {filteredRows.length === 1 ? "checkout" : "checkouts"}
                {statusFilter !== "ALL" ? ` (${statusFilter.toLowerCase()})` : ""}
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Filter checkouts by status"
              className="inline-flex rounded-full border border-line bg-bg p-0.5 text-[12px]"
            >
              {(
                [
                  { id: "ALL", label: "All" },
                  { id: "PAID", label: "Paid" },
                  { id: "PENDING", label: "Open" },
                  { id: "EXPIRED", label: "Expired" },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`cursor-pointer rounded-full px-3 py-1 font-medium transition-colors ${
                      active
                        ? "bg-accent text-accent-ink"
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
          <OrdersTable
            initialRows={filteredRows}
            emptyTitle={
              statusFilter === "ALL"
                ? "No checkouts yet"
                : `No ${statusFilter.toLowerCase()} checkouts`
            }
            emptyDescription={
              statusFilter === "ALL"
                ? "Create an encrypted digital product link; checkouts and settled Fiber sales appear here automatically."
                : "Try switching the status filter above to view other checkouts."
            }
          />
        </Card>

        {/* Statements Card */}
        <StatementsCard />
      </div>
    </>
  );
}
