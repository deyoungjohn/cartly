import { NextResponse } from "next/server";
import { z } from "zod";
import {
  runDummyPasswordCheck,
  verifyPasswordAsync,
} from "@/lib/auth/password";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signMerchantSessionToken,
} from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(1, "Password is required").max(256),
});

export async function POST(request: Request) {
  try {
    const clientIp = getTrustedClientIp(request);
    const ipRl = checkRateLimit({
      namespace: "auth:login:ip",
      key: clientIp,
      limit: 12,
      windowMs: 15 * 60 * 1000,
    });
    if (!ipRl.allowed) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(ipRl.retryAfterSec) } }
      );
    }

    const body = await request.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid credentials" },
        { status: 400 }
      );
    }

    // Per-(IP, email) limit prevents single-IP brute force without letting one
    // attacker IP lock out a legitimate merchant signing in from another IP.
    const pairRl = checkRateLimit({
      namespace: "auth:login:pair",
      key: `${clientIp}:${parsed.data.email}`,
      limit: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!pairRl.allowed) {
      return NextResponse.json(
        { error: "Too many sign-in attempts for this account. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(pairRl.retryAfterSec) } }
      );
    }

    // Higher global per-email ceiling throttles distributed credential stuffing.
    const globalEmailRl = checkRateLimit({
      namespace: "auth:login:email-global",
      key: parsed.data.email,
      limit: 30,
      windowMs: 15 * 60 * 1000,
    });
    if (!globalEmailRl.allowed) {
      return NextResponse.json(
        { error: "Too many sign-in attempts for this account. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(globalEmailRl.retryAfterSec) } }
      );
    }

    const merchant = await db.merchant.findUnique({
      where: { email: parsed.data.email },
    });

    if (!merchant) {
      await runDummyPasswordCheck(parsed.data.password);
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const passwordValid = await verifyPasswordAsync(
      parsed.data.password,
      merchant.passwordHash
    );
    if (!passwordValid) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const token = signMerchantSessionToken(merchant.id, merchant.sessionVersion);
    const res = NextResponse.json({
      authenticated: true,
      isDemo: false,
      requiresEmailVerification: !merchant.emailVerified,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        fiberNodePubkey: merchant.fiberNodePubkey,
        emailVerified: merchant.emailVerified,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    return res;
  } catch {
    return NextResponse.json(
      { error: "Sign in failed" },
      { status: 500 }
    );
  }
}
