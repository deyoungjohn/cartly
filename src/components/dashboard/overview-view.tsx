"use client";

import Link from "next/link";
import { useState } from "react";
import { KpiCard, StackedAssetTotals } from "@/components/dashboard/kpi-card";
import { OrdersTable } from "@/components/dashboard/orders-table";
import { PageHeader } from "@/components/dashboard/page-header";
import { Icon } from "@/components/ui/icons";
import {
  Card,
  CardHeading,
  Chip,
  PERIOD_LABELS,
  PeriodTabs,
  type Period,
} from "@/components/ui/primitives";
import {
  formatAssetNumber,
  sharePercent,
  type HeatmapData,
  type OverviewSnapshot,
} from "@/lib/dashboard/mock-data";

const HEAT_COLORS = [
  "var(--heat-0)",
  "var(--heat-1)",
  "var(--heat-2)",
  "var(--heat-3)",
  "var(--heat-4)",
  "var(--heat-5)",
];

const WEEKDAY_LABELS = [
  { row: 0, label: "Sun" },
  { row: 2, label: "Tue" },
  { row: 4, label: "Thu" },
  { row: 6, label: "Sat" },
];

function DailyRhythm({ heatmap }: { heatmap: HeatmapData }) {
  const dot = 10;
  const gap = 3;
  const pitch = dot + gap;
  const width = heatmap.weeks.length * pitch - gap;
  const height = 7 * pitch - gap;

  return (
    <div className="flex flex-col gap-4 rounded-[16px] border border-line p-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-[15px] font-semibold text-fg">Daily rhythm</p>
          <p className="text-[13px] text-muted">
            {heatmap.total > 0
              ? `${heatmap.total} completed ${heatmap.total === 1 ? "sale" : "sales"} across the last year`
              : "Completed sales across the last year"}
          </p>
        </div>
        <div
          aria-hidden="true"
          className="flex items-center gap-1.5 text-xs text-muted"
        >
          Quiet
          {HEAT_COLORS.map((color) => (
            <span
              key={color}
              className="size-2.5 rounded-full"
              style={{ background: color }}
            />
          ))}
          Busy
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex w-full gap-2">
          <div
            aria-hidden="true"
            className="relative w-7 shrink-0 text-[11px] leading-none text-muted"
          >
            {WEEKDAY_LABELS.map((entry) => (
              <span
                key={entry.row}
                className="absolute left-0 -translate-y-1/2"
                style={{
                  top: `${((entry.row * pitch + dot / 2) / height) * 100}%`,
                }}
              >
                {entry.label}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`${heatmap.total} completed sales in the last ${heatmap.weeks.length} weeks`}
              className="block h-auto w-full"
            >
              {heatmap.weeks.map((week, column) =>
                week.map((day, row) =>
                  day ? (
                    <circle
                      key={`${column}-${row}`}
                      cx={column * pitch + dot / 2}
                      cy={row * pitch + dot / 2}
                      r={dot / 2}
                      fill={HEAT_COLORS[day.level]}
                    >
                      <title>{day.title}</title>
                    </circle>
                  ) : null
                )
              )}
            </svg>
          </div>
        </div>
        <div
          aria-hidden="true"
          className="relative ml-9 h-3.5 text-[11px] leading-none text-muted"
        >
          {heatmap.months.map((month, idx) => (
            <span
              key={`${month.column}-${month.label}`}
              className={`absolute top-0 ${idx % 2 === 1 ? "hidden sm:inline" : ""}`}
              style={{ left: `${((month.column * pitch) / width) * 100}%` }}
            >
              {month.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function OverviewView({ snapshot }: { snapshot: OverviewSnapshot }) {
  const [healthPeriod, setHealthPeriod] = useState<Period>("30d");
  const [revenuePeriod, setRevenuePeriod] = useState<Period>("30d");
  const [revenueAsset, setRevenueAsset] = useState<"SUSD" | "CUSD" | "CKB" | "RUSD" | null>(null);
  const [checkoutPeriod, setCheckoutPeriod] = useState<Period>("30d");

  const healthStats = snapshot.periods[healthPeriod];
  const revenueStats = snapshot.periods[revenuePeriod];
  const checkoutStats = snapshot.periods[checkoutPeriod];

  const healthPct = sharePercent(
    healthStats.checkoutsPaid,
    healthStats.finished
  );
  const firstTryPct = sharePercent(
    healthStats.paidFirstTry,
    healthStats.finished
  );

  const outcomes = [
    { label: "Created", value: healthStats.checkouts },
    { label: "Paid", value: healthStats.checkoutsPaid },
    { label: "Returned", value: healthStats.refunds },
    { label: "Expired or failed", value: healthStats.expiredOrFailed },
  ];

  // Per-asset Y-axis scaling for Revenue chart (never sums mixed denominations)
  const activeRevenueAssets = (
    [
      (revenueStats.revenueByAsset.SUSD ?? 0) > 0 ? "SUSD" : null,
      (revenueStats.revenueByAsset.CUSD ?? 0) > 0 ? "CUSD" : null,
      revenueStats.revenueByAsset.CKB > 0 ? "CKB" : null,
      revenueStats.revenueByAsset.RUSD > 0 ? "RUSD" : null,
    ].filter(Boolean) as Array<"SUSD" | "CUSD" | "CKB" | "RUSD">
  );
  const selectedRevenueAsset: "SUSD" | "CUSD" | "CKB" | "RUSD" =
    revenueAsset && activeRevenueAssets.includes(revenueAsset)
      ? revenueAsset
      : activeRevenueAssets[0] ?? "CKB";
  const getSeriesAssetValue = (
    pt: (typeof revenueStats.series)[number],
    assetKey: "SUSD" | "CUSD" | "CKB" | "RUSD"
  ) => {
    if (assetKey === "SUSD") return pt.susd ?? 0;
    if (assetKey === "CUSD") return pt.cusd ?? 0;
    if (assetKey === "RUSD") return pt.rusd;
    return pt.ckb;
  };
  const revenueValues = revenueStats.series.map((pt) =>
    getSeriesAssetValue(pt, selectedRevenueAsset)
  );
  const maxRevenue = Math.max(...revenueValues, 0);
  const revenueAxisMax = maxRevenue > 0 ? Math.ceil(maxRevenue) : 1;
  const revenueAssetRows = revenueStats.assets ?? [];
  const revenueTicks = [1, 0.75, 0.5, 0.25, 0].map((frac) => {
    const val = revenueAxisMax * frac;
    const formatted = formatAssetNumber(val);
    return maxRevenue > 0 && val > 0
      ? `${formatted} ${selectedRevenueAsset}`
      : formatted;
  });

  // Dynamic Y-axis scaling for Checkouts vs paid chart
  const maxCheckoutCount = Math.max(
    ...checkoutStats.series.map((pt) => Math.max(pt.created, pt.paid)),
    0
  );
  const checkoutAxisMax = Math.max(1, maxCheckoutCount);
  const checkoutTicks =
    checkoutAxisMax <= 1
      ? ["1", "0"]
      : [
          String(checkoutAxisMax),
          String(Math.ceil(checkoutAxisMax / 2)),
          "0",
        ];

  const totalAssetPayments = snapshot.assets.reduce(
    (sum, row) => sum + row.payments,
    0
  );

  return (
    <>
      <PageHeader
        title="Overview"
        description="Sales, revenue, checkouts and the Fiber assets your customers pay with."
        action={
          <Link
            href="/app/products/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-control bg-accent px-3.5 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            <Icon name="plus" className="size-4" />
            New product
          </Link>
        }
      />

      <div className="flex flex-col gap-4 sm:gap-5">
        {/* Row 1: Payment health + Paid revenue */}
        <div className="grid gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
            <CardHeading
              icon="activity"
              tint="teal"
              title="Sales health"
              description="How many checkouts end in a completed Fiber sale."
              aside={
                <PeriodTabs
                  value={healthPeriod}
                  onChange={setHealthPeriod}
                  label="Sales health period"
                />
              }
            />

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="flex h-12 items-center gap-2.5">
                  <span className="font-heading text-4xl font-semibold tracking-tight tabular-nums text-fg">
                    {healthStats.finished > 0 ? `${healthPct}%` : "—"}
                  </span>
                  <Chip
                    tone={
                      healthStats.finished === 0
                        ? "muted"
                        : healthPct >= 60
                          ? "success"
                          : healthPct >= 30
                            ? "muted"
                            : "warn"
                    }
                  >
                    {healthStats.finished === 0
                      ? "no data"
                      : healthPct >= 60
                        ? "healthy"
                        : healthPct >= 30
                          ? "moderate"
                          : "low"}
                  </Chip>
                </p>
                <p className="mt-1 text-[13px] text-muted">
                  {healthStats.finished} finished{" "}
                  {healthStats.finished === 1 ? "checkout" : "checkouts"}
                </p>
              </div>

              <div className="w-full sm:w-60">
                <p className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="text-muted">Paid on the first try</span>
                  <span className="font-semibold tabular-nums text-fg">
                    {firstTryPct}%
                  </span>
                </p>
                <div
                  role="progressbar"
                  aria-label="Paid on the first try"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={firstTryPct}
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-500"
                    style={{ width: `${firstTryPct}%` }}
                  />
                </div>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-line bg-line sm:grid-cols-4">
              {outcomes.map((outcome) => (
                <div
                  key={outcome.label}
                  className="flex flex-col-reverse gap-0.5 bg-surface px-4 py-3"
                >
                  <dt className="text-[13px] text-muted">{outcome.label}</dt>
                  <dd className="font-heading text-lg font-semibold tracking-tight tabular-nums text-fg">
                    {outcome.value}
                  </dd>
                </div>
              ))}
            </dl>

            <DailyRhythm heatmap={snapshot.heatmap} />
          </Card>

          <Card className="flex min-w-0 flex-col gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[13px] font-medium text-muted">Revenue</p>
                  <Chip tone={revenueStats.checkoutsPaid > 0 ? "success" : "muted"}>
                    {revenueStats.checkoutsPaid > 0 ? "live" : "steady"}
                  </Chip>
                </div>
                <div className="mt-1.5">
                  <StackedAssetTotals
                    totals={revenueStats.revenueByAsset}
                    size="hero"
                  />
                </div>
              </div>
              <PeriodTabs
                value={revenuePeriod}
                onChange={setRevenuePeriod}
                label="Revenue period"
              />
            </div>

            {revenueAssetRows.length > 0 ? (
              <div className="overflow-hidden rounded-[12px] border border-line bg-surface-2">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-line text-[11px] text-muted">
                      <th scope="col" className="px-3 py-1.5 font-medium">
                        Asset
                      </th>
                      <th scope="col" className="px-3 py-1.5 text-center font-medium">
                        Payments
                      </th>
                      <th scope="col" className="px-3 py-1.5 text-right font-medium">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {revenueAssetRows.map((row) => (
                      <tr key={row.asset}>
                        <td className="px-3 py-1.5 font-semibold text-fg">
                          {row.asset}
                        </td>
                        <td className="px-3 py-1.5 text-center tabular-nums text-muted">
                          {row.payments}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-fg">
                          {row.amountDisplay}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {activeRevenueAssets.length > 1 ? (
              <div
                role="tablist"
                aria-label="Revenue chart asset"
                className="flex flex-wrap items-center gap-1.5"
              >
                {activeRevenueAssets.map((assetKey) => {
                  const isSelected = assetKey === selectedRevenueAsset;
                  return (
                    <button
                      key={assetKey}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setRevenueAsset(assetKey)}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                        isSelected
                          ? "border-accent bg-accent text-accent-ink"
                          : "border-line bg-surface-2 text-muted hover:text-fg"
                      }`}
                    >
                      {assetKey}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="relative flex flex-1 flex-col justify-end pt-1">
              <div
                className={`relative flex flex-col justify-between ${
                  revenueAssetRows.length > 0 ? "h-[146px]" : "h-[200px]"
                }`}
              >
                {revenueTicks.map((tick, idx) => (
                  <div
                    key={`${idx}-${tick}`}
                    className="flex items-center gap-3 text-[11px] tabular-nums text-muted"
                  >
                    <span className="w-14 shrink-0 text-right">{tick}</span>
                    <div
                      className={`h-px flex-1 ${
                        idx === revenueTicks.length - 1
                          ? "h-[2px] bg-crypto-accent"
                          : "border-t border-dashed border-line"
                      }`}
                    />
                  </div>
                ))}

                {maxRevenue > 0 ? (
                  <div className="pointer-events-none absolute inset-y-2 left-[68px] right-0 flex items-stretch justify-between gap-2 px-1">
                    {revenueStats.series.map((pt) => {
                      const val = getSeriesAssetValue(pt, selectedRevenueAsset);
                      const maxBarPx = revenueAssetRows.length > 0 ? 126 : 180;
                      const barHeightPx =
                        val > 0
                          ? Math.max(10, Math.round((val / revenueAxisMax) * maxBarPx))
                          : 0;
                      return (
                        <div
                          key={pt.label}
                          className="flex flex-1 flex-col items-center justify-end"
                        >
                          {val > 0 ? (
                            <div
                              title={`${pt.label}: ${formatAssetNumber(val)} ${selectedRevenueAsset}`}
                              className="pointer-events-auto w-full max-w-[34px] rounded-t-[6px] bg-crypto-accent opacity-90 transition-opacity hover:opacity-100"
                              style={{ height: `${barHeightPx}px` }}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-14">
                    <span className="rounded bg-surface px-2.5 py-0.5 text-[13px] text-muted">
                      Revenue appears here after your first sale.
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-2.5 flex justify-between pl-[68px] text-[11px] text-muted">
                {revenueStats.series.map((pt) => (
                  <span key={pt.label}>{pt.label}</span>
                ))}
              </div>
            </div>
          </Card>
        </div>

        {/* Row 2: 4 KPI Cards */}
        <div className="grid auto-rows-fr grid-cols-2 gap-4 sm:gap-5 xl:grid-cols-4">
          <KpiCard
            icon="trendUp"
            tint="teal"
            label="Revenue | 7 days"
            value={<StackedAssetTotals totals={snapshot.kpis.revenueByAsset} size="kpi" />}
            chip={
              <Chip tone={snapshot.kpis.paidPayments > 0 ? "success" : "muted"}>
                {snapshot.kpis.paidPayments > 0 ? "live" : "steady"}
              </Chip>
            }
          />
          <KpiCard
            icon="payments"
            tint="accent"
            label="Sales"
            value={snapshot.kpis.paidPayments}
            chip={
              <Chip tone={snapshot.kpis.paidPayments > 0 ? "success" : "muted"}>
                {snapshot.kpis.paidPayments > 0 ? "live" : "steady"}
              </Chip>
            }
          />
          <KpiCard
            icon="digital"
            tint="teal"
            label="Digital unlocks | 7 days"
            value={snapshot.kpis.digitalUnlocks}
            chip={<Chip tone="muted">steady</Chip>}
          />
          <KpiCard
            icon="links"
            tint="accent"
            label="Active products"
            value={snapshot.kpis.activeProducts}
            chip={
              snapshot.kpis.activeProducts > 0 ? (
                <Chip tone="success">live</Chip>
              ) : (
                <Chip tone="muted">none</Chip>
              )
            }
          />
        </div>

        {/* Row 3: Revenue by Fiber asset + Checkouts vs paid */}
        <div className="grid gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <Card className="flex min-w-0 flex-col gap-4 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-crypto-bg text-crypto-accent">
                <Icon name="asset" className="size-[18px]" />
              </span>
              <div>
                <p className="text-[13px] font-medium text-muted">
                  Revenue by Fiber asset
                </p>
                <p className="mt-1 font-heading text-2xl font-semibold tracking-tight tabular-nums text-fg">
                  {snapshot.assets.length}{" "}
                  {snapshot.assets.length === 1 ? "asset" : "assets"}
                </p>
                <p className="mt-1 text-[12px] text-muted">Last 30 days</p>
              </div>
            </div>

            {snapshot.assets.length > 0 ? (
              <ul className="flex flex-1 flex-col gap-3">
                {snapshot.assets.map((row) => {
                  const pct = sharePercent(row.payments, totalAssetPayments);
                  return (
                    <li
                      key={row.asset}
                      className="rounded-[14px] border border-line bg-surface-2 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[13px] font-semibold text-fg">
                            {row.asset}
                          </p>
                          <p className="text-[11.5px] text-muted">{row.rail}</p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="text-[13.5px] font-semibold text-fg">
                            {row.amountDisplay}
                          </p>
                          <p className="text-[11.5px] text-muted">
                            {row.payments}{" "}
                            {row.payments === 1 ? "sale" : "sales"} | {pct}%
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-crypto-accent"
                          style={{ width: `${Math.max(6, pct)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex min-h-[160px] flex-1 items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/30 px-4 text-center text-[13px] text-muted">
                No sales in the last 30 days.
              </div>
            )}
          </Card>

          <Card className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-accent-container text-accent-text">
                  <Icon name="payments" className="size-[18px]" />
                </span>
                <div>
                  <p className="text-[13px] font-medium text-muted">
                    Checkouts vs paid
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="font-heading text-2xl font-semibold tracking-tight tabular-nums text-fg">
                      {checkoutStats.checkoutsPaid} paid
                    </span>
                    <Chip
                      tone={checkoutStats.checkoutsPaid > 0 ? "success" : "muted"}
                    >
                      {checkoutStats.checkoutsPaid > 0 ? "live" : "steady"}
                    </Chip>
                  </div>
                </div>
              </div>
              <PeriodTabs
                value={checkoutPeriod}
                onChange={setCheckoutPeriod}
                label="Checkouts vs paid period"
              />
            </div>

            <div className="relative flex flex-1 flex-col justify-between pt-2">
              <div className="relative flex h-[176px] flex-col justify-between">
                {checkoutTicks.map((tick, idx) => (
                  <div
                    key={`${idx}-${tick}`}
                    className="flex items-center gap-3 text-[11px] tabular-nums text-muted"
                  >
                    <span className="w-5 shrink-0 text-right">{tick}</span>
                    <div className="h-px flex-1 border-t border-dashed border-line" />
                  </div>
                ))}

                {maxCheckoutCount > 0 ? (
                  <div className="pointer-events-none absolute inset-y-2 left-8 right-0 flex items-stretch justify-between gap-2 px-1">
                    {checkoutStats.series.map((pt) => {
                      const createdPx =
                        pt.created > 0
                          ? Math.max(
                              10,
                              Math.round((pt.created / checkoutAxisMax) * 154)
                            )
                          : 0;
                      const paidPx =
                        pt.paid > 0
                          ? Math.max(
                              10,
                              Math.round((pt.paid / checkoutAxisMax) * 154)
                            )
                          : 0;
                      return (
                        <div
                          key={pt.label}
                          className="flex flex-1 items-end justify-center gap-1"
                        >
                          {pt.created > 0 ? (
                            <div
                              title={`${pt.label}: ${pt.created} created`}
                              className="pointer-events-auto w-3 rounded-t-[4px] bg-line transition-[height,background-color]"
                              style={{ height: `${createdPx}px` }}
                            />
                          ) : null}
                          {pt.paid > 0 ? (
                            <div
                              title={`${pt.label}: ${pt.paid} paid`}
                              className="pointer-events-auto w-3 rounded-t-[4px] bg-crypto-accent transition-[height,background-color]"
                              style={{ height: `${paidPx}px` }}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-6">
                    <span className="text-[13px] text-muted">
                      Checkouts appear here after the first one is created.
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-2 flex justify-between pl-8 text-[11px] text-muted">
                {checkoutStats.series.map((pt) => (
                  <span key={pt.label}>{pt.label}</span>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-4 text-[12px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-line" />
                  Checkouts created ({PERIOD_LABELS[checkoutPeriod]})
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-crypto-accent" />
                  Paid
                </span>
              </div>
            </div>
          </Card>
        </div>

        {/* Row 4: Latest payments */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-fg">Latest sales</h2>
            <p className="text-[13px] text-muted">
              {snapshot.latestPayments.length}{" "}
              {snapshot.latestPayments.length === 1 ? "payment" : "payments"}
            </p>
          </div>
          <OrdersTable initialRows={snapshot.latestPayments} />
        </Card>
      </div>
    </>
  );
}
