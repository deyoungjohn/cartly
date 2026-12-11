import { createHash, randomBytes } from "node:crypto";

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface EmailVerificationTokenPair {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
}

export function hashEmailVerificationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

export function generateEmailVerificationToken(
  now = new Date()
): EmailVerificationTokenPair {
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashEmailVerificationToken(rawToken);
  const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS);
  return { rawToken, tokenHash, expiresAt };
}

export function isVerificationTokenExpired(
  expiresAt: Date | null | undefined,
  now = new Date()
): boolean {
  if (!expiresAt) return true;
  return expiresAt.getTime() <= now.getTime();
}
