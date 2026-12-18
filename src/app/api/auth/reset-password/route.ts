import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPasswordAsync } from "@/lib/auth/password";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signMerchantSessionToken,
} from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

const resetSchema = z.object({
  token: z.string().trim().min(32, "Invalid or expired reset link"),
  password: z
    .string()
    .min(8, "New password must be at least 8 characters")
    .max(128, "Password is too long"),
});

export async function POST(req: NextRequest) {
  try {
    const clientIp = getTrustedClientIp(req);
    const rl = checkRateLimit({
      namespace: "auth:reset",
      key: clientIp,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many reset attempts. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json();
    const parsed = resetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid reset request" },
        { status: 400 }
      );
    }

    const tokenHash = createHash("sha256")
      .update(parsed.data.token)
      .digest("hex");

    const now = new Date();
    const merchant = await db.merchant.findFirst({
      where: {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { gt: now },
      },
    });

    if (!merchant) {
      return NextResponse.json(
        { error: "This password reset link is invalid or has expired. Request a new one." },
        { status: 400 }
      );
    }

    const newPasswordHash = await hashPasswordAsync(parsed.data.password);

    // R2-M5: Atomically consume the single-use reset token so concurrent
    // requests with the same link cannot race and both mint sessions.
    const claimed = await db.merchant.updateMany({
      where: {
        id: merchant.id,
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { gt: new Date() },
      },
      data: {
        passwordHash: newPasswordHash,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        sessionVersion: { increment: 1 },
      },
    });

    if (claimed.count !== 1) {
      return NextResponse.json(
        { error: "This password reset link has already been used or expired." },
        { status: 400 }
      );
    }

    const updated = await db.merchant.findUnique({
      where: { id: merchant.id },
    });
    if (!updated) {
      return NextResponse.json(
        { error: "Unable to reset password right now." },
        { status: 500 }
      );
    }

    const token = signMerchantSessionToken(updated.id, updated.sessionVersion);
    const response = NextResponse.json({
      ok: true,
      authenticated: true,
      isDemo: false,
      merchant: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        slug: updated.slug,
        walletAddress: updated.walletAddress,
        fiberNodePubkey: updated.fiberNodePubkey,
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    return response;
  } catch (err) {
    console.error("POST /api/auth/reset-password failed:", err);
    return NextResponse.json(
      { error: "Unable to reset password right now." },
      { status: 500 }
    );
  }
}
