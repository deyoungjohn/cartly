const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (!/^[a-f0-9]{64}$/i.test(clean)) {
    throw new Error("Expected 32-byte hex string (64 hex chars)");
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof atob === "function") {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(b64, "base64"));
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Unwraps the order's wrappedFek using the Fiber payment_preimage revealed on settlement.
 */
export async function unwrapFekInBrowser(
  wrappedFek: string,
  preimageHex: string
): Promise<Uint8Array> {
  const parts = wrappedFek.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid wrappedFek format");
  }

  const iv = base64ToBytes(parts[0]);
  const authTag = base64ToBytes(parts[1]);
  const ciphertext = base64ToBytes(parts[2]);

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Invalid wrappedFek IV or authTag length");
  }

  const preimageKey = await globalThis.crypto.subtle.importKey(
    "raw",
    toArrayBuffer(hexToBytes(preimageHex)),
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );

  // Web Crypto AES-GCM expects ciphertext || authTag
  const combined = concatBytes(ciphertext, authTag);
  const fekBuffer = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    preimageKey,
    toArrayBuffer(combined)
  );

  return new Uint8Array(fekBuffer);
}

/**
 * Decrypts [12-byte IV][ciphertext + 16-byte GCM authTag] in-browser and verifies SHA-256.
 */
export async function decryptBlobInBrowser(
  encryptedBlob: Uint8Array,
  fekBytes: Uint8Array,
  expectedSha256: string
): Promise<{
  plaintext: Uint8Array;
  sha256: string;
  verified: boolean;
}> {
  if (encryptedBlob.byteLength <= IV_BYTES + AUTH_TAG_BYTES) {
    throw new Error("Encrypted blob is too short");
  }

  const iv = encryptedBlob.slice(0, IV_BYTES);
  const ciphertextAndTag = encryptedBlob.slice(IV_BYTES);

  const fekKey = await globalThis.crypto.subtle.importKey(
    "raw",
    toArrayBuffer(fekBytes),
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );

  const plainBuffer = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    fekKey,
    toArrayBuffer(ciphertextAndTag)
  );

  const plaintext = new Uint8Array(plainBuffer);
  const hashBuffer = await globalThis.crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(plaintext)
  );
  const sha256 = bytesToHex(new Uint8Array(hashBuffer));
  const verified = sha256.toLowerCase() === expectedSha256.toLowerCase();

  return { plaintext, sha256, verified };
}

/**
 * Complete buyer-side unlock flow after Fiber invoice settles.
 */
export async function unlockDigitalDelivery(params: {
  encryptedBlob: Uint8Array;
  wrappedFek: string;
  preimageHex: string;
  expectedSha256: string;
}): Promise<{ plaintext: Uint8Array; sha256: string }> {
  const fek = await unwrapFekInBrowser(params.wrappedFek, params.preimageHex);
  const result = await decryptBlobInBrowser(
    params.encryptedBlob,
    fek,
    params.expectedSha256
  );

  if (!result.verified) {
    throw new Error(
      `Cryptographic integrity mismatch: expected ${params.expectedSha256}, got ${result.sha256}`
    );
  }

  return { plaintext: result.plaintext, sha256: result.sha256 };
}
