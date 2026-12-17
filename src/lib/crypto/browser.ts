const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_BYTES = 32;
const SHORT_LINK_KEY_BYTES = 16; // 128-bit entropy -> 22 base64url chars
const V2_MASK_PREFIX = new TextEncoder().encode("cartly-e2ee-v2:");
const MERCHANT_E2EE_KEYS_STORAGE_KEY = "cartly:e2ee:keys:v1";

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

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === "function") {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...slice);
    }
    return btoa(binary);
  }
  return Buffer.from(bytes).toString("base64");
}

export function base64ToBytes(b64: string): Uint8Array {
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

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function base64UrlToBytes(b64u: string): Uint8Array {
  const clean = b64u.trim();
  const base64 = clean.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  return base64ToBytes(base64 + pad);
}

export function xorBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length !== b.length) {
    throw new Error(`XOR key length mismatch: ${a.length} vs ${b.length}`);
  }
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = a[i] ^ b[i];
  }
  return out;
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

function isSupportedLinkKeyByteLength(byteLength: number): boolean {
  return byteLength === SHORT_LINK_KEY_BYTES || byteLength === KEY_BYTES;
}

/**
 * Derives the 32-byte XOR mask from a link key fragment:
 * - v2 (16-byte / 22-char base64url): SHA-256("cartly-e2ee-v2:" || linkKey)
 * - v1 legacy (32-byte / 43-char base64url): raw 32 bytes directly
 */
export async function deriveLinkKeyMask(
  linkKeyBase64Url: string
): Promise<Uint8Array> {
  const decoded = base64UrlToBytes(linkKeyBase64Url);
  if (decoded.byteLength === SHORT_LINK_KEY_BYTES) {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      toArrayBuffer(concatBytes(V2_MASK_PREFIX, decoded))
    );
    return new Uint8Array(digest);
  }
  if (decoded.byteLength === KEY_BYTES) {
    return decoded;
  }
  throw new Error("Invalid zero-knowledge decryption key fragment");
}

export interface ZeroKnowledgeEncryptedFile {
  encryptedBlob: Uint8Array;
  serverShareBase64: string;
  linkKeyBase64Url: string;
  fileSha256: string;
  fileSizeBytes: number;
}

/**
 * Zero-Knowledge client-side encryption for DIGITAL products (v2 short fragment).
 * Runs exclusively in the merchant's browser before upload:
 *   1. Generates a random 32-byte File Encryption Key (FEK) and 12-byte IV.
 *   2. Computes SHA-256(plaintext) locally.
 *   3. Encrypts plaintext with AES-256-GCM -> [12-byte IV][ciphertext || 16-byte tag].
 *   4. Generates a 16-byte (128-bit) random linkKey -> 22-char base64url `#<key>` fragment
 *      (never transmitted to Cartly servers per RFC 3986).
 *   5. Derives 32-byte mask = SHA-256("cartly-e2ee-v2:" || linkKey) and computes
 *      serverShare = FEK XOR mask (sent to Cartly and wrapped per-order with Fiber HTLC preimage).
 *
 * Result: Cartly NEVER sees plaintext, FEK, or linkKey. Having only serverShare or only linkKey
 * cannot decrypt a single byte of the digital product.
 */
export async function encryptFileZeroKnowledgeInBrowser(
  input: File | Uint8Array
): Promise<ZeroKnowledgeEncryptedFile> {
  const plaintext =
    input instanceof Uint8Array
      ? input
      : new Uint8Array(await input.arrayBuffer());

  if (plaintext.byteLength === 0) {
    throw new Error("Digital product file cannot be empty");
  }

  const fek = globalThis.crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const linkKey = globalThis.crypto.getRandomValues(
    new Uint8Array(SHORT_LINK_KEY_BYTES)
  );
  const linkKeyBase64Url = bytesToBase64Url(linkKey);
  const mask = await deriveLinkKeyMask(linkKeyBase64Url);
  const serverShare = xorBytes(fek, mask);

  const hashBuffer = await globalThis.crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(plaintext)
  );
  const fileSha256 = bytesToHex(new Uint8Array(hashBuffer));

  const fekKey = await globalThis.crypto.subtle.importKey(
    "raw",
    toArrayBuffer(fek),
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const ciphertextAndTagBuffer = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    fekKey,
    toArrayBuffer(plaintext)
  );

  const encryptedBlob = concatBytes(iv, new Uint8Array(ciphertextAndTagBuffer));

  return {
    encryptedBlob,
    serverShareBase64: bytesToBase64(serverShare),
    linkKeyBase64Url,
    fileSha256,
    fileSizeBytes: plaintext.byteLength,
  };
}

function hasSufficientLinkKeyEntropy(bytes: Uint8Array): boolean {
  // Real 128-bit/256-bit random keys have >= 6 distinct byte values with >99.99999999% probability;
  // this catches degenerate dummy/placeholder fragments like #AAAAAAAAAAAAAAAAAAAAAA.
  const unique = new Set<number>();
  for (let i = 0; i < bytes.length; i++) {
    unique.add(bytes[i]);
    if (unique.size >= 6) return true;
  }
  return false;
}

function validateLinkKeyCandidate(candidate: string | null): string | null {
  if (!candidate || !/^[A-Za-z0-9_-]{20,56}$/.test(candidate)) {
    return null;
  }
  try {
    const decoded = base64UrlToBytes(candidate);
    if (!isSupportedLinkKeyByteLength(decoded.byteLength)) {
      return null;
    }
    return hasSufficientLinkKeyEntropy(decoded) ? candidate : null;
  } catch {
    return null;
  }
}

export function hasNonEmptyUrlHash(hash: string | null | undefined): boolean {
  if (!hash) return false;
  return hash.replace(/^#/, "").trim().length > 0;
}

/**
 * Best-effort client helper: after a merchant unlocks or imports their E2EE key vault,
 * backfills one-way SHA-256 key commitments on any legacy E2EE products missing one.
 */
export async function backfillProductKeyCommitments(
  keys: Record<string, string>
): Promise<number> {
  if (typeof window === "undefined") return 0;
  const slugs = Object.keys(keys);
  if (slugs.length === 0) return 0;
  try {
    const res = await fetch("/api/products");
    if (!res.ok) return 0;
    const data = (await res.json()) as {
      products?: Array<{
        id: string;
        slug: string;
        e2eeClientEncrypted?: boolean;
        hasKeyCommitment?: boolean;
      }>;
    };
    const targets = (data.products ?? []).filter(
      (p) => p.e2eeClientEncrypted && !p.hasKeyCommitment && Boolean(keys[p.slug])
    );
    let updated = 0;
    await Promise.all(
      targets.map(async (prod) => {
        const commitment = await computeLinkKeyCommitment(keys[prod.slug]);
        const patchRes = await fetch(`/api/products/${prod.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ e2eeKeyCommitment: commitment }),
        });
        if (patchRes.ok) updated += 1;
      })
    );
    return updated;
  } catch {
    return 0;
  }
}

/**
 * Extracts and validates the E2EE key from a URL hash:
 * - v2 short bare format: `#<22-char base64url>` (16 bytes / 128-bit)
 * - v1 legacy format: `#k=<43-char base64url>` (32 bytes / 256-bit) or `#k=<22-char>`
 */
const E2EE_KEY_COMMIT_PREFIX = "cartly:e2ee-key-commit:v1:";
const CHECKOUT_SESSION_HASH_PREFIX = "cartly:checkout:hash:";

/**
 * Computes a one-way SHA-256 commitment for a zero-knowledge #fragment link key.
 * Stored on the Product record so hosted checkout can reject tampered or wrong
 * #fragment keys client-side before the buyer ever creates or pays a Fiber invoice.
 * Because linkKey has 128+ bits of entropy, this commitment reveals zero bits of
 * linkKey or the File Encryption Key (FEK).
 */
export async function computeLinkKeyCommitment(
  linkKeyBase64Url: string
): Promise<string> {
  const clean = linkKeyBase64Url.trim();
  const payload = new TextEncoder().encode(`${E2EE_KEY_COMMIT_PREFIX}${clean}`);
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(payload)
  );
  return bytesToHex(new Uint8Array(digest));
}

export function saveCheckoutSessionHash(slug: string, linkKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${CHECKOUT_SESSION_HASH_PREFIX}${slug}`, linkKey);
  } catch {
    // ignore sessionStorage restrictions
  }
}

export function getCheckoutSessionHash(slug: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return validateLinkKeyCandidate(
      window.sessionStorage.getItem(`${CHECKOUT_SESSION_HASH_PREFIX}${slug}`)
    );
  } catch {
    return null;
  }
}

export function parseLinkKeyFromHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  const trimmed = hash.startsWith("#") ? hash.slice(1).trim() : hash.trim();
  if (!trimmed) return null;

  // Bare `#<key>` (no '=' query separator)
  if (!trimmed.includes("=")) {
    return validateLinkKeyCandidate(trimmed);
  }

  // Legacy `#k=<key>` (or `#foo=1&k=<key>`)
  const params = new URLSearchParams(trimmed);
  return validateLinkKeyCandidate(params.get("k"));
}

export function appendLinkKeyToUrl(
  paymentLink: string,
  linkKeyBase64Url: string | null | undefined
): string {
  if (!linkKeyBase64Url) return paymentLink;
  const base = paymentLink.split("#")[0];
  try {
    const decoded = base64UrlToBytes(linkKeyBase64Url);
    if (decoded.byteLength === SHORT_LINK_KEY_BYTES) {
      return `${base}#${linkKeyBase64Url}`;
    }
    if (decoded.byteLength === KEY_BYTES) {
      return `${base}#k=${linkKeyBase64Url}`;
    }
  } catch {
    // fall through
  }
  return `${base}#${linkKeyBase64Url}`;
}

export function saveMerchantLinkKey(slug: string, linkKeyBase64Url: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(MERCHANT_E2EE_KEYS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[slug] = linkKeyBase64Url;
    window.localStorage.setItem(
      MERCHANT_E2EE_KEYS_STORAGE_KEY,
      JSON.stringify(map)
    );
  } catch {
    // ignore storage quota restrictions
  }
}

export function getMerchantLinkKey(slug: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MERCHANT_E2EE_KEYS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return validateLinkKeyCandidate(map?.[slug] ?? null);
  } catch {
    return null;
  }
}

export function getAllMerchantLinkKeys(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(MERCHANT_E2EE_KEYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [slug, value] of Object.entries(parsed ?? {})) {
      if (typeof value === "string") {
        const valid = validateLinkKeyCandidate(value);
        if (valid) clean[slug] = valid;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export interface MerchantKeyBackupPayload {
  version: 1;
  exportedAt: string;
  warning: string;
  keys: Record<string, string>;
}

export function exportMerchantKeyBackupJson(
  keysOverride?: Record<string, string>
): string {
  const keys = keysOverride ?? getAllMerchantLinkKeys();
  const payload: MerchantKeyBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    warning:
      "Keep this file safe in your password manager. Cartly never stores these zero-knowledge #fragment keys and cannot recover them if browser storage is cleared.",
    keys,
  };
  return JSON.stringify(payload, null, 2);
}

export function importMerchantKeyBackupJson(rawJson: string): {
  imported: number;
  keys: Record<string, string>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid backup file: expected valid JSON.");
  }

  const candidateMap =
    parsed &&
    typeof parsed === "object" &&
    "keys" in parsed &&
    parsed.keys &&
    typeof parsed.keys === "object"
      ? (parsed.keys as Record<string, unknown>)
      : parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : null;

  if (!candidateMap) {
    throw new Error("Backup file does not contain any E2EE product keys.");
  }

  const validIncoming: Record<string, string> = {};
  for (const [slug, value] of Object.entries(candidateMap)) {
    if (typeof value !== "string" || !slug.trim()) continue;
    const valid = validateLinkKeyCandidate(value) ?? parseLinkKeyFromHash(value);
    if (valid) {
      validIncoming[slug.trim()] = valid;
    }
  }

  const importedCount = Object.keys(validIncoming).length;
  if (importedCount === 0) {
    throw new Error("No valid Cartly E2EE keys were found in this backup file.");
  }

  const merged = { ...getAllMerchantLinkKeys(), ...validIncoming };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        MERCHANT_E2EE_KEYS_STORAGE_KEY,
        JSON.stringify(merged)
      );
    } catch {
      // ignore storage quota errors
    }
  }

  return { imported: importedCount, keys: merged };
}

export function buildSingleProductKeyBackupText(info: {
  title: string;
  slug: string;
  paymentLink: string;
  fileName?: string | null;
  fileSha256?: string | null;
}): string {
  const lines = [
    "CARTLY ZERO-KNOWLEDGE E2EE PRODUCT KEY BACKUP",
    "=============================================",
    `Product:       ${info.title}`,
    `Slug:          ${info.slug}`,
    `Full Link:     ${info.paymentLink}`,
    info.fileName ? `File:          ${info.fileName}` : null,
    info.fileSha256 ? `SHA-256:       ${info.fileSha256}` : null,
    `Exported At:   ${new Date().toISOString()}`,
    "",
    "IMPORTANT:",
    "- The #fragment at the end of Full Link never leaves your browser.",
    "- Cartly servers do not store this key and cannot recover it if you",
    "  clear browser storage or switch devices.",
    "- Save this file in a password manager or secure backup.",
  ].filter((line): line is string => line !== null);

  return `${lines.join("\n")}\n`;
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = "text/plain;charset=utf-8"
): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Unwraps the order's wrappedFek (or wrapped serverShare for E2EE products)
 * using the Fiber payment_preimage revealed on settlement.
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
 * When `linkKeyBase64Url` is provided (Zero-Knowledge E2EE product), the unwrapped
 * serverShare is XOR-combined with the derived link-key mask in browser memory to reconstruct FEK.
 */
export async function unlockDigitalDelivery(params: {
  encryptedBlob: Uint8Array;
  wrappedFek: string;
  preimageHex: string;
  expectedSha256: string;
  linkKeyBase64Url?: string | null;
}): Promise<{ plaintext: Uint8Array; sha256: string }> {
  const unwrapped = await unwrapFekInBrowser(params.wrappedFek, params.preimageHex);
  let fek = unwrapped;

  if (params.linkKeyBase64Url) {
    const mask = await deriveLinkKeyMask(params.linkKeyBase64Url);
    fek = xorBytes(unwrapped, mask);
  }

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

export type VaultKeyMode = "wallet" | "passphrase";

export interface EncryptedKeyVaultEnvelope {
  version: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string; // base64 (16 bytes)
  iv: string; // base64 (12 bytes)
  ciphertext: string; // base64 (AES-256-GCM ciphertext + auth tag)
  keyCount: number;
  updatedAt: string;
  keyMode?: VaultKeyMode;
  walletHint?: string;
}

/**
 * Deterministic domain-separated message signed by a merchant's wallet
 * (RFC 6979 secp256k1 / EVM personal_sign) to derive a repeatable local
 * AES-256-GCM vault key on any browser where the wallet is available.
 */
export function buildWalletVaultDerivationMessage(walletAddress: string): string {
  return [
    "Cartly Zero-Knowledge E2EE Key Vault v1",
    `Wallet: ${walletAddress.trim().toLowerCase()}`,
    "Purpose: Derive a local AES-256-GCM key to encrypt and sync your digital product #fragment keys across browsers.",
    "Signing this message is free and does not trigger any blockchain transaction.",
  ].join("\n");
}

/**
 * Hashes a deterministic wallet signature into a high-entropy 64-char hex
 * vault secret inside the browser. The signature never leaves the client.
 */
export async function deriveWalletVaultSecret(
  signature: string
): Promise<string> {
  const normalized = signature.trim().toLowerCase();
  if (normalized.length < 64) {
    throw new Error("Wallet signature was too short to derive a vault key.");
  }
  const input = new TextEncoder().encode(
    `cartly-e2ee-wallet-vault-v1:${normalized}`
  );
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(input)
  );
  return bytesToHex(new Uint8Array(digest));
}

export function formatWalletHint(address: string): string {
  const trimmed = address.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-6)}`;
}

const VAULT_PBKDF2_ITERATIONS = 210_000;

async function deriveVaultAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Encrypts all merchant zero-knowledge `#linkKey` entries client-side using
 * PBKDF2-SHA256 (210,000 iterations) + AES-256-GCM.
 * Only the opaque ciphertext envelope ever leaves the browser.
 */
export async function encryptMerchantKeyVault(
  passphrase: string,
  keysOverride?: Record<string, string>,
  meta?: { keyMode?: VaultKeyMode; walletHint?: string }
): Promise<EncryptedKeyVaultEnvelope> {
  if (passphrase.trim().length < 8) {
    throw new Error("Vault passphrase must be at least 8 characters.");
  }
  const keys = keysOverride ?? getAllMerchantLinkKeys();
  const cleanKeys: Record<string, string> = {};
  for (const [slug, val] of Object.entries(keys)) {
    const valid = validateLinkKeyCandidate(val);
    if (valid) cleanKeys[slug] = valid;
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveVaultAesKey(passphrase, salt, VAULT_PBKDF2_ITERATIONS);

  const plaintext = new TextEncoder().encode(
    JSON.stringify({ version: 1, keys: cleanKeys })
  );
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(plaintext)
  );

  return {
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: VAULT_PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    keyCount: Object.keys(cleanKeys).length,
    updatedAt: new Date().toISOString(),
    ...(meta?.keyMode ? { keyMode: meta.keyMode } : {}),
    ...(meta?.walletHint ? { walletHint: meta.walletHint } : {}),
  };
}

/**
 * Decrypts a zero-knowledge encrypted key vault envelope client-side with the
 * merchant's passphrase and merges valid `#linkKey`s into local browser storage.
 */
export async function decryptMerchantKeyVault(
  envelope: EncryptedKeyVaultEnvelope,
  passphrase: string,
  persistToStorage = true
): Promise<{ restored: number; keys: Record<string, string> }> {
  if (!passphrase || passphrase.trim().length < 8) {
    throw new Error("Enter your vault passphrase (at least 8 characters).");
  }
  if (
    !envelope ||
    envelope.version !== 1 ||
    envelope.kdf !== "PBKDF2-SHA256" ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.ciphertext
  ) {
    throw new Error("Invalid encrypted vault format.");
  }

  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const iterations =
    typeof envelope.iterations === "number" && envelope.iterations >= 100_000
      ? envelope.iterations
      : VAULT_PBKDF2_ITERATIONS;

  const aesKey = await deriveVaultAesKey(passphrase, salt, iterations);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(ciphertext)
    );
  } catch {
    throw new Error(
      envelope.keyMode === "wallet"
        ? "Could not decrypt vault. Make sure you signed with the same wallet that created this backup."
        : "Incorrect vault passphrase or corrupted vault backup."
    );
  }

  const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as {
    keys?: Record<string, unknown>;
  };
  const restoredKeys: Record<string, string> = {};
  for (const [slug, val] of Object.entries(parsed?.keys ?? {})) {
    if (typeof val === "string") {
      const valid = validateLinkKeyCandidate(val);
      if (valid) {
        restoredKeys[slug] = valid;
        if (persistToStorage) {
          saveMerchantLinkKey(slug, valid);
        }
      }
    }
  }

  return {
    restored: Object.keys(restoredKeys).length,
    keys: restoredKeys,
  };
}
