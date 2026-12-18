import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { generateEmailVerificationToken } from "@/lib/auth/email-verification";
import { hashPasswordAsync } from "@/lib/auth/password";
import { db } from "@/lib/db";
import { sendEmailVerificationEmail } from "@/lib/email";
import {
  getAppBaseUrl,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signMerchantSessionToken,
} from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";
import { slugifyProductName } from "@/lib/slug";

export const dynamic = "force-dynamic";

const SignupSchema = z.object({
  name: z.string().trim().min(2, "Store name must be at least 2 characters").max(80),
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export async function POST(request: Request) {
  try {
    const clientIp = getTrustedClientIp(request);
    const rl = checkRateLimit({
      namespace: "auth:signup",
      key: clientIp,
      limit: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many sign-up attempts. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await request.json();
    const parsed = SignupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid signup details",
        },
        { status: 400 }
      );
    }

    const existing = await db.merchant.findUnique({
      where: { email: parsed.data.email },
    });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists. Try signing in." },
        { status: 409 }
      );
    }

    const baseSlug = slugifyProductName(parsed.data.name) || "merchant";
    const slug = `${baseSlug}-${randomBytes(2).toString("hex")}`;
    const { rawToken, tokenHash, expiresAt } = generateEmailVerificationToken();
    const passwordHash = await hashPasswordAsync(parsed.data.password);

    const merchant = await db.merchant.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
        slug,
        walletAddress: null,
        webhookSecret: randomBytes(32).toString("hex"),
        emailVerified: false,
        emailVerificationTokenHash: tokenHash,
        emailVerificationExpiresAt: expiresAt,
      },
    });

    const verifyUrl = `${getAppBaseUrl()}/onboarding?token=${rawToken}`;
    const delivery = await sendEmailVerificationEmail({
      merchantId: merchant.id,
      storeName: merchant.name,
      toEmail: merchant.email,
      verifyUrl,
    });

    const token = signMerchantSessionToken(merchant.id, merchant.sessionVersion);
    const res = NextResponse.json(
      {
        authenticated: true,
        isDemo: false,
        requiresEmailVerification: true,
        verificationDeliveryStatus: delivery.status,
        merchant: {
          id: merchant.id,
          name: merchant.name,
          email: merchant.email,
          slug: merchant.slug,
          walletAddress: merchant.walletAddress,
          fiberNodePubkey: merchant.fiberNodePubkey,
          emailVerified: merchant.emailVerified,
        },
      },
      { status: 201 }
    );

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
      { error: "Sign up failed" },
      { status: 500 }
    );
  }
}
