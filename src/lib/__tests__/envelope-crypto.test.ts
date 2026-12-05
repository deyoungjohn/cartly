import { describe, expect, it } from "vitest";
import {
  encryptFilePayload,
  generatePreimageAndHash,
  parseMasterKey,
  unwrapFekFromStorage,
  unwrapPreimageFromStorage,
  wrapFekForOrder,
  wrapFekForStorage,
  wrapPreimageForStorage,
} from "@/lib/crypto/envelope";
import {
  unlockDigitalDelivery,
  unwrapFekInBrowser,
} from "@/lib/crypto/browser";

const TEST_MASTER_KEY = parseMasterKey("ab".repeat(32));

describe("Envelope AES-256-GCM + Fiber Preimage Cryptographic Flow", () => {
  it("encrypts once on server and decrypts cleanly in browser for multiple independent orders", async () => {
    const plaintext = Buffer.from(
      "Secret Figma + React UI Kit archive payload for Cartly!",
      "utf8"
    );
    const { fek, encryptedBlob, fileSha256 } = encryptFilePayload(plaintext);
    const encryptedFek = wrapFekForStorage(fek, TEST_MASTER_KEY);

    // Simulate two separate buyers purchasing the same DIGITAL product
    const order1 = generatePreimageAndHash();
    const order2 = generatePreimageAndHash();
    expect(order1.paymentHashHex).not.toBe(order2.paymentHashHex);

    const fekRecovered = unwrapFekFromStorage(encryptedFek, TEST_MASTER_KEY);
    const wrappedFek1 = wrapFekForOrder(fekRecovered, order1.preimageHex);
    const wrappedFek2 = wrapFekForOrder(fekRecovered, order2.preimageHex);
    expect(wrappedFek1).not.toBe(wrappedFek2);

    // Preimage round-trip encryption at rest
    const storedPreimage1 = wrapPreimageForStorage(
      order1.preimageHex,
      TEST_MASTER_KEY
    );
    expect(unwrapPreimageFromStorage(storedPreimage1, TEST_MASTER_KEY)).toBe(
      order1.preimageHex
    );

    // Both buyers decrypt the exact same encrypted blob using their unique Fiber preimage
    const unlocked1 = await unlockDigitalDelivery({
      encryptedBlob: new Uint8Array(encryptedBlob),
      wrappedFek: wrappedFek1,
      preimageHex: order1.preimageHex,
      expectedSha256: fileSha256,
    });
    const unlocked2 = await unlockDigitalDelivery({
      encryptedBlob: new Uint8Array(encryptedBlob),
      wrappedFek: wrappedFek2,
      preimageHex: order2.preimageHex,
      expectedSha256: fileSha256,
    });

    expect(Buffer.from(unlocked1.plaintext).toString("utf8")).toBe(
      plaintext.toString("utf8")
    );
    expect(Buffer.from(unlocked2.plaintext).toString("utf8")).toBe(
      plaintext.toString("utf8")
    );
    expect(unlocked1.sha256).toBe(fileSha256);
  });

  it("rejects decryption with a wrong Fiber preimage", async () => {
    const { fek } = encryptFilePayload(Buffer.from("protected asset"));
    const order = generatePreimageAndHash();
    const wrong = generatePreimageAndHash();
    const wrappedFek = wrapFekForOrder(fek, order.preimageHex);

    await expect(
      unwrapFekInBrowser(wrappedFek, wrong.preimageHex)
    ).rejects.toThrow();
  });

  it("rejects tampered ciphertext bytes", async () => {
    const { fek, encryptedBlob, fileSha256 } = encryptFilePayload(
      Buffer.from("authentic bytes")
    );
    const order = generatePreimageAndHash();
    const wrappedFek = wrapFekForOrder(fek, order.preimageHex);

    const tampered = new Uint8Array(encryptedBlob);
    tampered[tampered.length - 1] ^= 0xff;

    await expect(
      unlockDigitalDelivery({
        encryptedBlob: tampered,
        wrappedFek,
        preimageHex: order.preimageHex,
        expectedSha256: fileSha256,
      })
    ).rejects.toThrow();
  });

  it("rejects mismatched SHA-256 integrity commitment", async () => {
    const { fek, encryptedBlob } = encryptFilePayload(
      Buffer.from("authentic bytes")
    );
    const order = generatePreimageAndHash();
    const wrappedFek = wrapFekForOrder(fek, order.preimageHex);

    await expect(
      unlockDigitalDelivery({
        encryptedBlob: new Uint8Array(encryptedBlob),
        wrappedFek,
        preimageHex: order.preimageHex,
        expectedSha256: "0".repeat(64),
      })
    ).rejects.toThrow(/integrity mismatch/i);
  });
});
