import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashEmailVerificationToken } from "@/lib/auth/email-verification";
import { db } from "@/lib/db";
import { sendMerchantWelcomeEmail } from "@/lib/email";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signMerchantSessionToken,
} from "@/lib/merchant-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VerifySchema = z.object({
  token: z.string().trim().min(32, "Invalid or expired activation link"),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = VerifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid activation token" },
        { status: 400 }
      );
    }

    const tokenHash = hashEmailVerificationToken(parsed.data.token);
    const merchant = await db.merchant.findFirst({
      where: {
        emailVerificationTokenHash: tokenHash,
        emailVerificationExpiresAt: { gt: new Date() },
      },
    });

    if (!merchant) {
      return NextResponse.json(
        {
          error:
            "This activation link is invalid or has expired. Request a new activation email below.",
        },
        { status: 400 }
      );
    }

    const now = new Date();
    const shouldSendWelcome = !merchant.welcomeEmailSentAt;

    const updated = await db.merchant.update({
      where: { id: merchant.id },
      data: {
        emailVerified: true,
        emailVerifiedAt: now,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        ...(shouldSendWelcome ? { welcomeEmailSentAt: now } : {}),
      },
    });

    if (shouldSendWelcome) {
      void sendMerchantWelcomeEmail({
        merchantId: updated.id,
        storeName: updated.name,
        toEmail: updated.email,
      });
    }

    const sessionToken = signMerchantSessionToken(
      updated.id,
      updated.sessionVersion
    );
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
        emailVerified: updated.emailVerified,
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    return response;
  } catch (err) {
    console.error("POST /api/auth/verify-email failed:", err);
    return NextResponse.json(
      { error: "Unable to activate email right now." },
      { status: 500 }
    );
  }
}
