import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE_NAME,
  findOrCreateWalletMerchant,
  isValidWalletAddress,
  signMerchantSessionToken,
} from "@/lib/merchant-session";

export const dynamic = "force-dynamic";

const ConnectWalletSchema = z.object({
  walletAddress: z
    .string()
    .trim()
    .min(10, "Wallet address is required")
    .refine(isValidWalletAddress, {
      message:
        "Enter a valid EVM (0x...), CKB (ckt1.../ckb1...), or Fiber pubkey address",
    }),
  storeName: z.string().trim().max(80).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = ConnectWalletSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid wallet address",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const merchant = await findOrCreateWalletMerchant({
      walletAddress: parsed.data.walletAddress,
      storeName: parsed.data.storeName,
    });

    const token = signMerchantSessionToken(merchant.id);
    const res = NextResponse.json({
      authenticated: true,
      isDemo: false,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        fiberNodePubkey: merchant.fiberNodePubkey,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Wallet sign-in failed" },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false, isDemo: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
