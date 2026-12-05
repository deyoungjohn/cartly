import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const AES_ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

export function sha256Hex(data: Uint8Array | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function normalizeHex32(hex: string, label: string): Buffer {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (!/^[a-f0-9]{64}$/i.test(clean)) {
    throw new Error(`${label} must be 32 bytes (64 hex characters)`);
  }
  return Buffer.from(clean, "hex");
}

export function parseMasterKey(hexKey = process.env.CARTLY_MASTER_KEY): Buffer {
  if (!hexKey) {
    throw new Error("CARTLY_MASTER_KEY is not configured");
  }
  return normalizeHex32(hexKey, "CARTLY_MASTER_KEY");
}

/**
 * Generates a fresh 32-byte Fiber payment preimage and its SHA-256 payment hash.
 * Both are returned with 0x prefix for Fiber JSON-RPC compatibility.
 */
export function generatePreimageAndHash(): {
  preimageHex: string;
  paymentHashHex: string;
} {
  const preimageBytes = randomBytes(KEY_BYTES);
  const paymentHash = sha256Hex(preimageBytes);
  return {
    preimageHex: `0x${preimageBytes.toString("hex")}`,
    paymentHashHex: `0x${paymentHash}`,
  };
}

/**
 * Encrypts a digital product file once with a random 32-byte FEK.
 * Binary blob format: [12-byte IV][ciphertext][16-byte GCM authTag]
 * (matches Web Crypto API AES-GCM output layout).
 */
export function encryptFilePayload(plaintext: Uint8Array | Buffer): {
  fek: Buffer;
  encryptedBlob: Buffer;
  fileSha256: string;
} {
  const fek = randomBytes(KEY_BYTES);
  const iv = randomBytes(IV_BYTES);
  const fileSha256 = sha256Hex(plaintext);

  const cipher = createCipheriv(AES_ALGORITHM, fek, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Web Crypto decrypt expects ciphertext || authTag immediately after the 12-byte IV
  const encryptedBlob = Buffer.concat([iv, ciphertext, authTag]);

  return { fek, encryptedBlob, fileSha256 };
}

/**
 * Wraps a 32-byte key with a 32-byte wrapping key using AES-256-GCM.
 * Format: base64(iv).base64(authTag).base64(ciphertext)
 */
export function wrapKey(keyToWrap: Buffer, wrappingKey: Buffer): string {
  if (keyToWrap.length !== KEY_BYTES) {
    throw new Error(`keyToWrap must be ${KEY_BYTES} bytes`);
  }
  if (wrappingKey.length !== KEY_BYTES) {
    throw new Error(`wrappingKey must be ${KEY_BYTES} bytes`);
  }

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(AES_ALGORITHM, wrappingKey, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  const ciphertext = Buffer.concat([cipher.update(keyToWrap), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    iv.toString("base64"),
    authTag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

/**
 * Unwraps a key serialized as base64(iv).base64(authTag).base64(ciphertext).
 */
export function unwrapKey(wrapped: string, wrappingKey: Buffer): Buffer {
  if (wrappingKey.length !== KEY_BYTES) {
    throw new Error(`wrappingKey must be ${KEY_BYTES} bytes`);
  }
  const parts = wrapped.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid wrapped key format");
  }

  const iv = Buffer.from(parts[0], "base64");
  const authTag = Buffer.from(parts[1], "base64");
  const ciphertext = Buffer.from(parts[2], "base64");

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Invalid wrapped key IV or authTag length");
  }

  const decipher = createDecipheriv(AES_ALGORITHM, wrappingKey, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function wrapFekForStorage(fek: Buffer, masterKey: Buffer): string {
  return wrapKey(fek, masterKey);
}

export function unwrapFekFromStorage(
  encryptedFek: string,
  masterKey: Buffer
): Buffer {
  return unwrapKey(encryptedFek, masterKey);
}

export function wrapPreimageForStorage(
  preimageHex: string,
  masterKey: Buffer
): string {
  const preimageBytes = normalizeHex32(preimageHex, "payment_preimage");
  return wrapKey(preimageBytes, masterKey);
}

export function unwrapPreimageFromStorage(
  encryptedPreimage: string,
  masterKey: Buffer
): string {
  const preimageBytes = unwrapKey(encryptedPreimage, masterKey);
  return `0x${preimageBytes.toString("hex")}`;
}

/**
 * Wraps the product FEK with a per-order Fiber payment_preimage so paying the
 * Fiber invoice atomically grants decryption capability exclusively to that buyer.
 */
export function wrapFekForOrder(fek: Buffer, preimageHex: string): string {
  const preimageBytes = normalizeHex32(preimageHex, "payment_preimage");
  return wrapKey(fek, preimageBytes);
}
