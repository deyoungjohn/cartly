import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  getActiveMerchant,
  getRegistrationWalletAddress,
  isAuthError,
  isWalletRegisteredMerchant,
  normalizeWalletAddress,
  requireAuthenticatedMerchant,
} from "@/lib/merchant-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EncryptedVaultSchema = z.object({
  version: z.literal(1),
  kdf: z.literal("PBKDF2-SHA256"),
  iterations: z.number().int().min(100_000).max(1_000_000),
  salt: z.string().min(16).max(128),
  iv: z.string().min(12).max(128),
  ciphertext: z.string().min(16).max(200_000),
  keyCount: z.number().int().min(0).max(10_000),
  updatedAt: z.string().min(10).max(64),
  keyMode: z.enum(["wallet", "passphrase"]).optional(),
  walletHint: z.string().max(64).optional(),
  signerAddress: z.string().trim().max(128).optional(),
});

export async function GET() {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    const isWalletRegistered = !isDemo && isWalletRegisteredMerchant(merchant);
    const registeredWalletAddress = isDemo
      ? null
      : getRegistrationWalletAddress(merchant);

    if (isDemo || !merchant.encryptedKeyVault) {
      return NextResponse.json({
        isDemo,
        isWalletRegistered,
        registeredWalletAddress,
        hasVault: false,
        keyCount: 0,
        updatedAt: null,
        vault: null,
      });
    }

    let parsedVault: z.infer<typeof EncryptedVaultSchema> | null = null;
    try {
      const raw = JSON.parse(merchant.encryptedKeyVault) as unknown;
      const result = EncryptedVaultSchema.safeParse(raw);
      if (result.success) {
        parsedVault = result.data;
      }
    } catch {
      parsedVault = null;
    }

    return NextResponse.json({
      isDemo: false,
      isWalletRegistered,
      registeredWalletAddress,
      hasVault: Boolean(parsedVault),
      keyCount: parsedVault?.keyCount ?? 0,
      updatedAt:
        merchant.encryptedKeyVaultUpdatedAt?.toISOString() ??
        parsedVault?.updatedAt ??
        null,
      vault: parsedVault,
    });
  } catch (err) {
    console.error("[GET /api/settings/e2ee-vault] failed:", err);
    return NextResponse.json(
      { error: "Failed to load encrypted key vault." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const merchant = await requireAuthenticatedMerchant();

    const body = (await request.json().catch(() => ({}))) as unknown;
    const parsed = EncryptedVaultSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Invalid encrypted vault envelope.",
        },
        { status: 400 }
      );
    }

    // Enforce same immutable registration wallet for merchants who registered with a wallet.
    // Email-registered merchants are NOT restricted to their payout wallet.
    const registeredWalletAddress = getRegistrationWalletAddress(merchant);

    if (registeredWalletAddress) {
      if (parsed.data.keyMode !== "wallet") {
        return NextResponse.json(
          {
            error:
              "This store was registered with a wallet. You must initialize and sync your vault using that same registration wallet.",
          },
          { status: 403 }
        );
      }
      if (
        !parsed.data.signerAddress ||
        normalizeWalletAddress(parsed.data.signerAddress) !==
          normalizeWalletAddress(registeredWalletAddress)
      ) {
        return NextResponse.json(
          {
            error:
              "Wallet mismatch: you must sign with the same wallet you used to register this store.",
          },
          { status: 403 }
        );
      }
    }

    const { signerAddress: _omitSigner, ...vaultEnvelope } = parsed.data;
    void _omitSigner;

    // Prevent an empty new browser (0 local keys) from accidentally wiping a non-empty cloud vault.
    if (vaultEnvelope.keyCount === 0 && merchant.encryptedKeyVault) {
      let existingKeyCount = 0;
      try {
        const existingRaw = JSON.parse(merchant.encryptedKeyVault) as {
          keyCount?: unknown;
        };
        if (typeof existingRaw?.keyCount === "number") {
          existingKeyCount = existingRaw.keyCount;
        }
      } catch {
        existingKeyCount = 0;
      }
      if (existingKeyCount > 0) {
        return NextResponse.json(
          {
            error: `Refusing to overwrite your encrypted cloud vault (${existingKeyCount} backed-up ${existingKeyCount === 1 ? "key" : "keys"}) with 0 local keys. Restore your vault into this browser first.`,
          },
          { status: 409 }
        );
      }
    }

    const now = new Date();
    const serialized = JSON.stringify(vaultEnvelope);

    await db.merchant.update({
      where: { id: merchant.id },
      data: {
        encryptedKeyVault: serialized,
        encryptedKeyVaultUpdatedAt: now,
      },
    });

    return NextResponse.json({
      ok: true,
      hasVault: true,
      keyCount: vaultEnvelope.keyCount,
      updatedAt: now.toISOString(),
    });
  } catch (err) {
    if (isAuthError(err)) {
      return NextResponse.json(
        {
          error:
            err.status === 403
              ? err.message
              : "Sign in with your merchant account to sync an encrypted cloud vault.",
        },
        { status: err.status }
      );
    }
    console.error("[PUT /api/settings/e2ee-vault] failed:", err);
    return NextResponse.json(
      { error: "Failed to save encrypted key vault." },
      { status: 500 }
    );
  }
}
