"use client";

import { ccc } from "@ckb-ccc/connector-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Icon } from "@/components/ui/icons";
import { MotionTabs } from "@/components/ui/motion-tabs";
import {
  useEip6963Providers,
  type Eip1193Provider,
} from "@/lib/wallet/eip6963";

export interface MerchantSessionSummary {
  authenticated: boolean;
  isDemo: boolean;
  merchant: {
    id: string;
    name: string;
    email?: string;
    slug: string;
    walletAddress: string | null;
    fiberNodePubkey: string | null;
    emailVerified?: boolean;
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

type BusyAction =
  | null
  | "email"
  | "forgot"
  | "ccc"
  | "evm"
  | "manual"
  | "disconnect";

const WALLET_REQUEST_TIMEOUT_MS = 45_000;

function withWalletTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(
        new Error(
          `${label} timed out. If you closed the wallet popup, try again or switch wallets.`
        )
      );
    }, WALLET_REQUEST_TIMEOUT_MS);

    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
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
  const {
    open: openCccModal,
    wallet: cccWallet,
    disconnect: disconnectCcc,
  } = ccc.useCcc();
  const cccSigner = ccc.useSigner();

  const [authTab, setAuthTab] = useState<"email" | "wallet">("email");
  const [emailMode, setEmailMode] = useState<"signup" | "login" | "forgot">(
    "signup"
  );
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const [storeName, setStoreName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [manualAddress, setManualAddress] = useState("");
  const [cccAddress, setCccAddress] = useState<string | null>(null);

  const evmProviders = useEip6963Providers();
  const [showEvmPicker, setShowEvmPicker] = useState(false);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const backdropMouseDownRef = useRef(false);
  const attemptIdRef = useRef(0);

  const busy = busyAction !== null;

  useEffect(() => {
    let active = true;
    if (!cccSigner) {
      setCccAddress(null);
      return;
    }
    void cccSigner
      .getRecommendedAddress()
      .then((addr) => {
        if (active) setCccAddress(addr);
      })
      .catch(() => {
        if (active) setCccAddress(null);
      });
    return () => {
      active = false;
    };
  }, [cccSigner]);

  // Reset pending wallet state cleanly if modal is closed
  useEffect(() => {
    if (!open) {
      attemptIdRef.current += 1;
      setBusyAction(null);
      setShowEvmPicker(false);
    }
  }, [open]);

  if (!open) return null;

  function cancelPendingWallet(notice?: string) {
    attemptIdRef.current += 1;
    setBusyAction(null);
    if (notice) setError(notice);
  }

  function handleSafeClose() {
    cancelPendingWallet();
    onClose();
  }

  async function handleSwitchCccWallet() {
    cancelPendingWallet();
    setError(null);
    try {
      await disconnectCcc();
    } catch {
      // Ignore disconnect errors and still open chooser
    }
    setCccAddress(null);
    openCccModal();
  }

  async function completeWalletLogin(
    walletAddress: string,
    bindToCurrent = false,
    authProof?: {
      message: string;
      signature?: string;
      cccSignature?: {
        signature: string;
        identity: string;
        signType: string;
      };
    }
  ) {
    const res = await fetch("/api/auth/wallet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        walletAddress,
        storeName: storeName.trim() || undefined,
        bindToCurrent,
        message: authProof?.message,
        signature: authProof?.signature,
        cccSignature: authProof?.cccSignature,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error ?? "Failed to connect wallet");
    }
    onSessionChange(data as MerchantSessionSummary);
    onClose();
    router.refresh();
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const attemptId = ++attemptIdRef.current;
    setBusyAction("email");
    try {
      const endpoint =
        emailMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload =
        emailMode === "signup"
          ? { name: storeName.trim(), email: email.trim(), password }
          : { email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (attemptId !== attemptIdRef.current) return;
      if (!res.ok) {
        throw new Error(data.error ?? "Authentication failed");
      }
      onSessionChange(data as MerchantSessionSummary);
      onClose();
      if (
        data.requiresEmailVerification ||
        data.merchant?.emailVerified === false
      ) {
        router.push("/onboarding");
      } else {
        router.refresh();
      }
    } catch (err) {
      if (attemptId === attemptIdRef.current) {
        setError(err instanceof Error ? err.message : "Authentication failed");
      }
    } finally {
      if (attemptId === attemptIdRef.current) setBusyAction(null);
    }
  }

  async function handleForgotPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResetNotice(null);
    const attemptId = ++attemptIdRef.current;
    setBusyAction("forgot");
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();
      if (attemptId !== attemptIdRef.current) return;
      if (!res.ok) {
        throw new Error(data.error ?? "Could not send password reset email");
      }
      setResetNotice(
        data.message ??
          "If an account exists for that email, we sent a password reset link. Check your inbox (and spam folder)."
      );
    } catch (err) {
      if (attemptId === attemptIdRef.current) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not send password reset email"
        );
      }
    } finally {
      if (attemptId === attemptIdRef.current) setBusyAction(null);
    }
  }

  async function handleCccWalletAuth(bindToCurrent = false) {
    setError(null);
    if (!cccSigner) {
      openCccModal();
      return;
    }
    if (!bindToCurrent && storeName.trim().length < 2) {
      setError(
        "Please enter your business name (at least 2 characters) before signing in with your wallet."
      );
      return;
    }

    const attemptId = ++attemptIdRef.current;
    setBusyAction("ccc");
    try {
      const address = await withWalletTimeout(
        cccSigner.getRecommendedAddress(),
        "Reading wallet address"
      );
      if (attemptId !== attemptIdRef.current) return;
      if (!address) {
        throw new Error("Could not read CKB address from connected wallet.");
      }

      const nonceRes = await fetch("/api/auth/wallet/nonce", {
        cache: "no-store",
      });
      if (attemptId !== attemptIdRef.current) return;
      if (!nonceRes.ok) {
        throw new Error("Could not initialize wallet sign-in challenge.");
      }
      const { nonce, issuedAt } = (await nonceRes.json()) as {
        nonce: string;
        issuedAt: string;
      };

      const message = [
        "Sign in to Cartly Merchant Workspace",
        `Address: ${address}`,
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt}`,
      ].join("\n");

      let signed: ccc.Signature;
      try {
        signed = await withWalletTimeout(
          cccSigner.signMessage(message),
          "Wallet signature request"
        );
      } catch (signErr) {
        if (attemptId !== attemptIdRef.current) return;
        throw new Error(
          signErr instanceof Error && signErr.message.includes("timed out")
            ? signErr.message
            : "Signature cancelled in wallet."
        );
      }
      if (attemptId !== attemptIdRef.current) return;

      await completeWalletLogin(address, bindToCurrent, {
        message,
        cccSignature: {
          signature: signed.signature,
          identity: signed.identity,
          signType: signed.signType,
        },
      });
    } catch (err) {
      if (attemptId === attemptIdRef.current) {
        setError(
          err instanceof Error
            ? err.message
            : "CKB / JoyID wallet sign-in failed"
        );
      }
    } finally {
      if (attemptId === attemptIdRef.current) setBusyAction(null);
    }
  }

  async function handleBrowserWallet(
    bindToCurrent = false,
    chosenProvider?: Eip1193Provider
  ) {
    setError(null);
    if (!bindToCurrent && storeName.trim().length < 2) {
      setError(
        "Please enter your business name (at least 2 characters) before connecting your wallet."
      );
      return;
    }

    // If multiple EIP-6963 EVM wallets are installed (e.g. MetaMask, Rabby, OKX),
    // show the wallet chooser instead of letting window.ethereum jump straight to OKX.
    if (!chosenProvider && evmProviders.length > 1) {
      setShowEvmPicker((prev) => !prev);
      return;
    }

    const provider: Eip1193Provider | undefined =
      chosenProvider ??
      evmProviders[0]?.provider ??
      (typeof window !== "undefined" ? window.ethereum : undefined);

    setShowEvmPicker(false);
    const attemptId = ++attemptIdRef.current;
    setBusyAction("evm");
    try {
      if (!provider) {
        throw new Error(
          "No EVM browser wallet detected (MetaMask / Rabby / OKX). Use JoyID Passkey / CKB Wallet above instead."
        );
      }

      const accounts = (await withWalletTimeout(
        provider.request({
          method: "eth_requestAccounts",
        }),
        "Wallet connection"
      )) as string[];
      if (attemptId !== attemptIdRef.current) return;

      const address = accounts?.[0];
      if (!address) {
        throw new Error("No wallet account selected.");
      }

      const nonceRes = await fetch("/api/auth/wallet/nonce", {
        cache: "no-store",
      });
      if (attemptId !== attemptIdRef.current) return;
      if (!nonceRes.ok) {
        throw new Error("Could not initialize wallet sign-in challenge.");
      }
      const { nonce, issuedAt } = (await nonceRes.json()) as {
        nonce: string;
        issuedAt: string;
      };

      const message = [
        "Sign in to Cartly Merchant Workspace",
        `Address: ${address}`,
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt}`,
      ].join("\n");

      let signature: string;
      try {
        signature = (await withWalletTimeout(
          provider.request({
            method: "personal_sign",
            params: [message, address],
          }),
          "Wallet signature request"
        )) as string;
      } catch (signErr) {
        if (attemptId !== attemptIdRef.current) return;
        throw new Error(
          signErr instanceof Error && signErr.message.includes("timed out")
            ? signErr.message
            : "Signature cancelled in wallet."
        );
      }
      if (attemptId !== attemptIdRef.current) return;

      await completeWalletLogin(address, bindToCurrent, { message, signature });
    } catch (err) {
      if (attemptId === attemptIdRef.current) {
        setError(
          err instanceof Error ? err.message : "Wallet connection failed"
        );
      }
    } finally {
      if (attemptId === attemptIdRef.current) setBusyAction(null);
    }
  }

  async function handleManualSubmit(
    e: React.FormEvent,
    bindToCurrent = false
  ) {
    e.preventDefault();
    setError(null);
    if (!bindToCurrent && storeName.trim().length < 2) {
      setError(
        "Please enter your business name (at least 2 characters) before continuing."
      );
      return;
    }
    const attemptId = ++attemptIdRef.current;
    setBusyAction("manual");
    try {
      await completeWalletLogin(manualAddress.trim(), bindToCurrent);
    } catch (err) {
      if (attemptId === attemptIdRef.current) {
        setError(err instanceof Error ? err.message : "Invalid wallet address");
      }
    } finally {
      if (attemptId === attemptIdRef.current) setBusyAction(null);
    }
  }

  async function handleDisconnect() {
    setError(null);
    const attemptId = ++attemptIdRef.current;
    setBusyAction("disconnect");
    try {
      await fetch("/api/auth/wallet", { method: "DELETE" });
      if (cccWallet) {
        await disconnectCcc();
      }
      const res = await fetch("/api/auth/session");
      const data = await res.json();
      if (attemptId !== attemptIdRef.current) return;
      onSessionChange(data as MerchantSessionSummary);
      onClose();
      router.refresh();
    } catch (err) {
      if (attemptId === attemptIdRef.current) {
        setError(err instanceof Error ? err.message : "Sign out failed");
      }
    } finally {
      if (attemptId === attemptIdRef.current) setBusyAction(null);
    }
  }

  const needsPayoutWallet =
    session.authenticated && !session.merchant.walletAddress;
  const isWaitingOnWallet = busyAction === "ccc" || busyAction === "evm";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Merchant Account & Wallet"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropMouseDownRef.current;
        backdropMouseDownRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget) {
          handleSafeClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-[22px] border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-semibold text-fg">
              {session.authenticated
                ? needsPayoutWallet
                  ? "Link Your Payout Wallet"
                  : "Merchant Workspace"
                : "Sign In or Connect Wallet"}
            </h2>
            <p className="mt-1 text-[13px] text-muted">
              {session.authenticated
                ? needsPayoutWallet
                  ? "Add a CKB, JoyID, or EVM wallet address to receive Fiber settlements before creating your first product."
                  : "Your products, payment links, orders, and customer receipts are isolated to this store."
                : "Create your merchant store with JoyID Passkey, a CKB/EVM wallet, or email."}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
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
              {session.merchant.email &&
              !session.merchant.email.endsWith("@wallet.cartly.app") ? (
                <p className="mt-0.5 text-[12px] text-muted">
                  {session.merchant.email}
                </p>
              ) : null}
              <p className="mt-1.5 break-all font-mono text-[12px] text-muted">
                {session.merchant.walletAddress ??
                  "No payout wallet linked yet"}
              </p>
            </div>

            {needsPayoutWallet ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => void handleCccWalletAuth(true)}
                  disabled={busy}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                >
                  <Icon name="wallet" className="size-4" />
                  {busyAction === "ccc"
                    ? "Waiting for wallet signature..."
                    : cccSigner && cccAddress
                      ? `Link ${cccWallet?.name ?? "CKB Wallet"} (${cccAddress.slice(0, 8)}…${cccAddress.slice(-5)})`
                      : "Connect JoyID Passkey / CKB Wallet (CCC)"}
                </button>

                {cccSigner && cccAddress ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-[11.5px] text-muted">
                    <span className="truncate font-mono text-fg">
                      {cccWallet?.name ?? "CCC"} | {cccAddress.slice(0, 10)}…
                      {cccAddress.slice(-6)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSwitchCccWallet()}
                      className="shrink-0 font-semibold text-accent-text hover:underline"
                    >
                      Switch wallet
                    </button>
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() => void handleBrowserWallet(true)}
                  disabled={busy}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-60"
                >
                  {busyAction === "evm"
                    ? "Waiting for EVM wallet..."
                    : "Connect MetaMask / EVM Wallet"}
                </button>
                {showEvmPicker && evmProviders.length > 1 ? (
                  <div className="space-y-1.5 rounded-xl border border-line bg-surface-2/60 p-2.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                        Choose EVM Wallet
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowEvmPicker(false)}
                        className="text-[11px] font-medium text-muted hover:text-fg"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid gap-1.5">
                      {evmProviders.map((item) => (
                        <button
                          key={item.info.rdns || item.info.uuid}
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleBrowserWallet(true, item.provider)
                          }
                          className="flex h-10 w-full items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-left text-[13px] font-medium text-fg transition-colors hover:border-accent/60 hover:bg-surface-2 disabled:opacity-60"
                        >
                          {item.info.icon ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.info.icon}
                              alt=""
                              className="size-5 shrink-0 rounded-md object-contain"
                            />
                          ) : (
                            <Icon name="wallet" className="size-4 shrink-0 text-muted" />
                          )}
                          <span className="truncate">{item.info.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {isWaitingOnWallet ? (
                  <button
                    type="button"
                    onClick={() =>
                      cancelPendingWallet("Wallet request cancelled.")
                    }
                    className="w-full rounded-lg border border-line/80 bg-surface-2/60 py-1.5 text-center text-[12px] font-medium text-muted hover:text-fg"
                  >
                    Cancel wallet request
                  </button>
                ) : null}

                <form
                  onSubmit={(e) => handleManualSubmit(e, true)}
                  className="space-y-2.5"
                >
                  <FloatingLabelInput
                    id="modal-link-wallet"
                    label="Or paste CKB, Fiber pubkey, or 0x address"
                    type="text"
                    required
                    value={manualAddress}
                    onChange={(e) => setManualAddress(e.target.value)}
                    className="font-mono text-[12px]"
                  />
                  <button
                    type="submit"
                    disabled={busy || !manualAddress.trim()}
                    className="h-10 w-full rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
                  >
                    {busyAction === "manual"
                      ? "Saving..."
                      : "Save Payout Wallet"}
                  </button>
                </form>
              </div>
            ) : (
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
                  {busyAction === "disconnect" ? "Signing out..." : "Sign Out"}
                </button>
              </div>
            )}

            {needsPayoutWallet ? (
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={busy}
                className="w-full text-center text-[12px] text-muted hover:text-fg"
              >
                {busyAction === "disconnect"
                  ? "Signing out..."
                  : "Sign out and return to Demo Workspace"}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {/* Auth Method Motion Tabs */}
            <MotionTabs
              tabs={[
                { id: "email" as const, label: "Email Account" },
                { id: "wallet" as const, label: "JoyID / Wallet" },
              ]}
              value={authTab}
              onChange={(next) => {
                setAuthTab(next);
                setError(null);
                setResetNotice(null);
              }}
              ariaLabel="Merchant authentication method"
              variant="segment"
              fullWidth
            />

            {authTab === "email" ? (
              emailMode === "forgot" ? (
                <form
                  onSubmit={handleForgotPasswordSubmit}
                  className="space-y-3"
                >
                  <p className="text-[12.5px] leading-relaxed text-muted">
                    Enter your merchant account email and we&apos;ll send you a
                    one-time password reset link (valid for 30 minutes).
                  </p>

                  <FloatingLabelInput
                    id="cartly-forgot-email"
                    label="Merchant Email Address"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />

                  {resetNotice ? (
                    <p className="rounded-xl border border-success/30 bg-success-bg px-3.5 py-2.5 text-[12px] leading-relaxed text-success">
                      {resetNotice}
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={busy || !email.trim()}
                    className="h-11 w-full rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-60"
                  >
                    {busyAction === "forgot"
                      ? "Sending reset link..."
                      : "Send Password Reset Link"}
                  </button>

                  <p className="text-center text-[12px] text-muted">
                    Remembered your password?{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setEmailMode("login");
                        setError(null);
                        setResetNotice(null);
                      }}
                      className="font-semibold text-accent-text hover:underline"
                    >
                      Back to sign in
                    </button>
                  </p>
                </form>
              ) : (
                <form onSubmit={handleEmailSubmit} className="space-y-3">
                  {emailMode === "signup" ? (
                    <FloatingLabelInput
                      id="cartly-signup-name"
                      label="Store Name"
                      type="text"
                      required
                      minLength={2}
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                    />
                  ) : null}

                  <FloatingLabelInput
                    id="cartly-auth-email"
                    label="Email Address"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />

                  <FloatingLabelInput
                    id="cartly-auth-password"
                    label={
                      emailMode === "signup"
                        ? "Password (min 8 chars)"
                        : "Password"
                    }
                    type="password"
                    required
                    minLength={emailMode === "signup" ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />

                  {emailMode === "login" ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setEmailMode("forgot");
                          setError(null);
                          setResetNotice(null);
                        }}
                        className="text-[12px] font-semibold text-accent-text hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={busy}
                    className="h-11 w-full rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-60"
                  >
                    {busyAction === "email"
                      ? emailMode === "signup"
                        ? "Creating store..."
                        : "Signing in..."
                      : emailMode === "signup"
                        ? "Create Merchant Account"
                        : "Sign In to My Store"}
                  </button>

                  <p className="text-center text-[12px] text-muted">
                    {emailMode === "signup" ? (
                      <>
                        Already have an account?{" "}
                        <button
                          type="button"
                          onClick={() => {
                            setEmailMode("login");
                            setError(null);
                          }}
                          className="font-semibold text-accent-text hover:underline"
                        >
                          Sign in
                        </button>
                      </>
                    ) : (
                      <>
                        New to Cartly?{" "}
                        <button
                          type="button"
                          onClick={() => {
                            setEmailMode("signup");
                            setError(null);
                          }}
                          className="font-semibold text-accent-text hover:underline"
                        >
                          Create account
                        </button>
                      </>
                    )}
                  </p>
                </form>
              )
            ) : (
              <div className="space-y-3">
                <FloatingLabelInput
                  id="cartly-store-name"
                  label="Business / Store Name"
                  type="text"
                  required
                  minLength={2}
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                />

                <button
                  type="button"
                  onClick={() => void handleCccWalletAuth(false)}
                  disabled={busy}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-60"
                >
                  <Icon name="wallet" className="size-4" />
                  {busyAction === "ccc"
                    ? "Waiting for wallet signature..."
                    : cccSigner && cccAddress
                      ? `Sign In with ${cccWallet?.name ?? "CKB Wallet"}`
                      : "Connect JoyID Passkey / CKB Wallet"}
                </button>

                {cccSigner && cccAddress ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-[11.5px] text-muted">
                    <span className="truncate font-mono text-fg">
                      {cccWallet?.name ?? "CCC"} | {cccAddress.slice(0, 10)}…
                      {cccAddress.slice(-6)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSwitchCccWallet()}
                      className="shrink-0 font-semibold text-accent-text hover:underline"
                    >
                      Switch wallet
                    </button>
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() => void handleBrowserWallet(false)}
                  disabled={busy}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-60"
                >
                  {busyAction === "evm"
                    ? "Waiting for EVM wallet..."
                    : "Connect MetaMask / EVM Browser Wallet"}
                </button>
                {showEvmPicker && evmProviders.length > 1 ? (
                  <div className="space-y-1.5 rounded-xl border border-line bg-surface-2/60 p-2.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                        Choose EVM Wallet
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowEvmPicker(false)}
                        className="text-[11px] font-medium text-muted hover:text-fg"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid gap-1.5">
                      {evmProviders.map((item) => (
                        <button
                          key={item.info.rdns || item.info.uuid}
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleBrowserWallet(false, item.provider)
                          }
                          className="flex h-10 w-full items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-left text-[13px] font-medium text-fg transition-colors hover:border-accent/60 hover:bg-surface-2 disabled:opacity-60"
                        >
                          {item.info.icon ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.info.icon}
                              alt=""
                              className="size-5 shrink-0 rounded-md object-contain"
                            />
                          ) : (
                            <Icon name="wallet" className="size-4 shrink-0 text-muted" />
                          )}
                          <span className="truncate">{item.info.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {isWaitingOnWallet ? (
                  <button
                    type="button"
                    onClick={() =>
                      cancelPendingWallet("Wallet request cancelled.")
                    }
                    className="w-full rounded-lg border border-line/80 bg-surface-2/60 py-1.5 text-center text-[12px] font-medium text-muted hover:text-fg"
                  >
                    Cancel wallet request
                  </button>
                ) : null}

                <p className="rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
                  Powered by <strong>Nervos CCC</strong> — sign in passwordlessly
                  with <strong>JoyID Passkey</strong> (FaceID / TouchID, no
                  browser extension required), UTXO Global, OKX, Rei, or
                  MetaMask.
                </p>
              </div>
            )}
          </div>
        )}

        {error ? (
          <div className="mt-4 rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-[12px] leading-relaxed text-danger">
            {error}
          </div>
        ) : null}
      </div>
    </div>
  );
}
