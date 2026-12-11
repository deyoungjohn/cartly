"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { CartlyLogo } from "@/components/ui/primitives";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError("Reset token is missing. Please open the link from your email.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to reset password");
      }
      setSuccess(true);
      setTimeout(() => {
        router.push("/app/overview");
        router.refresh();
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset password");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-12 text-fg">
      <div className="w-full max-w-md rounded-[22px] border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="flex items-center gap-3">
          <CartlyLogo className="size-9" />
          <div>
            <h1 className="font-heading text-lg font-semibold text-fg">
              Set a new password
            </h1>
            <p className="text-[13px] text-muted">
              Choose a strong password for your Cartly merchant account.
            </p>
          </div>
        </div>

        {success ? (
          <div className="mt-6 rounded-xl bg-success-bg px-4 py-3 text-[13px] font-medium text-success">
            Password updated! Signing you into your merchant workspace…
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {!token ? (
              <div className="rounded-xl bg-danger-bg px-4 py-3 text-[13px] text-danger">
                Missing reset token. Please click the reset link from your email
                or request a new one from the Sign In modal.
              </div>
            ) : null}

            <FloatingLabelInput
              id="reset-new-password"
              label="New Password (min 8 chars)"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <FloatingLabelInput
              id="reset-confirm-password"
              label="Confirm New Password"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />

            {error ? (
              <div className="rounded-xl bg-danger-bg px-4 py-2.5 text-[13px] text-danger">
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy || !token}
              className="h-11 w-full rounded-xl bg-accent px-4 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {busy ? "Updating password…" : "Update Password & Sign In"}
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-[12px] text-muted">
          <Link href="/app/overview" className="font-semibold text-accent-text hover:underline">
            ← Back to Merchant Dashboard
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-bg text-[14px] text-muted">
          Loading…
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
