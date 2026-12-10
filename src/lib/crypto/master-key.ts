import { createHmac } from "node:crypto";
import { parseMasterKey } from "@/lib/crypto/envelope";

const ALL_ZERO_KEY = "0".repeat(64);

/**
 * Returns the 64-hex-char CARTLY_MASTER_KEY.
 * In production runtime, fails fast if missing or equal to the all-zero placeholder.
 */
export function getMasterKeyHex(): string {
  const raw = process.env.CARTLY_MASTER_KEY?.trim();
  const isProdRuntime =
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build";

  if (!raw || raw === ALL_ZERO_KEY) {
    if (isProdRuntime) {
      throw new Error(
        "CARTLY_MASTER_KEY must be configured with a non-zero 32-byte hex key in production"
      );
    }
    return ALL_ZERO_KEY;
  }

  return raw;
}

export function getMasterKeyBuffer(): Buffer {
  return parseMasterKey(getMasterKeyHex());
}

/**
 * Derives a domain-separated 32-byte subkey for signing merchant session cookies
 * so cookie signing never shares the raw envelope-encryption master key directly.
 */
export function getSessionSigningKey(): Buffer {
  return createHmac("sha256", getMasterKeyBuffer())
    .update("cartly-session-signing-v2")
    .digest();
}
