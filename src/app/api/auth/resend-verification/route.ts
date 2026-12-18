import { NextRequest, NextResponse } from "next/server";
import { generateEmailVerificationToken } from "@/lib/auth/email-verification";
import { db } from "@/lib/db";
import { sendEmailVerificationEmail } from "@/lib/email";
import { getActiveMerchant, getAppBaseUrl } from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const clientIp = getTrustedClientIp(req);
    const ipRl = checkRateLimit({
      namespace: "auth:resend-verification:ip",
      key: clientIp,
      limit: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!ipRl.allowed) {
      return NextResponse.json(
        { error: "Too many verification email requests. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(ipRl.retryAfterSec) } }
      );
    }

    const { merchant, isDemo } = await getActiveMerchant();
    if (isDemo) {
      return NextResponse.json(
        { error: "Sign in to your merchant account to resend the activation email." },
        { status: 401 }
      );
    }

    const targetEmail = merchant.pendingEmail || merchant.email;

    if (merchant.emailVerified && !merchant.pendingEmail) {
      return NextResponse.json({
        ok: true,
        alreadyVerified: true,
        message: "Your email address is already activated.",
      });
    }

    const acctRl = checkRateLimit({
      namespace: "auth:resend-verification:acct",
      key: merchant.id,
      limit: 4,
      windowMs: 15 * 60 * 1000,
    });
    if (!acctRl.allowed) {
      return NextResponse.json(
        { error: "Please wait a few minutes before requesting another activation email." },
        { status: 429, headers: { "Retry-After": String(acctRl.retryAfterSec) } }
      );
    }

    const { rawToken, tokenHash, expiresAt } = generateEmailVerificationToken();

    await db.merchant.update({
      where: { id: merchant.id },
      data: {
        emailVerificationTokenHash: tokenHash,
        emailVerificationExpiresAt: expiresAt,
      },
    });

    const verifyUrl = `${getAppBaseUrl()}/onboarding?token=${rawToken}`;
    const delivery = await sendEmailVerificationEmail({
      merchantId: merchant.id,
      storeName: merchant.name,
      toEmail: targetEmail,
      verifyUrl,
    });

    return NextResponse.json({
      ok: true,
      alreadyVerified: false,
      deliveryStatus: delivery.status,
      message:
        delivery.status === "SENT"
          ? `A fresh activation link has been sent to ${targetEmail}.`
          : `Activation email queued for ${targetEmail}. Check your inbox or spam folder.`,
    });
  } catch (err) {
    console.error("POST /api/auth/resend-verification failed:", err);
    return NextResponse.json(
      { error: "Unable to resend activation email right now." },
      { status: 500 }
    );
  }
}
