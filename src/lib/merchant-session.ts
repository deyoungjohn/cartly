import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Merchant } from "@prisma/client";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

export const DEFAULT_MERCHANT_SLUG = "nusantara-studio";
export const SESSION_COOKIE_NAME = "cartly_merchant_session";

function getSigningSecret(): string {
  return (
    process.env.CARTLY_MASTER_KEY ??
    "0000000000000000000000000000000000000000000000000000000000000000"
  );
}

export function signMerchantSessionToken(merchantId: string): string {
  const sig = createHmac("sha256", getSigningSecret())
    .update(merchantId)
    .digest("hex");
  return `${merchantId}.${sig}`;
}

export function verifyMerchantSessionToken(token: string): string | null {
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const merchantId = token.slice(0, idx);
  const sigHex = token.slice(idx + 1);
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) return null;

  const expectedHex = createHmac("sha256", getSigningSecret())
    .update(merchantId)
    .digest("hex");

  const a = Buffer.from(sigHex, "hex");
  const b = Buffer.from(expectedHex, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return merchantId;
}

export function normalizeWalletAddress(raw: string): string {
  const trimmed = raw.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return trimmed;
}

export function isValidWalletAddress(raw: string): boolean {
  const trimmed = raw.trim();
  // EVM 0x address, CKB ckt1/ckb1 address, or Fiber 33-byte compressed pubkey (02/03 + 64 hex)
  return (
    /^0x[0-9a-fA-F]{40}$/.test(trimmed) ||
    /^ck[bt]1[0-9a-z]{30,120}$/i.test(trimmed) ||
    /^(0x)?0[23][0-9a-fA-F]{64}$/.test(trimmed)
  );
}

export function formatShortWallet(address: string | null | undefined): string {
  if (!address) return "Demo Workspace";
  if (address.length <= 14) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/**
 * Always returns the Nusantara Studio demo merchant (used by /demo seeding).
 */
export async function getDemoMerchant(): Promise<Merchant> {
  const existing = await db.merchant.findUnique({
    where: { slug: DEFAULT_MERCHANT_SLUG },
  });
  if (existing) return existing;

  return db.merchant.create({
    data: {
      name: "Nusantara Studio",
      email: "merchant@cartly.demo",
      passwordHash: "demo-workspace-no-password",
      slug: DEFAULT_MERCHANT_SLUG,
      webhookSecret: randomBytes(32).toString("hex"),
    },
  });
}

/**
 * Resolves the active merchant for the current request:
 * 1. If a signed wallet session cookie is present and valid, returns that wallet's merchant.
 * 2. Otherwise falls back to the demo merchant so unauthenticated exploration works cleanly.
 */
export async function getActiveMerchant(): Promise<{
  merchant: Merchant;
  isDemo: boolean;
}> {
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (rawToken) {
      const merchantId = verifyMerchantSessionToken(rawToken);
      if (merchantId) {
        const found = await db.merchant.findUnique({
          where: { id: merchantId },
        });
        if (found) {
          return {
            merchant: found,
            isDemo: found.slug === DEFAULT_MERCHANT_SLUG && !found.walletAddress,
          };
        }
      }
    }
  } catch {
    // Outside request context (e.g., CLI scripts or tests) — fall back to demo merchant.
  }

  const demo = await getDemoMerchant();
  return { merchant: demo, isDemo: true };
}

/**
 * Backward-compatible helper used across API routes and server pages.
 * Automatically scopes to the connected wallet's merchant workspace when signed in.
 */
export async function getOrCreateDefaultMerchant(): Promise<Merchant> {
  const { merchant } = await getActiveMerchant();
  return merchant;
}

/**
 * Finds or creates a dedicated merchant workspace bound to a wallet address.
 */
export async function findOrCreateWalletMerchant(input: {
  walletAddress: string;
  storeName?: string;
}): Promise<Merchant> {
  const normalized = normalizeWalletAddress(input.walletAddress);
  const existing = await db.merchant.findUnique({
    where: { walletAddress: normalized },
  });

  if (existing) {
    if (input.storeName && input.storeName.trim().length >= 2 && existing.name !== input.storeName.trim()) {
      return db.merchant.update({
        where: { id: existing.id },
        data: { name: input.storeName.trim().slice(0, 80) },
      });
    }
    return existing;
  }

  const shortTag = normalized.replace(/^0x/i, "").slice(0, 6).toLowerCase();
  const suffix = randomBytes(2).toString("hex");
  const slug = `store-${shortTag}-${suffix}`;
  const defaultName =
    input.storeName && input.storeName.trim().length >= 2
      ? input.storeName.trim().slice(0, 80)
      : `Store ${formatShortWallet(normalized)}`;

  return db.merchant.create({
    data: {
      name: defaultName,
      email: `${slug}@wallet.cartly.app`,
      passwordHash: "wallet-authenticated",
      slug,
      walletAddress: normalized,
      fiberNodePubkey: /^(0x)?0[23][0-9a-fA-F]{64}$/.test(normalized)
        ? normalized
        : null,
      webhookSecret: randomBytes(32).toString("hex"),
    },
  });
}

export function getAppBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
}
