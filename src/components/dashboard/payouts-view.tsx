"use client";

import Link from "next/link";
import { useState } from "react";
import { KpiCard, StackedAssetTotals } from "@/components/dashboard/kpi-card";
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
  formatAssetNumber,
  formatAssetTotals,
  type PayoutsSnapshot,
} from "@/lib/dashboard/mock-data";

export function PayoutsView({
  snapshot: initialSnapshot,
}: {
  snapshot: PayoutsSnapshot;
}) {
  const [snapshot, setSnapshot] = useState<PayoutsSnapshot>(initialSnapshot);
  const [period, setPeriod] = useState<Period>("30d");
  const [csv, setCsv] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const periodData = snapshot.periods[period];
  const rows = snapshot.rows;

  const seriesValues = periodData.series.map((pt) => pt.ckb + pt.rusd);
  const maxSent = Math.max(...seriesValues, 0);
  const axisMax = maxSent > 0 ? Math.ceil(maxSent) : 1;
  const primaryAsset =
    periodData.sentByAsset.RUSD > 0 && periodData.sentByAsset.CKB === 0
      ? "RUSD"
      : periodData.sentByAsset.CKB > 0 && periodData.sentByAsset.RUSD === 0
        ? "CKB"
        : null;
  const yTicks = [1, 0.75, 0.5, 0.25, 0].map((frac) => {
    const val = axisMax * frac;
    const formatted = formatAssetNumber(val);
    return primaryAsset && val > 0 ? `${formatted} ${primaryAsset}` : formatted;
  });

  const handleCreatePayouts = async () => {
    setError(null);
    setNotice(null);
    if (!csv.trim()) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        created?: number;
        snapshot?: PayoutsSnapshot;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not queue payouts.");
        return;
      }
      if (data.snapshot) {
        setSnapshot(data.snapshot);
      }
      setCsv("");
      setNotice(
        `Queued ${data.created ?? 1} ${
          (data.created ?? 1) === 1 ? "payout" : "payouts"
        } for Fiber approval.`
      );
    } catch {
      setError("Network error while queuing payouts.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveAndSend = async (payoutId: string) => {
    setError(null);
    setNotice(null);
    setExecutingId(payoutId);
    try {
      const res = await fetch(`/api/payouts/${payoutId}/execute`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        explorerUrl?: string;
        status?: string;
        snapshot?: PayoutsSnapshot;
      };
      if (data.snapshot) {
        setSnapshot(data.snapshot);
      }
      if (!res.ok) {
        setError(data.error ?? "Fiber payout dispatch failed.");
        return;
      }
      setNotice("Fiber payout settled on Nervos Fiber Network.");
    } catch {
      setError("Network error while dispatching Fiber payout.");
    } finally {
      setExecutingId(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Refunds & payouts"
        description="Queue and approve RUSD/CKB transfers dispatched over Nervos Fiber Network send_payment RPC."
      />

      <div className="flex flex-col gap-4 sm:gap-5">
        {/* Honest Custody & Node Mode Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-surface-2/40 px-4 py-3 text-[12.5px] text-muted">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={snapshot.usingCustomFnn ? "success" : "teal"}>
              {snapshot.usingCustomFnn
                ? "Self-Hosted FNN (Non-Custodial)"
                : "Managed Pudge Testnet Relay"}
            </Chip>
            <span>
              {snapshot.usingCustomFnn
                ? "Payouts dispatch directly from your configured Bring-Your-Own Fiber Node RPC."
                : "Payouts currently route through Cartly's hosted Pudge testnet Fiber node. Connect your own HTTPS Fiber Node RPC in Settings for full self-custody."}
            </span>
          </div>
          <Link
            href="/app/settings"
            className="shrink-0 font-semibold text-accent-text hover:underline"
          >
            Configure node
          </Link>
        </div>

        {/* Top Row: 4 KPI Cards */}
        <div className="grid auto-rows-fr grid-cols-2 gap-4 sm:gap-5 xl:grid-cols-4">
          <KpiCard
            icon="wallet"
            tint="accent"
            label="Waiting for approval"
            value={snapshot.pending}
            chip={
              snapshot.pending > 0 ? (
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
            value={<StackedAssetTotals totals={snapshot.sentByAsset} size="kpi" />}
          />
        </div>

        {/* Middle Row: Sent from Fiber node + New payouts */}
        <div className="grid gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
            <CardHeading
              icon="payouts"
              tint="teal"
              title="Sent from Fiber node"
              description="Completed transfers settled over Fiber channels."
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
                <StackedAssetTotals totals={periodData.sentByAsset} size="hero" />
              </p>
              <p className="mt-1 text-[13px] text-muted">
                {periodData.count}{" "}
                {periodData.count === 1 ? "transfer" : "transfers"} completed in
                the last {PERIOD_LABELS[period]}
              </p>
            </div>

            <div className="relative flex flex-1 flex-col justify-between pt-2">
              <div className="relative flex min-h-[160px] flex-1 flex-col justify-between">
                {yTicks.map((tick, idx) => (
                  <div
                    key={`${idx}-${tick}`}
                    className="flex items-center gap-3 text-[11px] tabular-nums text-muted"
                  >
                    <span className="w-14 shrink-0 text-right">{tick}</span>
                    <div className="h-px flex-1 border-t border-dashed border-line" />
                  </div>
                ))}

                {maxSent > 0 ? (
                  <div className="pointer-events-none absolute inset-y-2 left-[68px] right-0 flex items-end justify-between gap-2 px-1">
                    {periodData.series.map((pt) => {
                      const val = pt.ckb + pt.rusd;
                      const heightPct =
                        val > 0
                          ? Math.max(8, Math.round((val / axisMax) * 100))
                          : 0;
                      return (
                        <div
                          key={pt.label}
                          className="flex h-full flex-1 flex-col items-center justify-end"
                        >
                          {val > 0 ? (
                            <div
                              title={`${pt.label}: ${formatAssetTotals({
                                CKB: pt.ckb,
                                RUSD: pt.rusd,
                              })}`}
                              className="pointer-events-auto w-full max-w-[34px] rounded-t-[6px] bg-accent opacity-90 transition-opacity hover:opacity-100"
                              style={{ height: `${heightPct}%` }}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-14">
                    <span className="rounded bg-surface px-2.5 py-0.5 text-[13px] text-muted">
                      Completed refunds and payouts appear here.
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-2 flex justify-between pl-[68px] text-[11px] text-muted">
                {periodData.labels.map((label) => (
                  <span key={label}>{label}</span>
                ))}
              </div>
            </div>
          </Card>

          <Card className="flex min-w-0 flex-col gap-4 p-5 sm:p-6">
            <CardHeading
              icon="plus"
              tint="accent"
              title="New payouts"
              description="Paste one Fiber payout per line."
            />
            <p className="text-[13px] leading-relaxed text-muted">
              Each line is{" "}
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">
                recipient,asset,amount
              </code>
              . Use a Fiber invoice (
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">
                fibt1…
              </code>
              ) or Fiber node pubkey (
              <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-fg">
                02…/03…
              </code>
              ) for live keysend settlement. Rows are persisted in PostgreSQL
              and dispatched only when you click <strong>Approve &amp; send</strong>.
            </p>

            <label className="flex flex-1 flex-col">
              <span className="sr-only">Payout rows</span>
              <textarea
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
                placeholder="fibt1...,CKB,5.00"
                spellCheck={false}
                className="min-h-32 flex-1 resize-none rounded-control border border-line bg-bg/60 p-3 font-mono text-[13px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </label>

            {error ? (
              <p role="alert" className="text-[13px] font-medium text-danger">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p role="status" className="text-[13px] font-medium text-success">
                {notice}
              </p>
            ) : null}

            <div>
              <button
                type="button"
                onClick={() => void handleCreatePayouts()}
                disabled={submitting || !csv.trim()}
                className="inline-flex h-10 w-full items-center justify-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {submitting ? "Saving…" : "Queue payouts"}
              </button>
            </div>
          </Card>
        </div>

        {/* Bottom Row: Refunds & payouts table */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-fg">
              Refunds &amp; payouts
            </h2>
            <p className="text-[13px] text-muted">
              {rows.length} {rows.length === 1 ? "transfer" : "transfers"}
            </p>
          </div>

          {rows.length === 0 ? (
            <div className="flex min-h-[160px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-10 text-center">
              <p className="text-[14px] font-semibold text-fg">
                No payouts or refunds yet
              </p>
              <p className="mt-1 max-w-md text-[13px] text-muted">
                Queue a Fiber invoice or keysend pubkey above, then approve it
                to dispatch live over Nervos Fiber Network.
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
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-3 pr-4">
                        <p className="max-w-[260px] truncate font-mono text-[12px] text-fg">
                          {row.recipient}
                        </p>
                        {row.explorerUrl ? (
                          <a
                            href={row.explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent-text hover:underline"
                          >
                            View on Explorer
                          </a>
                        ) : row.errorMessage ? (
                          <p className="max-w-[280px] truncate text-[11px] text-danger">
                            {row.errorMessage}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 text-muted">{row.kind}</td>
                      <td className="py-3 pr-4 font-semibold tabular-nums text-fg">
                        {row.amountDisplay} {row.asset}
                      </td>
                      <td className="py-3 pr-4">
                        <Chip
                          tone={
                            row.status === "COMPLETED"
                              ? "success"
                              : row.status === "WAITING"
                                ? "warn"
                                : "danger"
                          }
                        >
                          {row.status}
                        </Chip>
                      </td>
                      <td className="py-3 text-right">
                        {row.status === "WAITING" ? (
                          <button
                            type="button"
                            disabled={executingId === row.id}
                            onClick={() => void handleApproveAndSend(row.id)}
                            className="inline-flex h-8 items-center rounded-control bg-accent px-3 text-[12px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                          >
                            {executingId === row.id
                              ? "Sending…"
                              : "Approve & send"}
                          </button>
                        ) : (
                          <span className="text-[12px] text-muted">
                            {row.status === "COMPLETED" ? "Settled" : "Failed"}
                          </span>
                        )}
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
