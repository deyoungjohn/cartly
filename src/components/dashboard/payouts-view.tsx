"use client";

import Link from "next/link";
import { useState } from "react";
import { KpiCard, StackedAssetTotals } from "@/components/dashboard/kpi-card";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { MorphSelect } from "@/components/ui/morph-select";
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
  type PayoutsSnapshot,
} from "@/lib/dashboard/mock-data";

export function PayoutsView({
  snapshot: initialSnapshot,
}: {
  snapshot: PayoutsSnapshot;
}) {
  const [snapshot, setSnapshot] = useState<PayoutsSnapshot>(initialSnapshot);
  const [period, setPeriod] = useState<Period>("30d");
  const [entryMode, setEntryMode] = useState<"wallet" | "fiber" | "bulk">("wallet");
  const [walletRecipient, setWalletRecipient] = useState(
    initialSnapshot.savedPayoutWallet ?? ""
  );
  const [fiberRecipient, setFiberRecipient] = useState(
    initialSnapshot.defaultRecipient ?? ""
  );
  const [asset, setAsset] = useState<"CKB" | "SUSD" | "CUSD" | "RUSD">(() => {
    const avail = initialSnapshot.availableByAsset;
    if ((avail?.SUSD ?? 0) > 0) return "SUSD";
    if ((avail?.CUSD ?? 0) > 0) return "CUSD";
    if ((avail?.CKB ?? 0) > 0) return "CKB";
    if ((avail?.RUSD ?? 0) > 0) return "RUSD";
    return "CKB";
  });
  const [amount, setAmount] = useState("");
  const [csv, setCsv] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [chartAsset, setChartAsset] = useState<"SUSD" | "CUSD" | "CKB" | "RUSD" | null>(null);
  const periodData = snapshot.periods[period];
  const rows = snapshot.rows;

  const activeSentAssets = (
    [
      (periodData.sentByAsset.SUSD ?? 0) > 0 ? "SUSD" : null,
      (periodData.sentByAsset.CUSD ?? 0) > 0 ? "CUSD" : null,
      periodData.sentByAsset.CKB > 0 ? "CKB" : null,
      periodData.sentByAsset.RUSD > 0 ? "RUSD" : null,
    ].filter(Boolean) as Array<"SUSD" | "CUSD" | "CKB" | "RUSD">
  );
  const selectedChartAsset: "SUSD" | "CUSD" | "CKB" | "RUSD" =
    chartAsset && activeSentAssets.includes(chartAsset)
      ? chartAsset
      : activeSentAssets[0] ?? "CKB";
  const getPayoutSeriesValue = (
    pt: (typeof periodData.series)[number],
    assetKey: "SUSD" | "CUSD" | "CKB" | "RUSD"
  ) => {
    if (assetKey === "SUSD") return pt.susd ?? 0;
    if (assetKey === "CUSD") return pt.cusd ?? 0;
    if (assetKey === "RUSD") return pt.rusd;
    return pt.ckb;
  };
  const seriesValues = periodData.series.map((pt) =>
    getPayoutSeriesValue(pt, selectedChartAsset)
  );
  const maxSent = Math.max(...seriesValues, 0);
  const axisMax = maxSent > 0 ? Math.ceil(maxSent) : 1;
  const yTicks = [1, 0.75, 0.5, 0.25, 0].map((frac) => {
    const val = axisMax * frac;
    const formatted = formatAssetNumber(val);
    return maxSent > 0 && val > 0 ? `${formatted} ${selectedChartAsset}` : formatted;
  });

  const availableAssets: Array<{
    asset: "CKB" | "SUSD" | "CUSD" | "RUSD";
    amount: number;
  }> = [
    { asset: "SUSD" as const, amount: snapshot.availableByAsset?.SUSD ?? 0 },
    { asset: "CUSD" as const, amount: snapshot.availableByAsset?.CUSD ?? 0 },
    { asset: "CKB" as const, amount: snapshot.availableByAsset?.CKB ?? 0 },
    { asset: "RUSD" as const, amount: snapshot.availableByAsset?.RUSD ?? 0 },
  ].filter((row) => row.amount > 0);

  const selectedAssetAvailable =
    asset === "SUSD"
      ? (snapshot.availableByAsset?.SUSD ?? 0)
      : asset === "CUSD"
        ? (snapshot.availableByAsset?.CUSD ?? 0)
        : asset === "RUSD"
          ? (snapshot.availableByAsset?.RUSD ?? 0)
          : (snapshot.availableByAsset?.CKB ?? 0);

  const handlePrefillAsset = (
    targetAsset: "CKB" | "SUSD" | "CUSD" | "RUSD",
    targetAmount: number
  ) => {
    if (entryMode === "bulk") {
      setEntryMode("wallet");
    }
    setAsset(targetAsset);
    setAmount(String(targetAmount));
    setError(null);
  };

  const handleCreatePayouts = async () => {
    setError(null);
    setNotice(null);

    let payloadCsv = csv.trim();
    if (entryMode === "wallet" || entryMode === "fiber") {
      const r = (entryMode === "wallet" ? walletRecipient : fiberRecipient).trim();
      const a = amount.trim();
      if (!r) {
        setError(
          entryMode === "wallet"
            ? "Enter a Pudge testnet payout wallet address (ckt1…) or save one in Settings."
            : "Paste a Fiber invoice (fibt1…) or Fiber node pubkey (02…/03…)."
        );
        return;
      }
      if (entryMode === "wallet" && !/^ckt1[0-9a-z]{30,160}$/i.test(r)) {
        setError("Direct wallet payouts require a Pudge testnet address starting with ckt1….");
        return;
      }
      if (!/^\d+(\.\d{1,8})?$/.test(a) || Number(a) <= 0) {
        setError("Enter a valid positive withdrawal amount.");
        return;
      }
      payloadCsv = `${r},${asset},${a}`;
    } else if (!payloadCsv) {
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: payloadCsv }),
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
      if (entryMode === "wallet") {
        setAmount("");
      } else if (entryMode === "fiber") {
        setAmount("");
        if (!snapshot.defaultRecipient) {
          setFiberRecipient("");
        }
      } else {
        setCsv("");
      }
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
      setNotice("Payout settled. Click the Explorer link in the table below to verify on-chain.");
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
        description="Withdraw settled CKB, SUSD, and CUSD balances over Nervos Fiber Network."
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

        {/* Available Balance Summary (settled sales minus completed/queued payouts) */}
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-muted">
                Available to withdraw
              </p>
              <p className="mt-0.5 text-[12px] text-muted">
                Settled Fiber sales minus completed and queued payouts. Click any
                asset to prefill the withdrawal form.
              </p>
            </div>
            <Chip tone={availableAssets.length > 0 ? "success" : "muted"}>
              {availableAssets.length > 0 ? "ready" : "settled"}
            </Chip>
          </div>

          {availableAssets.length > 0 ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {availableAssets.map((item) => (
                <button
                  key={item.asset}
                  type="button"
                  onClick={() => handlePrefillAsset(item.asset, item.amount)}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-[14px] border px-4 py-3 text-left transition-colors ${
                    entryMode !== "bulk" && asset === item.asset
                      ? "border-accent bg-surface-2"
                      : "border-line bg-surface hover:bg-surface-2"
                  }`}
                >
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      {item.asset}
                    </p>
                    <p className="mt-0.5 font-heading text-xl font-semibold tabular-nums text-fg">
                      {formatAssetNumber(item.amount)} {item.asset}
                    </p>
                  </div>
                  <span className="rounded-control border border-line bg-surface px-2.5 py-1 text-[11.5px] font-semibold text-accent-text">
                    Withdraw
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-[13px] text-muted">
              No unsettled balance available to withdraw yet. Completed Fiber
              sales appear here automatically.
            </p>
          )}
        </Card>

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

            {activeSentAssets.length > 1 ? (
              <div
                role="tablist"
                aria-label="Sent transfers chart asset"
                className="flex flex-wrap items-center gap-1.5"
              >
                {activeSentAssets.map((assetKey) => {
                  const isSelected = assetKey === selectedChartAsset;
                  return (
                    <button
                      key={assetKey}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setChartAsset(assetKey)}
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
                      const val = getPayoutSeriesValue(pt, selectedChartAsset);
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
                              title={`${pt.label}: ${formatAssetNumber(val)} ${selectedChartAsset}`}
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
              title="New payout"
              description="Queue a Fiber withdrawal, then approve it below."
              aside={
                <div className="inline-flex rounded-full border border-line bg-bg p-0.5 text-[12px]">
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode("wallet");
                      setError(null);
                    }}
                    className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition-colors ${
                      entryMode === "wallet"
                        ? "bg-accent text-accent-ink"
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    My Wallet
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode("fiber");
                      setError(null);
                    }}
                    className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition-colors ${
                      entryMode === "fiber"
                        ? "bg-accent text-accent-ink"
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    Fiber
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode("bulk");
                      setError(null);
                    }}
                    className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition-colors ${
                      entryMode === "bulk"
                        ? "bg-accent text-accent-ink"
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    Bulk CSV
                  </button>
                </div>
              }
            />

            {entryMode === "wallet" || entryMode === "fiber" ? (
              <div className="flex flex-1 flex-col gap-3.5">
                {entryMode === "wallet" ? (
                  <div className="flex flex-col gap-1.5">
                    <FloatingLabelInput
                      id="payout-wallet-recipient"
                      label="Payout wallet address (ckt1…)"
                      value={walletRecipient}
                      onChange={(e) => setWalletRecipient(e.target.value)}
                    />
                    <p className="text-[11.5px] text-muted">
                      {snapshot.savedPayoutWallet
                        ? "Pre-filled from your saved payout wallet in Settings. Settles directly on Nervos Pudge L1."
                        : "Paste any Pudge testnet ckt1… address (JoyID, MetaMask, Rabby, or UTXO Global)."}
                    </p>
                  </div>
                ) : (
                  <FloatingLabelInput
                    id="payout-fiber-recipient"
                    label="Fiber invoice (fibt1…) or node pubkey (02…/03…)"
                    value={fiberRecipient}
                    onChange={(e) => setFiberRecipient(e.target.value)}
                  />
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <MorphSelect
                    label="Asset"
                    value={asset}
                    onChange={(val) =>
                      setAsset(val as "CKB" | "SUSD" | "CUSD" | "RUSD")
                    }
                    options={[
                      { value: "SUSD", label: "SUSD (Stablecoin)" },
                      { value: "CUSD", label: "CUSD (CartlyUSD)" },
                      { value: "CKB", label: "CKB (Nervos Fiber)" },
                      { value: "RUSD", label: "RUSD (Legacy)" },
                    ]}
                  />

                  <div className="relative">
                    <FloatingLabelInput
                      id="payout-amount"
                      label="Amount"
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                    {selectedAssetAvailable > 0 ? (
                      <button
                        type="button"
                        onClick={() => setAmount(String(selectedAssetAvailable))}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-accent-text hover:bg-surface"
                      >
                        Max
                      </button>
                    ) : null}
                  </div>
                </div>

                <p className="text-[12px] leading-relaxed text-muted">
                  {entryMode === "wallet"
                    ? "Queued withdrawals settle directly on Nervos Pudge L1 (min 61 CKB for native CKB; any amount for CUSD/SUSD) once you click Approve & send below."
                    : "Queued payouts are saved in PostgreSQL and dispatched live over Fiber channels only when you click Approve & send below."}
                </p>
              </div>
            ) : (
              <>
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
                  ).
                </p>

                <label className="flex flex-1 flex-col">
                  <span className="sr-only">Payout rows</span>
                  <textarea
                    value={csv}
                    onChange={(e) => setCsv(e.target.value)}
                    placeholder="fibt1...,CUSD,49.99"
                    spellCheck={false}
                    className="min-h-32 flex-1 resize-none rounded-control border border-line bg-bg/60 p-3 font-mono text-[13px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                  />
                </label>
              </>
            )}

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
                disabled={
                  submitting ||
                  (entryMode === "wallet"
                    ? !walletRecipient.trim() || !amount.trim()
                    : entryMode === "fiber"
                      ? !fiberRecipient.trim() || !amount.trim()
                      : !csv.trim())
                }
                className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {submitting
                  ? "Saving…"
                  : entryMode === "wallet"
                    ? "Queue wallet withdrawal"
                    : entryMode === "fiber"
                      ? "Queue Fiber payout"
                      : "Queue payouts"}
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
