import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Merchant } from "@prisma/client";
import { cookies } from "next/headers";
import { getSessionSigningKey } from "@/lib/crypto/master-key";
import { db } from "@/lib/db";

export const DEFAULT_MERCHANT_SLUG = "nusantara-studio";
export const SESSION_COOKIE_NAME = "cartly_merchant_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface VerifiedSessionPayload {
  merchantId: string;
  sessionVersion: number;
}

export function signMerchantSessionToken(
  merchantId: string,
  sessionVersion = 1,
  ttlSec = SESSION_TTL_SECONDS,
  nowSec = Math.floor(Date.now() / 1000)
): string {
  const exp = nowSec + ttlSec;
  const payload = `${merchantId}.${sessionVersion}.${exp}`;
  const sig = createHmac("sha256", getSessionSigningKey())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifyMerchantSessionToken(
  token: string,
  nowSec = Math.floor(Date.now() / 1000)
): VerifiedSessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 4) return null;

  const [merchantId, verRaw, expRaw, sigHex] = parts;
  if (
    !merchantId ||
    !/^\d+$/.test(verRaw) ||
    !/^\d+$/.test(expRaw) ||
    !/^[0-9a-f]{64}$/i.test(sigHex)
  ) {
    return null;
  }

  const sessionVersion = Number(verRaw);
  const exp = Number(expRaw);
  if (!Number.isSafeInteger(sessionVersion) || !Number.isFinite(exp) || exp <= nowSec) {
    return null;
  }

  const payload = `${merchantId}.${verRaw}.${expRaw}`;
  const expectedHex = createHmac("sha256", getSessionSigningKey())
    .update(payload)
    .digest("hex");

  const a = Buffer.from(sigHex, "hex");
  const b = Buffer.from(expectedHex, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  return { merchantId, sessionVersion };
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
 * 1. If a signed, unexpired session cookie is present and matches `sessionVersion`, returns that merchant.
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
      const verified = verifyMerchantSessionToken(rawToken);
      if (verified) {
        const found = await db.merchant.findUnique({
          where: { id: verified.merchantId },
        });
        if (found && found.sessionVersion === verified.sessionVersion) {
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
 * Enforces an authenticated non-demo merchant session for all state-changing endpoints.
 */
export async function requireAuthenticatedMerchant(): Promise<Merchant> {
  const { merchant, isDemo } = await getActiveMerchant();
  if (isDemo) {
    throw new Error("AUTH_REQUIRED");
  }
  return merchant;
}

/**
 * Read-only helper for dashboard pages and GET routes.
 * Automatically scopes to the signed-in merchant workspace or demo preview.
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
