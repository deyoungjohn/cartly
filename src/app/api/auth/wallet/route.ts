import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  CccSignatureSchema,
  WALLET_NONCE_COOKIE_NAME,
  consumeSignedWalletNonce,
  verifyCccWalletSignature,
  verifyEvmWalletSignature,
} from "@/lib/auth/wallet-challenge";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  findMerchantByWallet,
  findOrCreateWalletMerchant,
  getActiveMerchant,
  getAppBaseUrl,
  isValidWalletAddress,
  normalizeWalletAddress,
  signMerchantSessionToken,
} from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ConnectWalletSchema = z.object({
  walletAddress: z
    .string()
    .trim()
    .min(10, "Wallet address is required")
    .refine(isValidWalletAddress, {
      message:
        "Enter a valid CKB (ckt1.../ckb1...), EVM (0x...), or Fiber pubkey address",
    }),
  storeName: z.string().trim().max(80).optional(),
  bindToCurrent: z.boolean().optional(),
  message: z.string().trim().min(10).max(2000).optional(),
  signature: z
    .string()
    .trim()
    .regex(/^0x[0-9a-fA-F]{128,132}$/, "Invalid EIP-191 wallet signature")
    .optional(),
  cccSignature: CccSignatureSchema.optional(),
});

function resolveExpectedWalletOrigin(request: Request): string {
  const configuredOrigin = new URL(getAppBaseUrl()).origin;
  if (process.env.NODE_ENV === "production") {
    return configuredOrigin;
  }
  const reqOrigin = request.headers.get("origin")?.trim();
  if (reqOrigin) {
    try {
      return new URL(reqOrigin).origin;
    } catch {
      // fall through
    }
  }
  return configuredOrigin;
}

export async function POST(request: Request) {
  try {
    const clientIp = getTrustedClientIp(request);
    const rl = checkRateLimit({
      namespace: "auth:wallet",
      key: clientIp,
      limit: 20,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many wallet authentication attempts. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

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
    const isBindingToAuthenticatedAccount =
      !active.isDemo &&
      (parsed.data.bindToCurrent || !active.merchant.walletAddress);

    // R2-L2: Require email verification before linking a wallet to an email/password account
    if (
      isBindingToAuthenticatedAccount &&
      active.merchant.passwordHash !== "wallet-authenticated" &&
      !active.merchant.emailVerified
    ) {
      return NextResponse.json(
        {
          error:
            "Verify your email address before linking a wallet to your merchant account.",
        },
        { status: 403 }
      );
    }

    const cookieStore = await cookies();
    const nonceCookie = cookieStore.get(WALLET_NONCE_COOKIE_NAME)?.value;

    const hasCccProof = Boolean(parsed.data.cccSignature && parsed.data.message);
    const hasEvmProof = Boolean(
      parsed.data.signature &&
        parsed.data.message &&
        /^0x[0-9a-fA-F]{40}$/.test(normalized)
    );

    // Always require cryptographic ownership proof AND server-side single-use
    // nonce consumption for both direct wallet sign-in and account binding.
    if (!hasCccProof && !hasEvmProof) {
      return NextResponse.json(
        {
          error:
            "Wallet sign-in and linking require a cryptographic signature from JoyID / CKB (CCC) or an EVM wallet.",
        },
        { status: 401 }
      );
    }

    const expectedNonce = await consumeSignedWalletNonce(nonceCookie);
    if (!expectedNonce) {
      return NextResponse.json(
        { error: "Expired or already-used wallet challenge nonce. Please retry." },
        { status: 401 }
      );
    }

    const expectedOrigin = resolveExpectedWalletOrigin(request);

    const valid = hasCccProof
      ? await verifyCccWalletSignature({
          address: normalized,
          message: parsed.data.message!,
          cccSignature: parsed.data.cccSignature!,
          expectedNonce,
          expectedOrigin,
        })
      : await verifyEvmWalletSignature({
          address: normalized,
          message: parsed.data.message!,
          signature: parsed.data.signature!,
          expectedNonce,
          expectedOrigin,
        });

    if (!valid) {
      return NextResponse.json(
        { error: "Wallet ownership signature verification failed." },
        { status: 401 }
      );
    }

    let merchant;

    if (isBindingToAuthenticatedAccount) {
      const taken = await db.merchant.findFirst({
        where: {
          OR: [{ walletAddress: normalized }, { authWalletAddress: normalized }],
          NOT: { id: active.merchant.id },
        },
      });
      if (taken) {
        return NextResponse.json(
          {
            error:
              "This wallet address is already linked to another merchant workspace.",
          },
          { status: 409 }
        );
      }

      // Preserve legacy registration wallet in authWalletAddress before updating payout walletAddress
      const backfillAuthWallet =
        active.merchant.passwordHash === "wallet-authenticated" &&
        !active.merchant.authWalletAddress &&
        active.merchant.walletAddress
          ? active.merchant.walletAddress
          : undefined;

      merchant = await db.merchant.update({
        where: { id: active.merchant.id },
        data: {
          walletAddress: normalized,
          ...(backfillAuthWallet ? { authWalletAddress: backfillAuthWallet } : {}),
          fiberNodePubkey:
            /^(0x)?0[23][0-9a-fA-F]{64}$/.test(normalized)
              ? normalized
              : active.merchant.fiberNodePubkey,
        },
      });
    } else {
      const existingWalletMerchant = await findMerchantByWallet(normalized);
      const trimmedStoreName = parsed.data.storeName?.trim() ?? "";
      if (!existingWalletMerchant && trimmedStoreName.length < 2) {
        return NextResponse.json(
          {
            error:
              "New wallet detected — enter your business name (at least 2 characters) above to create your store.",
            needsStoreName: true,
          },
          { status: 400 }
        );
      }
      merchant = await findOrCreateWalletMerchant({
        walletAddress: normalized,
        storeName: trimmedStoreName || undefined,
      });
    }

    const token = signMerchantSessionToken(
      merchant.id,
      merchant.sessionVersion
    );
    const res = NextResponse.json({
      authenticated: true,
      isDemo: false,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        authWalletAddress: merchant.authWalletAddress,
        fiberNodePubkey: merchant.fiberNodePubkey,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    // Clear single-use challenge nonce cookie after verification
    res.cookies.set(WALLET_NONCE_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });

    return res;
  } catch (err) {
    console.error("POST /api/auth/wallet failed:", err);
    return NextResponse.json(
      { error: "Failed to connect wallet" },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const active = await getActiveMerchant();
  if (!active.isDemo) {
    await db.merchant.update({
      where: { id: active.merchant.id },
      data: { sessionVersion: { increment: 1 } },
    });
  }

  const res = NextResponse.json({
    authenticated: false,
    isDemo: true,
  });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
