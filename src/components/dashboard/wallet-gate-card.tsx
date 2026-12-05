"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/ui/icons";
import { Card } from "@/components/ui/primitives";

export function PayoutWalletGate({
  storeName,
}: {
  storeName: string;
}) {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveWallet(walletAddress: string) {
    const res = await fetch("/api/auth/wallet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ walletAddress, bindToCurrent: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error ?? "Failed to save payout wallet");
    }
    router.refresh();
  }

  async function handleBrowserWallet() {
    setError(null);
    setBusy(true);
    try {
      const eth = (window as unknown as {
        ethereum?: { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };
      }).ethereum;
      if (!eth) {
        throw new Error(
          "No browser wallet detected. Paste your CKB, Fiber, or 0x address below."
        );
      }
      const accounts = (await eth.request({
        method: "eth_requestAccounts",
      })) as string[];
      const addr = accounts?.[0];
      if (!addr) throw new Error("No account selected.");
      await saveWallet(addr);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet connection failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleManual(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await saveWallet(address.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid wallet address");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-xl p-6 sm:p-8">
      <div className="flex items-start gap-3.5">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-container text-accent-text">
          <Icon name="wallet" className="size-5" />
        </span>
        <div>
          <span className="inline-flex rounded-full bg-warn-bg px-2.5 py-0.5 text-[11px] font-semibold text-warn">
            Required before first product
          </span>
          <h1 className="mt-2 font-heading text-xl font-semibold text-fg">
            Set a payout wallet for {storeName}
          </h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
            Cartly is 100% non-custodial. Before publishing your first Digital or
            Physical product, link the CKB, Fiber pubkey, or EVM wallet address
            where your checkout revenue settles.
          </p>
        </div>
      </div>

      <div className="mt-6 space-y-4">
        <button
          type="button"
          onClick={handleBrowserWallet}
          disabled={busy}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink shadow-sm hover:bg-accent-hover disabled:opacity-60"
        >
          <Icon name="wallet" className="size-4" />
          {busy ? "Linking wallet..." : "Connect Browser Wallet (MetaMask / EVM)"}
        </button>

        <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-muted">
          <span className="h-px flex-1 bg-line" />
          <span>or enter payout address</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <form onSubmit={handleManual} className="space-y-3">
          <input
            type="text"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq..."
            className="h-11 w-full rounded-xl border border-line bg-surface-2/50 px-3.5 font-mono text-[12px] text-fg outline-none focus:border-accent focus:bg-surface"
          />
          <button
            type="submit"
            disabled={busy || !address.trim()}
            className="h-11 w-full rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
          >
            {busy ? "Saving..." : "Save Payout Wallet & Continue →"}
          </button>
        </form>

        {error ? (
          <p className="rounded-xl border border-danger/30 bg-danger-bg px-3 py-2 text-[12px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
