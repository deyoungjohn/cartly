"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/ui/icons";

export interface MerchantSessionSummary {
  authenticated: boolean;
  isDemo: boolean;
  merchant: {
    id: string;
    name: string;
    slug: string;
    walletAddress: string | null;
    fiberNodePubkey: string | null;
  };
}

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

export function WalletConnectModal({
  open,
  onClose,
  session,
  onSessionChange,
}: {
  open: boolean;
  onClose: () => void;
  session: MerchantSessionSummary;
  onSessionChange: (next: MerchantSessionSummary) => void;
}) {
  const router = useRouter();
  const [storeName, setStoreName] = useState(
    session.isDemo ? "" : session.merchant.name
  );
  const [manualAddress, setManualAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function completeWalletLogin(walletAddress: string) {
    const res = await fetch("/api/auth/wallet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        walletAddress,
        storeName: storeName.trim() || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error ?? "Failed to sign in with wallet");
    }
    onSessionChange(data as MerchantSessionSummary);
    onClose();
    router.refresh();
  }

  async function handleBrowserWallet() {
    setError(null);
    setBusy(true);
    try {
      if (typeof window === "undefined" || !window.ethereum) {
        throw new Error(
          "No browser wallet detected (MetaMask / Rabby / OKX). Paste a CKB, Fiber, or 0x address below instead."
        );
      }

      const accounts = (await window.ethereum.request({
        method: "eth_requestAccounts",
      })) as string[];

      const address = accounts?.[0];
      if (!address) {
        throw new Error("No wallet account selected.");
      }

      // Request a quick signature to confirm wallet ownership
      const message = `Sign in to Cartly Merchant Workspace\nAddress: ${address}\nTimestamp: ${new Date().toISOString()}`;
      try {
        await window.ethereum.request({
          method: "personal_sign",
          params: [message, address],
        });
      } catch {
        // User rejected signature
        throw new Error("Signature cancelled in wallet.");
      }

      await completeWalletLogin(address);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet connection failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await completeWalletLogin(manualAddress.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid wallet address");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setError(null);
    setBusy(true);
    try {
      await fetch("/api/auth/wallet", { method: "DELETE" });
      const res = await fetch("/api/auth/session");
      const data = await res.json();
      onSessionChange(data as MerchantSessionSummary);
      onClose();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Disconnect failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Merchant Wallet"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-[22px] border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-semibold text-fg">
              {session.authenticated
                ? "Merchant Wallet Workspace"
                : "Connect Your Merchant Wallet"}
            </h2>
            <p className="mt-1 text-[13px] text-muted">
              {session.authenticated
                ? "Your products, payment links, orders, and webhooks are isolated to this wallet."
                : "Leave the Nusantara Studio demo and create your own isolated merchant store."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close modal"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-muted hover:bg-surface-2 hover:text-fg"
          >
            <Icon name="close" className="size-4" />
          </button>
        </div>

        {session.authenticated ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-line bg-surface-2/60 p-3.5 text-[13px]">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                Active Store
              </p>
              <p className="mt-1 font-heading text-[15px] font-semibold text-fg">
                {session.merchant.name}
              </p>
              <p className="mt-1 break-all font-mono text-[12px] text-muted">
                {session.merchant.walletAddress}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  router.push("/app/products/new");
                }}
                className="flex-1 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover"
              >
                + Create Product
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={busy}
                className="rounded-xl border border-line bg-surface px-4 py-2.5 text-[13px] font-medium text-fg hover:bg-surface-2 disabled:opacity-50"
              >
                {busy ? "Switching..." : "Switch to Demo"}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="cartly-store-name"
                className="block text-[12px] font-medium text-muted"
              >
                Store Name (optional)
              </label>
              <input
                id="cartly-store-name"
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="e.g. Acme Digital Goods"
                className="mt-1.5 h-10 w-full rounded-xl border border-line bg-surface-2/50 px-3 text-[13px] text-fg outline-none focus:border-accent focus:bg-surface"
              />
            </div>

            <button
              type="button"
              onClick={handleBrowserWallet}
              disabled={busy}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              <Icon name="wallet" className="size-4" />
              {busy ? "Connecting..." : "Connect Browser Wallet (MetaMask / EVM)"}
            </button>

            <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-muted">
              <span className="h-px flex-1 bg-line" />
              <span>or use CKB / Fiber address</span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="cartly-wallet-address"
                  className="block text-[12px] font-medium text-muted"
                >
                  CKB Address (`ckt1...` / `ckb1...`), Fiber Pubkey, or `0x...`
                </label>
                <input
                  id="cartly-wallet-address"
                  type="text"
                  required
                  value={manualAddress}
                  onChange={(e) => setManualAddress(e.target.value)}
                  placeholder="ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq..."
                  className="mt-1.5 h-10 w-full rounded-xl border border-line bg-surface-2/50 px-3 font-mono text-[12px] text-fg outline-none focus:border-accent focus:bg-surface"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !manualAddress.trim()}
                className="h-10 w-full rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50"
              >
                {busy ? "Signing in..." : "Open My Merchant Workspace"}
              </button>
            </form>
          </div>
        )}

        {error ? (
          <p className="mt-3 rounded-xl border border-danger/30 bg-danger-bg px-3 py-2 text-[12px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
