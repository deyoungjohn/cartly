import { NextResponse } from "next/server";
import { generateEmailVerificationToken } from "@/lib/auth/email-verification";
import { db } from "@/lib/db";
import { sendEmailVerificationEmail } from "@/lib/email";
import { getActiveMerchant, getAppBaseUrl } from "@/lib/merchant-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    if (isDemo) {
      return NextResponse.json(
        { error: "Sign in to your merchant account to resend the activation email." },
        { status: 401 }
      );
    }

    if (merchant.emailVerified) {
      return NextResponse.json({
        ok: true,
        alreadyVerified: true,
        message: "Your email address is already activated.",
      });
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
      toEmail: merchant.email,
      verifyUrl,
    });

    return NextResponse.json({
      ok: true,
      alreadyVerified: false,
      deliveryStatus: delivery.status,
      message:
        delivery.status === "SENT"
          ? `A fresh activation link has been sent to ${merchant.email}.`
          : `Activation email queued for ${merchant.email}. Check your inbox or spam folder.`,
    });
  } catch (err) {
    console.error("POST /api/auth/resend-verification failed:", err);
    return NextResponse.json(
      { error: "Unable to resend activation email right now." },
      { status: 500 }
    );
  }
}
