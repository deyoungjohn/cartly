import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/lib/db";
import { sendMerchantWelcomeEmail } from "@/lib/email";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signMerchantSessionToken,
} from "@/lib/merchant-session";
import { slugifyProductName } from "@/lib/slug";

export const dynamic = "force-dynamic";

const SignupSchema = z.object({
  name: z.string().trim().min(2, "Store name must be at least 2 characters").max(80),
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export async function POST(request: Request) {
  try {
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

    const merchant = await db.merchant.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash: hashPassword(parsed.data.password),
        slug,
        walletAddress: null,
        webhookSecret: randomBytes(32).toString("hex"),
        welcomeEmailSentAt: new Date(),
      },
    });

    void sendMerchantWelcomeEmail({
      merchantId: merchant.id,
      storeName: merchant.name,
      toEmail: merchant.email,
    });

    const token = signMerchantSessionToken(merchant.id, merchant.sessionVersion);
    const res = NextResponse.json(
      {
        authenticated: true,
        isDemo: false,
        merchant: {
          id: merchant.id,
          name: merchant.name,
          email: merchant.email,
          slug: merchant.slug,
          walletAddress: merchant.walletAddress,
          fiberNodePubkey: merchant.fiberNodePubkey,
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
  } catch (err) {
    return NextResponse.json(
      { error: "Sign up failed" },
      { status: 500 }
    );
  }
}
