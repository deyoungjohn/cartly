"use client";

import Link from "next/link";
import { useState } from "react";
import { KpiCard } from "@/components/dashboard/kpi-card";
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
  formatUsd,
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
            Paid payments across the last year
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

      <div className="flex flex-col gap-1.5 overflow-x-auto">
        <div className="flex min-w-[460px] gap-2">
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
              aria-label={`${heatmap.total} paid payments in the last ${heatmap.weeks.length} weeks`}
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
          className="relative ml-9 h-3.5 min-w-[430px] text-[11px] leading-none text-muted"
        >
          {heatmap.months.map((month) => (
            <span
              key={month.label}
              className="absolute top-0"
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

  return (
    <>
      <PageHeader
        title="Overview"
        description="Payments, revenue, checkouts and the Fiber assets your customers pay with."
        action={
          <Link
            href="/app/products/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-control bg-accent px-3.5 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            <Icon name="plus" className="size-4" />
            New payment link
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
              title="Payment health"
              description="How many checkouts end in a paid Fiber payment."
              aside={
                <PeriodTabs
                  value={healthPeriod}
                  onChange={setHealthPeriod}
                  label="Payment health period"
                />
              }
            />

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="flex h-12 items-center gap-2.5">
                  <span className="font-heading text-4xl font-semibold tracking-tight tabular-nums text-fg">
                    {healthStats.finished > 0 ? `${healthPct}%` : "—"}
                  </span>
                  <Chip tone={healthStats.finished > 0 ? "success" : "muted"}>
                    {healthStats.finished > 0 ? "healthy" : "no data"}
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

          <Card className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-muted">Paid revenue</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="font-heading text-3xl font-semibold tracking-tight tabular-nums text-fg">
                    {formatUsd(revenueStats.revenueUsd)}
                  </span>
                  <Chip tone="muted">steady</Chip>
                </div>
              </div>
              <PeriodTabs
                value={revenuePeriod}
                onChange={setRevenuePeriod}
                label="Paid revenue period"
              />
            </div>

            <div className="relative flex flex-1 flex-col justify-between pt-4">
              <div className="relative flex flex-1 flex-col justify-between min-h-[210px]">
                {["$1", "$0.75", "$0.5", "$0.25", "$0"].map((tick, idx) => (
                  <div
                    key={tick}
                    className="flex items-center gap-3 text-[11px] tabular-nums text-muted"
                  >
                    <span className="w-8 text-right">{tick}</span>
                    <div
                      className={`h-px flex-1 ${
                        idx === 4
                          ? "h-[2px] bg-crypto-accent"
                          : "border-t border-dashed border-line"
                      }`}
                    />
                  </div>
                ))}
                {revenueStats.revenueUsd === 0 ? (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-10">
                    <span className="rounded bg-surface px-2.5 py-0.5 text-[13px] text-muted">
                      Revenue appears here after the first paid payment.
                    </span>
                  </div>
                ) : null}
              </div>
              <div className="mt-2.5 flex justify-between pl-11 text-[11px] text-muted">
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
            label="Revenue · 7 days"
            value={formatUsd(snapshot.kpis.revenueUsd)}
            chip={<Chip tone="muted">steady</Chip>}
          />
          <KpiCard
            icon="payments"
            tint="accent"
            label="Paid payments · 7 days"
            value={snapshot.kpis.paidPayments}
            chip={<Chip tone="muted">steady</Chip>}
          />
          <KpiCard
            icon="digital"
            tint="teal"
            label="Digital unlocks · 7 days"
            value={snapshot.kpis.digitalUnlocks}
            chip={<Chip tone="muted">steady</Chip>}
          />
          <KpiCard
            icon="shipping"
            tint="accent"
            label="Pending shipments"
            value={snapshot.kpis.pendingShipments}
            chip={
              snapshot.kpis.pendingShipments > 0 ? (
                <Chip tone="warn">to ship</Chip>
              ) : (
                <Chip tone="muted">clear</Chip>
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

            <div className="flex min-h-[160px] flex-1 items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/30 px-4 text-center text-[13px] text-muted">
              No paid payments in the last 30 days.
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-control border border-line bg-surface text-[13px] font-medium text-muted opacity-60"
              >
                <Icon name="arrowLeft" className="size-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-control border border-line bg-surface text-[13px] font-medium text-muted opacity-60"
              >
                Next
                <Icon name="arrowRight" className="size-3.5" />
              </button>
            </div>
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
                    <Chip tone="muted">steady</Chip>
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
              <div className="relative flex min-h-[170px] flex-1 flex-col justify-between">
                {["1", "0"].map((tick) => (
                  <div
                    key={tick}
                    className="flex items-center gap-3 text-[11px] tabular-nums text-muted"
                  >
                    <span className="w-4 text-right">{tick}</span>
                    <div className="h-px flex-1 border-t border-dashed border-line" />
                  </div>
                ))}
                {checkoutStats.checkouts === 0 ? (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-6">
                    <span className="text-[13px] text-muted">
                      Checkouts appear here after the first one is created.
                    </span>
                  </div>
                ) : null}
              </div>
              <div className="mt-2 flex justify-between pl-7 text-[11px] text-muted">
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
            <h2 className="text-[15px] font-semibold text-fg">Latest payments</h2>
            <p className="text-[13px] text-muted">
              {snapshot.latestPayments.length}{" "}
              {snapshot.latestPayments.length === 1 ? "payment" : "payments"}
            </p>
          </div>
          <div className="flex min-h-[160px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-fg">No payments yet</p>
            <p className="mt-1 max-w-md text-[13px] text-muted">
              Create a digital or physical product link; Fiber payments appear
              here as soon as a customer opens the checkout.
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
