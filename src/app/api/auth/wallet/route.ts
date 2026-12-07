import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  findOrCreateWalletMerchant,
  getActiveMerchant,
  isValidWalletAddress,
  normalizeWalletAddress,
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
  bindToCurrent: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = ConnectWalletSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Invalid wallet address",
        },
        { status: 400 }
      );
    }

    const normalized = normalizeWalletAddress(parsed.data.walletAddress);
    const active = await getActiveMerchant();

    let merchant;

    // If an email-authenticated merchant is linking a payout wallet to their account
    if (!active.isDemo && (parsed.data.bindToCurrent || !active.merchant.walletAddress)) {
      const taken = await db.merchant.findUnique({
        where: { walletAddress: normalized },
      });
      if (taken && taken.id !== active.merchant.id) {
        return NextResponse.json(
          {
            error:
              "This wallet address is already linked to another merchant workspace.",
          },
          { status: 409 }
        );
      }

      merchant = await db.merchant.update({
        where: { id: active.merchant.id },
        data: {
          walletAddress: normalized,
          fiberNodePubkey:
            /^(0x)?0[23][0-9a-fA-F]{64}$/.test(normalized)
              ? normalized
              : active.merchant.fiberNodePubkey,
        },
      });
    } else {
      const existingWalletMerchant = await db.merchant.findUnique({
        where: { walletAddress: normalized },
      });
      const trimmedStoreName = parsed.data.storeName?.trim() ?? "";
      if (!existingWalletMerchant && trimmedStoreName.length < 2) {
        return NextResponse.json(
          { error: "Please enter your business name (at least 2 characters) to create your store." },
          { status: 400 }
        );
      }
      merchant = await findOrCreateWalletMerchant({
        walletAddress: normalized,
        storeName: trimmedStoreName || undefined,
      });
    }

    const token = signMerchantSessionToken(merchant.id);
    const res = NextResponse.json({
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
