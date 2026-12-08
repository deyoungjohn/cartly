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
  type PayoutRow,
  type PayoutsSnapshot,
} from "@/lib/dashboard/mock-data";

export function PayoutsView({ snapshot }: { snapshot: PayoutsSnapshot }) {
  const [period, setPeriod] = useState<Period>("30d");
  const [csv, setCsv] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<PayoutRow[]>(snapshot.rows);

  const periodData = snapshot.periods[period];
  const pendingCount =
    snapshot.pending + rows.filter((r) => r.status === "WAITING").length;

  const handleCreatePayouts = () => {
    setError(null);
    const lines = csv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const parsed: PayoutRow[] = [];
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(",").map((p) => p.trim());
      if (parts.length !== 3) {
        setError(`Line ${i + 1}: expected recipient,asset,amount`);
        return;
      }
      const [recipient, rawAsset, rawAmount] = parts;
      const asset = rawAsset.toUpperCase();
      if (asset !== "RUSD" && asset !== "CKB") {
        setError(`Line ${i + 1}: asset must be RUSD or CKB`);
        return;
      }
      if (!/^\d+(?:\.\d{1,8})?$/.test(rawAmount) || Number(rawAmount) <= 0) {
        setError(`Line ${i + 1}: invalid positive amount`);
        return;
      }
      parsed.push({
        id: `pay_${Date.now()}_${i}`,
        recipient,
        asset,
        amountDisplay: Number(rawAmount).toFixed(2),
        kind: "Payout",
        status: "WAITING",
        createdAt: new Date().toISOString(),
      });
    }

    setRows((prev) => [...parsed, ...prev]);
    setCsv("");
  };

  return (
    <>
      <PageHeader
        title="Refunds & payouts"
        description="Money only ever leaves from your own Fiber node: Cartly prepares each RUSD/CKB transfer and you approve it before settlement."
      />

      <div className="flex flex-col gap-4 sm:gap-5">
        {/* Top Row: 4 KPI Cards */}
        <div className="grid auto-rows-fr grid-cols-2 gap-4 sm:gap-5 xl:grid-cols-4">
          <KpiCard
            icon="wallet"
            tint="accent"
            label="Waiting for approval"
            value={pendingCount}
            chip={
              pendingCount > 0 ? (
                <Chip tone="warn">approve</Chip>
              ) : (
                <Chip tone="muted">clear</Chip>
              )
            }
          />
          <KpiCard
            icon="check"
            tint="success"
            label="Completed"
            value={snapshot.completed}
          />
          <KpiCard
            icon="alert"
            tint="accent"
            label="Failed"
            value={snapshot.failed}
            chip={
              snapshot.failed > 0 ? (
                <Chip tone="danger">needs review</Chip>
              ) : null
            }
          />
          <KpiCard
            icon="trendUp"
            tint="teal"
            label="Sent in total"
            value={formatUsd(snapshot.sentTotalUsd)}
          />
        </div>

        {/* Middle Row: Sent from your Fiber node + New payouts */}
        <div className="grid gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
            <CardHeading
              icon="payouts"
              tint="teal"
              title="Sent from your Fiber node"
              description="Completed transfers, valued at settlement."
              aside={
                <PeriodTabs
                  value={period}
                  onChange={setPeriod}
                  label="Sent transfers period"
                />
              }
            />

            <div>
              <p className="font-heading text-3xl font-semibold tracking-tight tabular-nums text-fg">
                {formatUsd(periodData.totalUsd)}
              </p>
              <p className="mt-1 text-[13px] text-muted">
                {periodData.count} transfers completed in the last{" "}
                {PERIOD_LABELS[period]}
              </p>
            </div>

            <div className="relative flex flex-1 flex-col justify-between pt-2">
              <div className="relative flex min-h-[160px] flex-1 flex-col justify-between">
                {["$1", "$0.75", "$0.5", "$0.25", "$0"].map((tick) => (
                  <div
                    key={tick}
                    className="flex items-center gap-3 text-[11px] tabular-nums text-muted"
                  >
                    <span className="w-8 text-right">{tick}</span>
                    <div className="h-px flex-1 border-t border-dashed border-line" />
                  </div>
                ))}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-10">
                  <span className="rounded bg-surface px-2.5 py-0.5 text-[13px] text-muted">
                    Completed refunds and payouts appear here.
                  </span>
                </div>
              </div>
              <div className="mt-2 flex justify-between pl-11 text-[11px] text-muted">
                {periodData.labels.map((label) => (
                  <span key={label}>{label}</span>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-4 text-[12px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-accent" />
                  Payouts
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-warn" />
                  Refunds
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-crypto-accent" />
                  Channel closes
                </span>
              </div>
            </div>
          </Card>

          <Card className="flex min-w-0 flex-col gap-4 p-5 sm:p-6">
            <CardHeading
              icon="plus"
              tint="accent"
              title="New payouts"
              description="Paste one payout per line."
            />
            <p className="text-[13px] leading-relaxed text-muted">
              Each line is{" "}
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">
                recipient,asset,amount
              </code>
              . Recipient can be a Fiber node pubkey, invoice, or{" "}
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">
                ckt1...
              </code>{" "}
              address, and asset is{" "}
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">
                RUSD
              </code>{" "}
              or{" "}
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">
                CKB
              </code>
              . Every row is validated before any payout is queued for approval.
            </p>

            <label className="flex flex-1 flex-col">
              <span className="sr-only">Payout rows</span>
              <textarea
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
                placeholder="ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq...,RUSD,25.00"
                spellCheck={false}
                className="min-h-32 flex-1 resize-none rounded-control border border-line bg-bg/60 p-3 font-mono text-[13px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </label>

            {error ? (
              <p className="text-[13px] font-medium text-danger">{error}</p>
            ) : null}

            <div>
              <button
                type="button"
                onClick={handleCreatePayouts}
                disabled={!csv.trim()}
                className="inline-flex h-10 w-full items-center justify-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                Create payouts
              </button>
            </div>
          </Card>
        </div>

        {/* Bottom Row: Refunds & payouts table */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-fg">
              Refunds & payouts
            </h2>
            <p className="text-[13px] text-muted">
              {rows.length} {rows.length === 1 ? "transfer" : "transfers"}
            </p>
          </div>

          {rows.length === 0 ? (
            <div className="flex min-h-[160px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-10 text-center">
              <p className="text-[14px] font-semibold text-fg">
                No refunds or payouts yet
              </p>
              <p className="mt-1 max-w-md text-[13px] text-muted">
                Refund a settled sale from its page, or create batch Fiber
                payouts above.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-line text-[12px] text-muted">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Recipient</th>
                    <th className="py-2.5 pr-4 font-medium">Kind</th>
                    <th className="py-2.5 pr-4 font-medium">Amount</th>
                    <th className="py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-3 pr-4 font-mono text-fg">
                        {row.recipient.length > 28
                          ? `${row.recipient.slice(0, 18)}…${row.recipient.slice(-6)}`
                          : row.recipient}
                      </td>
                      <td className="py-3 pr-4 text-muted">{row.kind}</td>
                      <td className="py-3 pr-4 font-semibold tabular-nums text-fg">
                        {row.amountDisplay} {row.asset}
                      </td>
                      <td className="py-3">
                        <Chip
                          tone={
                            row.status === "COMPLETED"
                              ? "success"
                              : row.status === "FAILED"
                                ? "danger"
                                : "warn"
                          }
                        >
                          {row.status === "WAITING"
                            ? "Waiting for approval"
                            : row.status}
                        </Chip>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
