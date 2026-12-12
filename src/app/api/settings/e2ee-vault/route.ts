import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  getActiveMerchant,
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
});

export async function GET() {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    if (isDemo || !merchant.encryptedKeyVault) {
      return NextResponse.json({
        isDemo,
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
    if (!merchant) {
      return NextResponse.json(
        {
          error:
            "Sign in with your merchant account to sync an encrypted cloud vault.",
        },
        { status: 401 }
      );
    }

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

    const now = new Date();
    const serialized = JSON.stringify(parsed.data);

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
      keyCount: parsed.data.keyCount,
      updatedAt: now.toISOString(),
    });
  } catch (err) {
    console.error("[PUT /api/settings/e2ee-vault] failed:", err);
    return NextResponse.json(
      { error: "Failed to save encrypted key vault." },
      { status: 500 }
    );
  }
}
