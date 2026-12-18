import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export function downloadTokenCookieName(orderId: string): string {
  return `cartly_dl_${orderId}`;
}

export function generateBuyerDownloadToken(): {
  token: string;
  tokenHash: string;
} {
  const token = randomBytes(24).toString("base64url");
  return {
    token,
    tokenHash: hashDownloadToken(token),
  };
}

export function hashDownloadToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function verifyBuyerDownloadToken(
  token: string | null | undefined,
  expectedHash: string | null | undefined
): boolean {
  // Always fail closed if the order has no download token hash or no candidate token.
  if (!expectedHash || !token) return false;
  if (!/^[0-9a-f]{64}$/i.test(expectedHash)) return false;
  const candidateHash = hashDownloadToken(token);
  const a = Buffer.from(candidateHash, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Extracts the buyer download token strictly from the `x-download-token` header
 * or the order-scoped HttpOnly cookie — never from URL query parameters.
 */
export function extractDownloadTokenFromRequest(
  req: NextRequest,
  orderId: string
): string | null {
  const headerToken = req.headers.get("x-download-token")?.trim();
  if (headerToken) return headerToken;

  const cookieToken = req.cookies.get(downloadTokenCookieName(orderId))?.value?.trim();
  if (cookieToken) return cookieToken;

  return null;
}
