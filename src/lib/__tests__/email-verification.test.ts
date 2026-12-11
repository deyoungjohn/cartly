import { describe, expect, it } from "vitest";
import {
  EMAIL_VERIFICATION_TTL_MS,
  generateEmailVerificationToken,
  hashEmailVerificationToken,
  isVerificationTokenExpired,
} from "../auth/email-verification";

describe("email verification tokens", () => {
  it("generates a 64-char hex token with matching SHA-256 hash and 24h expiry", () => {
    const now = new Date("2026-12-11T12:00:00.000Z");
    const pair = generateEmailVerificationToken(now);

    expect(pair.rawToken).toMatch(/^[a-f0-9]{64}$/);
    expect(pair.tokenHash).toBe(hashEmailVerificationToken(pair.rawToken));
    expect(pair.tokenHash).not.toBe(pair.rawToken);
    expect(pair.expiresAt.getTime()).toBe(
      now.getTime() + EMAIL_VERIFICATION_TTL_MS
    );
  });

  it("produces distinct tokens on consecutive generations", () => {
    const a = generateEmailVerificationToken();
    const b = generateEmailVerificationToken();
    expect(a.rawToken).not.toBe(b.rawToken);
    expect(a.tokenHash).not.toBe(b.tokenHash);
  });

  it("trims whitespace when hashing tokens and accurately evaluates expiry", () => {
    const now = new Date("2026-12-11T12:00:00.000Z");
    const pair = generateEmailVerificationToken(now);

    expect(hashEmailVerificationToken(`  ${pair.rawToken}\n`)).toBe(
      pair.tokenHash
    );
    expect(
      isVerificationTokenExpired(pair.expiresAt, new Date("2026-12-12T11:59:59.000Z"))
    ).toBe(false);
    expect(
      isVerificationTokenExpired(pair.expiresAt, new Date("2026-12-12T12:00:00.000Z"))
    ).toBe(true);
    expect(isVerificationTokenExpired(null, now)).toBe(true);
  });
});
