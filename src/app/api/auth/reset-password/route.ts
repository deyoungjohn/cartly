import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signMerchantSessionToken,
} from "@/lib/merchant-session";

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

    const merchant = await db.merchant.findFirst({
      where: {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { gt: new Date() },
      },
    });

    if (!merchant) {
      return NextResponse.json(
        { error: "This password reset link is invalid or has expired. Request a new one." },
        { status: 400 }
      );
    }

    const updated = await db.merchant.update({
      where: { id: merchant.id },
      data: {
        passwordHash: hashPassword(parsed.data.password),
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        sessionVersion: { increment: 1 },
      },
    });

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
