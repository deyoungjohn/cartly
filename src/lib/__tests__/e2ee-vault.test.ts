import { describe, expect, it } from "vitest";
import {
  decryptMerchantKeyVault,
  encryptMerchantKeyVault,
} from "../crypto/browser";

const SAMPLE_KEYS: Record<string, string> = {
  "cyber-handbook": "AbCdEfGhIjKlMnOpQrStUv",
  "synth-kit-pro": "1234567890abcdefghijkl",
};

describe("Zero-knowledge encrypted merchant E2EE key vault", () => {
  it("encrypts and decrypts #linkKeys round-trip without exposing plaintext in ciphertext", async () => {
    const passphrase = "correct-horse-battery-staple";
    const envelope = await encryptMerchantKeyVault(passphrase, SAMPLE_KEYS);

    expect(envelope.version).toBe(1);
    expect(envelope.kdf).toBe("PBKDF2-SHA256");
    expect(envelope.iterations).toBeGreaterThanOrEqual(210_000);
    expect(envelope.keyCount).toBe(2);

    const serialized = JSON.stringify(envelope);
    expect(serialized).not.toContain("cyber-handbook");
    expect(serialized).not.toContain("AbCdEfGhIjKlMnOpQrStUv");
    expect(serialized).not.toContain(passphrase);

    const restored = await decryptMerchantKeyVault(envelope, passphrase, false);
    expect(restored.restored).toBe(2);
    expect(restored.keys).toEqual(SAMPLE_KEYS);
  });

  it("rejects decryption with the wrong passphrase", async () => {
    const envelope = await encryptMerchantKeyVault(
      "strong-vault-passphrase",
      SAMPLE_KEYS
    );

    await expect(
      decryptMerchantKeyVault(envelope, "wrong-vault-passphrase", false)
    ).rejects.toThrow(/Incorrect vault passphrase/i);
  });

  it("enforces minimum 8-character passphrase on encrypt", async () => {
    await expect(
      encryptMerchantKeyVault("short", SAMPLE_KEYS)
    ).rejects.toThrow(/at least 8 characters/i);
  });
});
