"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icons";

interface OnboardingSession {
  authenticated: boolean;
  isDemo: boolean;
  merchant: {
    id: string;
    name: string;
    email: string;
    slug: string;
    walletAddress: string | null;
    emailVerified: boolean;
  };
}

export function OnboardingView({
  initialSession,
  verificationToken,
}: {
  initialSession: OnboardingSession;
  verificationToken: string | null;
}) {
  const router = useRouter();
  const [session, setSession] = useState<OnboardingSession>(initialSession);
  const [verifying, setVerifying] = useState(Boolean(verificationToken));
  const [verifiedNow, setVerifiedNow] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!verificationToken) return;
    let active = true;

    async function verify() {
      setVerifying(true);
      setVerifyError(null);
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: verificationToken }),
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setVerifyError(
            data.error ?? "This activation link is invalid or has expired."
          );
          return;
        }
        setSession({
          authenticated: true,
          isDemo: false,
          merchant: {
            id: data.merchant.id,
            name: data.merchant.name,
            email: data.merchant.email,
            slug: data.merchant.slug,
            walletAddress: data.merchant.walletAddress ?? null,
            emailVerified: true,
          },
        });
        setVerifiedNow(true);
      } catch {
        if (active) {
          setVerifyError("Could not reach Cartly to activate your email.");
        }
      } finally {
        if (active) setVerifying(false);
      }
    }

    void verify();
    return () => {
      active = false;
    };
  }, [verificationToken]);

  async function handleResend() {
    setResending(true);
    setResendNotice(null);
    setResendError(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setResendError(data.error ?? "Could not resend activation email.");
        return;
      }
      if (data.alreadyVerified) {
        setSession((prev) => ({
          ...prev,
          merchant: { ...prev.merchant, emailVerified: true },
        }));
      }
      setResendNotice(
        data.message ?? "A fresh activation link has been sent to your inbox."
      );
    } catch {
      setResendError("Could not resend activation email right now.");
    } finally {
      setResending(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/wallet", { method: "DELETE" });
      router.push("/app/overview");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const isEmailActivated =
    session.authenticated && session.merchant.emailVerified;
  const hasPayoutWallet = Boolean(session.merchant.walletAddress);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-12">
      <div className="w-full max-w-lg rounded-[24px] border border-line bg-surface p-7 shadow-2xl sm:p-8">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="font-heading text-[18px] font-bold tracking-tight text-fg"
          >
            Cartly
          </Link>
          <span className="rounded-full border border-line bg-surface-2 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Merchant Onboarding
          </span>
        </div>

        {/* 2-step progress strip */}
        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
              isEmailActivated
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-accent/50 bg-accent-container/40 text-fg"
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider opacity-80">
              Step 1
            </p>
            <p className="mt-0.5 font-semibold">
              {isEmailActivated ? "Email Activated" : "Activate Email"}
            </p>
          </div>
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
              hasPayoutWallet && isEmailActivated
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : isEmailActivated
                  ? "border-accent/50 bg-accent-container/40 text-fg"
                  : "border-line bg-surface-2/60 text-muted"
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider opacity-80">
              Step 2
            </p>
            <p className="mt-0.5 font-semibold">
              {hasPayoutWallet ? "Payout Wallet Linked" : "Add Payout Wallet"}
            </p>
          </div>
        </div>

        {/* Main body */}
        <div className="mt-6">
          {verifying ? (
            <div className="rounded-2xl border border-line bg-surface-2/50 p-6 text-center">
              <p className="font-heading text-[16px] font-semibold text-fg">
                Activating your merchant email...
              </p>
              <p className="mt-1.5 text-[13px] text-muted">
                Validating your activation token and preparing your workspace.
              </p>
            </div>
          ) : isEmailActivated ? (
            <div className="space-y-5">
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-5">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-300">
                    <Icon name="check" className="size-4" />
                  </span>
                  <div>
                    <h1 className="font-heading text-[18px] font-semibold text-fg">
                      {verifiedNow
                        ? "Your merchant email is activated"
                        : "Your merchant workspace is active"}
                    </h1>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted">
                      <strong>{session.merchant.name}</strong> ({session.merchant.email}) now has full access to its private merchant dashboard.
                    </p>
                  </div>
                </div>
              </div>

              {!hasPayoutWallet ? (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-[13px] text-amber-200/95">
                  <p className="font-semibold text-amber-200">
                    Next step before publishing products
                  </p>
                  <p className="mt-1 leading-relaxed text-amber-100/80">
                    You can explore your dashboard right away. Creating your first Digital or Physical product stays locked until you add a CKB, JoyID, Fiber, or EVM payout wallet address in Settings.
                  </p>
                </div>
              ) : null}

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Link
                  href="/app/overview"
                  className="flex h-11 flex-1 items-center justify-center rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink hover:bg-accent-hover"
                >
                  Open Merchant Dashboard
                </Link>
                {!hasPayoutWallet ? (
                  <Link
                    href="/app/settings"
                    className="flex h-11 flex-1 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold text-fg hover:bg-surface-2"
                  >
                    Add Payout Wallet
                  </Link>
                ) : null}
              </div>
            </div>
          ) : session.authenticated ? (
            <div className="space-y-5">
              <div>
                <h1 className="font-heading text-[20px] font-semibold text-fg">
                  Check your inbox to activate your store
                </h1>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                  We sent an activation link to{" "}
                  <strong className="text-fg">{session.merchant.email}</strong>{" "}
                  for <strong className="text-fg">{session.merchant.name}</strong>.
                  Click the link in that email to unlock your merchant dashboard.
                </p>
              </div>

              {verifyError ? (
                <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-[13px] text-red-300">
                  {verifyError}
                </div>
              ) : null}

              {resendNotice ? (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-[13px] text-emerald-300">
                  {resendNotice}
                </div>
              ) : null}

              {resendError ? (
                <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-[13px] text-red-300">
                  {resendError}
                </div>
              ) : null}

              <div className="rounded-xl border border-line bg-surface-2/60 p-4 text-[12px] leading-relaxed text-muted">
                <p className="font-semibold text-fg">What happens next?</p>
                <p className="mt-1">
                  1. Open the activation email and click Activate Merchant Account.
                </p>
                <p className="mt-0.5">
                  2. Land directly in your private merchant dashboard.
                </p>
                <p className="mt-0.5">
                  3. Add your payout wallet address whenever you are ready to publish products.
                </p>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  disabled={resending}
                  className="flex h-11 flex-1 items-center justify-center rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                >
                  {resending ? "Sending..." : "Resend Activation Email"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="flex h-11 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-60"
                >
                  {signingOut ? "Signing out..." : "Sign Out"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h1 className="font-heading text-[20px] font-semibold text-fg">
                  {verifyError
                    ? "Activation link invalid or expired"
                    : "Start your merchant workspace"}
                </h1>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                  {verifyError ??
                    "Sign up with your email address from the workspace modal to receive your merchant activation link."}
                </p>
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Link
                  href="/app/overview"
                  className="flex h-11 flex-1 items-center justify-center rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink hover:bg-accent-hover"
                >
                  Go to Workspace
                </Link>
                <Link
                  href="/"
                  className="flex h-11 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold text-fg hover:bg-surface-2"
                >
                  Home
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Footer metadata */}
        <p className="mt-6 border-t border-line pt-4 text-center text-[11px] text-muted">
          Non-custodial Fiber Commerce | 0% Platform Custody
        </p>
      </div>
    </main>
  );
}
