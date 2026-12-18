import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { sendPasswordResetEmail } from "@/lib/email";
import { getAppBaseUrl } from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

const forgotSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
});

const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes

export async function POST(req: NextRequest) {
  try {
    const clientIp = getTrustedClientIp(req);
    const ipRl = checkRateLimit({
      namespace: "auth:forgot:ip",
      key: clientIp,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!ipRl.allowed) {
      return NextResponse.json(
        { error: "Too many password reset requests. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(ipRl.retryAfterSec) } }
      );
    }

    const body = await req.json();
    const parsed = forgotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid email address" },
        { status: 400 }
      );
    }

    const { email } = parsed.data;
    const emailRl = checkRateLimit({
      namespace: "auth:forgot:email",
      key: email,
      limit: 4,
      windowMs: 15 * 60 * 1000,
    });

    if (emailRl.allowed) {
      const merchant = await db.merchant.findUnique({ where: { email } });

      if (merchant) {
        const rawToken = randomBytes(32).toString("hex");
        const tokenHash = createHash("sha256").update(rawToken).digest("hex");
        const expiresAt = new Date(Date.now() + RESET_TTL_MS);

        await db.merchant.update({
          where: { id: merchant.id },
          data: {
            passwordResetTokenHash: tokenHash,
            passwordResetExpiresAt: expiresAt,
          },
        });

        const resetUrl = `${getAppBaseUrl()}/reset-password?token=${rawToken}`;
        await sendPasswordResetEmail({
          merchantId: merchant.id,
          storeName: merchant.name,
          toEmail: merchant.email,
          resetUrl,
        });
      }
    }

    // Always return generic 200 to prevent account enumeration
    return NextResponse.json({
      ok: true,
      message:
        "If an account exists for that email, a password reset link has been sent. Check your inbox (and spam folder).",
    });
  } catch (err) {
    console.error("POST /api/auth/forgot-password failed:", err);
    return NextResponse.json(
      { error: "Unable to process password reset right now." },
      { status: 500 }
    );
  }
}
