"use client";

import { ccc } from "@ckb-ccc/connector-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ExternalNav } from "@/components/marketing/external-nav";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Icon } from "@/components/ui/icons";
import { Chip } from "@/components/ui/primitives";

interface RecentClaimItem {
  id: string;
  addressMasked: string;
  amountDisplay: string;
  txHash: string;
  explorerUrl: string;
  createdAt: string;
}

interface FaucetStatusPayload {
  symbol: string;
  name: string;
  decimals: number;
  network: string;
  configured: boolean;
  issuerAddress: string | null;
  ckbBalanceDisplay: string | null;
  dripTokens: number;
  dripAmountDisplay: string;
  walletHardCapTokens: number;
  lifetimeCapTokens: number;
  distributedTokens: number;
  remainingTokens: number;
  dailyCapTokens: number;
  dailyRemainingTokens: number;
  udtTypeScript: {
    code_hash: string;
    hash_type: string;
    args: string;
  };
  udtWhitelistYaml: string;
  explorerBaseUrl: string;
  susdFaucetUrl: string;
  totalClaims: number;
  recentClaims: RecentClaimItem[];
}

export function CusdFaucetView() {
  const { open: openCccModal, wallet: cccWallet } = ccc.useCcc();
  const cccSigner = ccc.useSigner();

  const [status, setStatus] = useState<FaucetStatusPayload | null>(null);
  const [address, setAddress] = useState("");
  const [connectedAddr, setConnectedAddr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedYaml, setCopiedYaml] = useState(false);
  const [claimResult, setClaimResult] = useState<{
    amountDisplay: string;
    txHash: string;
    explorerUrl: string;
    address: string;
  } | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/faucet/cusd", { cache: "no-store" });
      if (res.ok) {
        setStatus((await res.json()) as FaucetStatusPayload);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    let active = true;
    if (!cccSigner) {
      setConnectedAddr(null);
      return;
    }
    void cccSigner
      .getRecommendedAddress()
      .then((addr) => {
        if (active && addr) {
          setConnectedAddr(addr);
        }
      })
      .catch(() => {
        if (active) setConnectedAddr(null);
      });
    return () => {
      active = false;
    };
  }, [cccSigner]);

  const handleUseWalletAddress = () => {
    if (connectedAddr) {
      setAddress(connectedAddr);
      setError(null);
    } else {
      openCccModal();
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setClaimResult(null);
    setBusy(true);

    try {
      const res = await fetch("/api/faucet/cusd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: address.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to send testnet CUSD");
      }
      setClaimResult({
        amountDisplay: data.amountDisplay,
        txHash: data.txHash,
        explorerUrl: data.explorerUrl,
        address: data.address,
      });
      void loadStatus();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to claim testnet CUSD"
      );
    } finally {
      setBusy(false);
    }
  };

  const copyYaml = async () => {
    if (!status?.udtWhitelistYaml) return;
    try {
      await navigator.clipboard.writeText(status.udtWhitelistYaml);
      setCopiedYaml(true);
      setTimeout(() => setCopiedYaml(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="min-h-screen bg-bg text-fg">
      <ExternalNav />

      <main className="mx-auto max-w-4xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        {/* Hero */}
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted shadow-xs">
            <span
              className={`size-2 rounded-full ${
                status?.configured ? "bg-success" : "bg-warn"
              }`}
            />
            Nervos Pudge Testnet · xUDT Stablecoin Faucet
          </div>
          <h1 className="mt-4 font-heading text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
            CartlyUSD (CUSD) Testnet Faucet
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
            Claim <strong className="text-fg">250 testnet CUSD</strong> (8
            decimals) directly to your Pudge <code className="font-mono text-fg">ckt1…</code>{" "}
            wallet—including the CKB capacity for your xUDT cell—to test Cartly
            Fiber Network checkouts, Zero-Knowledge E2EE unlocks, and payouts.
          </p>
        </div>

        {/* Main Claim Card */}
        <section className="mt-8 rounded-[24px] border border-line bg-surface p-5 shadow-card sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div>
              <h2 className="font-heading text-lg font-semibold text-fg">
                Claim {status?.dripAmountDisplay ?? "250 CUSD"}
              </h2>
              <p className="mt-0.5 text-[13px] text-muted">
                Testnet tokens only (zero mainnet value) | Permanent{" "}
                {status?.walletHardCapTokens ?? 250} CUSD cap per wallet |{" "}
                {(status?.dailyCapTokens ?? 2500).toLocaleString("en-US")} CUSD/day global limit
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Chip
                tone={
                  status && status.remainingTokens <= 0
                    ? "warn"
                    : status?.configured
                      ? "success"
                      : "warn"
                }
              >
                {status && status.remainingTokens <= 0
                  ? "Cap Reached"
                  : status?.configured
                    ? "Faucet Online"
                    : "Awaiting Signer Key"}
              </Chip>
              {status ? (
                <Chip tone="muted">
                  Remaining: {status.remainingTokens.toLocaleString("en-US")} /{" "}
                  {status.lifetimeCapTokens.toLocaleString("en-US")} CUSD
                </Chip>
              ) : null}
              {status?.ckbBalanceDisplay ? (
                <Chip tone="muted">Treasury: {status.ckbBalanceDisplay}</Chip>
              ) : null}
            </div>
          </div>

          <form onSubmit={handleClaim} className="mt-5 space-y-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
              <div className="flex-1">
                <FloatingLabelInput
                  id="faucet-ckt-address"
                  label="Pudge Testnet Address (ckt1…)"
                  type="text"
                  required
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    setError(null);
                  }}
                  className="font-mono text-[13px]"
                />
              </div>
              <button
                type="button"
                onClick={handleUseWalletAddress}
                disabled={busy}
                className="inline-flex h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl border border-line bg-surface-2/60 px-4 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50"
              >
                <Icon name="wallet" className="size-4 text-accent-text" />
                {connectedAddr
                  ? `Use ${cccWallet?.name ?? "JoyID"}`
                  : "Connect JoyID / CKB"}
              </button>
            </div>

            <button
              type="submit"
              disabled={
                busy ||
                !address.trim() ||
                (status !== null &&
                  (status.remainingTokens <= 0 || status.dailyRemainingTokens <= 0))
              }
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-[15px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {busy
                ? "Broadcasting CUSD xUDT transaction on Pudge…"
                : status && status.remainingTokens <= 0
                  ? "100,000 CUSD Faucet Cap Reached"
                  : status && status.dailyRemainingTokens <= 0
                    ? "Daily Faucet Limit Reached — Try Tomorrow"
                    : `Send ${status?.dripAmountDisplay ?? "250 CUSD"} to My Testnet Wallet`}
            </button>
          </form>

          {error ? (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-danger/30 bg-danger-bg px-4 py-3 text-[13px] text-danger"
            >
              {error}
            </div>
          ) : null}

          {claimResult ? (
            <div className="mt-4 rounded-2xl border border-success/30 bg-success-bg p-4 text-[13px] text-success">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-heading text-[15px] font-semibold">
                  Sent {claimResult.amountDisplay} on Pudge Testnet!
                </p>
                <a
                  href={claimResult.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline"
                >
                  View on Pudge Explorer
                </a>
              </div>
              <p className="mt-1.5 break-all font-mono text-[12px] opacity-90">
                Tx: {claimResult.txHash}
              </p>
              <p className="mt-1 text-[12px] opacity-85">
                Confirmation typically takes 10–20 seconds on Pudge testnet.
              </p>
            </div>
          ) : null}

          {/* Companion Testnet Links */}
          <div className="mt-6 grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
            <a
              href={status?.susdFaucetUrl ?? "https://susd.truthixify.dev/"}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col gap-1 rounded-xl border border-line bg-surface-2/40 p-3.5 transition-colors hover:bg-surface-2"
            >
              <span className="text-[12px] font-semibold text-accent-text">
                Sapa USD (SUSD) Faucet
              </span>
              <span className="text-[12px] text-muted">
                Claim 500 SUSD &amp; open an inbound 500 SUSD Fiber channel
              </span>
            </a>
            <a
              href="https://faucet.nervos.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col gap-1 rounded-xl border border-line bg-surface-2/40 p-3.5 transition-colors hover:bg-surface-2"
            >
              <span className="text-[12px] font-semibold text-fg">
                Nervos Pudge CKB Faucet
              </span>
              <span className="text-[12px] text-muted">
                Claim native testnet CKB for Fiber channel funding &amp; fees
              </span>
            </a>
            <Link
              href="/demo"
              className="flex flex-col gap-1 rounded-xl border border-line bg-surface-2/40 p-3.5 transition-colors hover:bg-surface-2"
            >
              <span className="text-[12px] font-semibold text-fg">
                Try Cartly Live Demo
              </span>
              <span className="text-[12px] text-muted">
                Run an end-to-end Fiber checkout &amp; ZK E2EE file unlock
              </span>
            </Link>
          </div>
        </section>

        {/* Token Metadata + Fiber udt_whitelist YAML */}
        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="rounded-[20px] border border-line bg-surface p-5 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-fg">
              CUSD xUDT Token Specification
            </h2>
            <p className="mt-1 text-[12.5px] text-muted">
              Standard Nervos Pudge Testnet xUDT (1 CUSD = 100,000,000 base
              units).
            </p>
            <dl className="mt-4 divide-y divide-line text-[12.5px]">
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-muted">Symbol / Decimals</dt>
                <dd className="font-mono font-semibold text-fg">CUSD · 8</dd>
              </div>
              <div className="py-2">
                <dt className="text-muted">code_hash</dt>
                <dd className="mt-0.5 break-all font-mono text-[11.5px] text-fg">
                  {status?.udtTypeScript.code_hash ??
                    "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb"}
                </dd>
              </div>
              <div className="py-2">
                <dt className="text-muted">args</dt>
                <dd className="mt-0.5 break-all font-mono text-[11.5px] text-fg">
                  {status?.udtTypeScript.args ??
                    "0xb888c9a3b1c1a93bf5de66b99f405b0d16b87cb2a321733844d1ec79e85ce00800000000"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-muted">Total Faucet Claims</dt>
                <dd className="font-mono font-semibold text-fg">
                  {status?.totalClaims ?? 0}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-[20px] border border-line bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-[16px] font-semibold text-fg">
                  Fiber Node Whitelist YAML
                </h2>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  Merge into <code className="font-mono text-fg">config.yml</code>{" "}
                  for self-hosted FNN nodes.
                </p>
              </div>
              <button
                type="button"
                onClick={copyYaml}
                className="shrink-0 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[12px] font-semibold text-fg hover:text-accent-text"
              >
                {copiedYaml ? "Copied" : "Copy YAML"}
              </button>
            </div>
            <pre className="mt-3 max-h-56 overflow-auto rounded-xl border border-line bg-bg p-3.5 font-mono text-[11px] leading-relaxed text-muted">
              {status?.udtWhitelistYaml ?? ""}
            </pre>
          </div>
        </section>

        {/* Recent Claims */}
        {status && status.recentClaims.length > 0 ? (
          <section className="mt-6 rounded-[20px] border border-line bg-surface p-5 shadow-card">
            <h2 className="font-heading text-[16px] font-semibold text-fg">
              Recent Testnet Drips
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                    <th className="py-2 pr-4">Recipient</th>
                    <th className="py-2 pr-4">Amount</th>
                    <th className="py-2 pr-4">Transaction</th>
                    <th className="py-2 text-right">Time (UTC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {status.recentClaims.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-4 font-mono text-fg">
                        {item.addressMasked}
                      </td>
                      <td className="py-2.5 pr-4 font-semibold text-fg">
                        {item.amountDisplay}
                      </td>
                      <td className="py-2.5 pr-4 font-mono">
                        <a
                          href={item.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent-text hover:underline"
                        >
                          View on Explorer
                        </a>
                      </td>
                      <td className="py-2.5 text-right text-muted">
                        {new Date(item.createdAt).toISOString().slice(0, 16).replace("T", " ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
