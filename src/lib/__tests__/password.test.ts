import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

describe("scrypt password auth", () => {
  it("hashes passwords with unique salts and verifies correctly", () => {
    const h1 = hashPassword("super-secret-pass-123");
    const h2 = hashPassword("super-secret-pass-123");

    expect(h1).not.toBe(h2);
    expect(verifyPassword("super-secret-pass-123", h1)).toBe(true);
    expect(verifyPassword("super-secret-pass-123", h2)).toBe(true);
    expect(verifyPassword("wrong-password", h1)).toBe(false);
    expect(verifyPassword("anything", "not-a-valid-hash")).toBe(false);
  });
});
