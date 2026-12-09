import { describe, expect, it } from "vitest";
import {
  appendLinkKeyToUrl,
  base64UrlToBytes,
  decryptBlobInBrowser,
  encryptFileZeroKnowledgeInBrowser,
  parseLinkKeyFromHash,
  unlockDigitalDelivery,
} from "@/lib/crypto/browser";
import {
  encryptFilePayload,
  generatePreimageAndHash,
  parseMasterKey,
  unwrapFekFromStorage,
  wrapFekForOrder,
  wrapFekForStorage,
} from "@/lib/crypto/envelope";

const TEST_MASTER_KEY = parseMasterKey(
  "1111111111111111111111111111111111111111111111111111111111111111"
);

describe("Zero-Knowledge End-to-End Encryption (2-of-2 Split: #k= + Fiber HTLC)", () => {
  it("encrypts client-side, keeps plaintext unreadable to Cartly server, and decrypts cleanly for paid buyer", async () => {
    const secretFile = new TextEncoder().encode(
      "CONFIDENTIAL DESIGN SYSTEM SOURCE — Cartly must never be able to read this."
    );

    // 1. Merchant browser encrypts locally before upload
    const encrypted = await encryptFileZeroKnowledgeInBrowser(secretFile);
    expect(encrypted.fileSizeBytes).toBe(secretFile.byteLength);
    expect(encrypted.fileSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(encrypted.encryptedBlob.byteLength).toBeGreaterThan(
      secretFile.byteLength
    );

    // Ciphertext does not contain plaintext
    const blobText = new TextDecoder().decode(encrypted.encryptedBlob);
    expect(blobText).not.toContain("CONFIDENTIAL DESIGN SYSTEM");

    // 2. Cartly server receives ONLY encryptedBlob + serverShare (never FEK or linkKey)
    const serverShareBuf = Buffer.from(encrypted.serverShareBase64, "base64");
    expect(serverShareBuf.byteLength).toBe(32);
    const storedEncryptedShare = wrapFekForStorage(serverShareBuf, TEST_MASTER_KEY);

    // 3. Buyer initiates Fiber order -> server wraps ONLY serverShare with order preimage
    const { preimageHex } = generatePreimageAndHash();
    const unwrappedShareOnServer = unwrapFekFromStorage(
      storedEncryptedShare,
      TEST_MASTER_KEY
    );
    const wrappedForOrder = wrapFekForOrder(unwrappedShareOnServer, preimageHex);

    // 4. Paid buyer receives encryptedBlob + wrappedForOrder + preimage and already has #k= in URL hash
    const hostedLink = appendLinkKeyToUrl(
      "https://cartly.incepture.dev/pay/secret-kit",
      encrypted.linkKeyBase64Url
    );
    const parsedHashKey = parseLinkKeyFromHash(new URL(hostedLink).hash);
    expect(parsedHashKey).toBe(encrypted.linkKeyBase64Url);

    const unlocked = await unlockDigitalDelivery({
      encryptedBlob: encrypted.encryptedBlob,
      wrappedFek: wrappedForOrder,
      preimageHex,
      expectedSha256: encrypted.fileSha256,
      linkKeyBase64Url: parsedHashKey,
    });

    expect(new TextDecoder().decode(unlocked.plaintext)).toBe(
      "CONFIDENTIAL DESIGN SYSTEM SOURCE — Cartly must never be able to read this."
    );
    expect(unlocked.sha256).toBe(encrypted.fileSha256);
  });

  it("proves Cartly server CANNOT decrypt the file even with full DB + masterKey + preimage access", async () => {
    const secretFile = new TextEncoder().encode("Top secret course PDF bytes");
    const encrypted = await encryptFileZeroKnowledgeInBrowser(secretFile);

    const serverShareBuf = Buffer.from(encrypted.serverShareBase64, "base64");
    const { preimageHex } = generatePreimageAndHash();
    const wrappedForOrder = wrapFekForOrder(serverShareBuf, preimageHex);

    // Attempting to decrypt using only serverShare (no #k= linkKey) MUST fail AES-GCM auth
    await expect(
      unlockDigitalDelivery({
        encryptedBlob: encrypted.encryptedBlob,
        wrappedFek: wrappedForOrder,
        preimageHex,
        expectedSha256: encrypted.fileSha256,
      })
    ).rejects.toThrow();

    await expect(
      decryptBlobInBrowser(
        encrypted.encryptedBlob,
        new Uint8Array(serverShareBuf),
        encrypted.fileSha256
      )
    ).rejects.toThrow();
  });

  it("proves an unpaid visitor with #k= linkKey alone CANNOT decrypt without paying Fiber invoice", async () => {
    const secretFile = new TextEncoder().encode("Unpaid visitor must not read this");
    const encrypted = await encryptFileZeroKnowledgeInBrowser(secretFile);
    const linkKeyBytes = base64UrlToBytes(encrypted.linkKeyBase64Url);

    // Trying to decrypt encryptedBlob using only linkKeyBytes MUST fail AES-GCM auth
    await expect(
      decryptBlobInBrowser(
        encrypted.encryptedBlob,
        linkKeyBytes,
        encrypted.fileSha256
      )
    ).rejects.toThrow();
  });

  it("rejects a wrong #k= fragment during buyer unlock", async () => {
    const secretFile = new TextEncoder().encode("Tampered key test");
    const encrypted = await encryptFileZeroKnowledgeInBrowser(secretFile);
    const otherEncrypted = await encryptFileZeroKnowledgeInBrowser(secretFile);

    const serverShareBuf = Buffer.from(encrypted.serverShareBase64, "base64");
    const { preimageHex } = generatePreimageAndHash();
    const wrappedForOrder = wrapFekForOrder(serverShareBuf, preimageHex);

    await expect(
      unlockDigitalDelivery({
        encryptedBlob: encrypted.encryptedBlob,
        wrappedFek: wrappedForOrder,
        preimageHex,
        expectedSha256: encrypted.fileSha256,
        linkKeyBase64Url: otherEncrypted.linkKeyBase64Url,
      })
    ).rejects.toThrow();
  });

  it("validates #k= hash parsing and rejects invalid or truncated fragments", () => {
    expect(parseLinkKeyFromHash("")).toBeNull();
    expect(parseLinkKeyFromHash("#k=short")).toBeNull();
    expect(parseLinkKeyFromHash("#other=abc")).toBeNull();
    expect(parseLinkKeyFromHash("#k=not!valid!base64url!")).toBeNull();
  });

  it("remains backward-compatible with legacy server-encrypted digital products", async () => {
    const legacyBytes = Buffer.from("Legacy demo UI kit file", "utf8");
    const { fek, encryptedBlob, fileSha256 } = encryptFilePayload(legacyBytes);
    const { preimageHex } = generatePreimageAndHash();
    const wrappedForOrder = wrapFekForOrder(fek, preimageHex);

    const unlocked = await unlockDigitalDelivery({
      encryptedBlob: new Uint8Array(encryptedBlob),
      wrappedFek: wrappedForOrder,
      preimageHex,
      expectedSha256: fileSha256,
    });

    expect(new TextDecoder().decode(unlocked.plaintext)).toBe(
      "Legacy demo UI kit file"
    );
  });
});
