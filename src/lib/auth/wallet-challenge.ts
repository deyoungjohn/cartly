import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ccc } from "@ckb-ccc/core";
import { verifyMessage } from "viem";
import { z } from "zod";
import { getMasterKeyBuffer } from "@/lib/crypto/master-key";
import { db } from "@/lib/db";

export const WALLET_NONCE_COOKIE_NAME = "cartly_wallet_nonce";
const NONCE_TTL_SECONDS = 300; // 5 minutes

export const CccSignatureSchema = z.object({
  signature: z.string().trim().min(10).max(4000),
  identity: z.string().trim().min(10).max(4000),
  signType: z.enum([
    "JoyId",
    "CkbSecp256k1",
    "EvmPersonal",
    "BtcEcdsa",
    "DogeEcdsa",
    "NostrEvent",
  ]),
});

export type CccSignaturePayload = z.infer<typeof CccSignatureSchema>;

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function bech32Polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >> i) & 1) chk ^= gen[i];
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}

/**
 * Decodes a NIP-19 `npub1...` Bech32 public key into a 64-char lowercase hex string.
 * Returns null if the HRP, checksum, or decoded byte length is invalid.
 */
export function decodeNpubToHex(npub: string): string | null {
  const lower = npub.trim().toLowerCase();
  if (!lower.startsWith("npub1")) return null;
  const dataPart = lower.slice(5);
  if (dataPart.length < 7) return null;

  const data5: number[] = [];
  for (const ch of dataPart) {
    const idx = BECH32_CHARSET.indexOf(ch);
    if (idx === -1) return null;
    data5.push(idx);
  }

  // Verify Bech32 checksum (constant = 1)
  if (bech32Polymod([...bech32HrpExpand("npub"), ...data5]) !== 1) {
    return null;
  }

  // Convert 5-bit payload (excluding 6-char checksum) to 8-bit bytes
  const payload5 = data5.slice(0, -6);
  let acc = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const v of payload5) {
    acc = (acc << 5) | v;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff) !== 0) return null;
  if (bytes.length !== 32) return null;

  return Buffer.from(bytes).toString("hex");
}

function getNonceSigningSecret(): Buffer {
  return createHmac("sha256", getMasterKeyBuffer())
    .update("cartly-wallet-nonce-v1")
    .digest();
}

export interface SignedWalletNonce {
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  cookieToken: string;
}

export function createSignedWalletNonce(
  nowMs = Date.now()
): SignedWalletNonce {
  const nonce = randomBytes(16).toString("hex");
  const expSec = Math.floor(nowMs / 1000) + NONCE_TTL_SECONDS;
  const payload = `${nonce}.${expSec}`;
  const sig = createHmac("sha256", getNonceSigningSecret())
    .update(payload)
    .digest("hex");

  return {
    nonce,
    issuedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expSec * 1000).toISOString(),
    cookieToken: `${payload}.${sig}`,
  };
}

export function verifySignedWalletNonce(
  cookieToken: string | undefined,
  nowMs = Date.now()
): string | null {
  if (!cookieToken) return null;
  const parts = cookieToken.split(".");
  if (parts.length !== 3) return null;

  const [nonce, expRaw, sig] = parts;
  if (
    !/^[0-9a-f]{32}$/.test(nonce) ||
    !/^[0-9]+$/.test(expRaw) ||
    !/^[0-9a-f]{64}$/.test(sig)
  ) {
    return null;
  }

  const expSec = Number(expRaw);
  if (!Number.isFinite(expSec) || expSec <= Math.floor(nowMs / 1000)) {
    return null;
  }

  const expectedSig = createHmac("sha256", getNonceSigningSecret())
    .update(`${nonce}.${expRaw}`)
    .digest("hex");

  const actualBuf = Buffer.from(sig, "hex");
  const expectedBuf = Buffer.from(expectedSig, "hex");
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(actualBuf, expectedBuf)) return null;

  return nonce;
}

/**
 * Verifies AND atomically records a signed wallet nonce in PostgreSQL so
 * captured challenge cookies + signatures cannot be replayed within the 5m TTL.
 */
export async function consumeSignedWalletNonce(
  cookieToken: string | undefined,
  nowMs = Date.now()
): Promise<string | null> {
  const nonce = verifySignedWalletNonce(cookieToken, nowMs);
  if (!nonce) return null;

  const expSec = Number(cookieToken!.split(".")[1]);
  const expiresAt = new Date(expSec * 1000);

  try {
    await db.walletNonce.create({
      data: { nonce, expiresAt },
    });
  } catch {
    // Unique constraint violation -> nonce was already consumed (replay attempt)
    return null;
  }

  // Opportunistically clean up expired nonce rows (non-blocking)
  void db.walletNonce
    .deleteMany({ where: { expiresAt: { lt: new Date(nowMs) } } })
    .catch(() => {});

  return nonce;
}

export function buildWalletAuthMessage(params: {
  address: string;
  nonce: string;
  issuedAt: string;
  origin?: string;
}): string {
  const lines = [
    "Sign in to Cartly Merchant Workspace",
    ...(params.origin ? [`Origin: ${params.origin}`] : []),
    `Address: ${params.address}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
  ];
  return lines.join("\n");
}

function hasExactLine(message: string, expectedLine: string): boolean {
  const lines = message.split(/\r?\n/);
  return lines.some((line) => line.trim() === expectedLine);
}

function hasExactLineCaseInsensitive(
  message: string,
  expectedLine: string
): boolean {
  const target = expectedLine.toLowerCase();
  const lines = message.split(/\r?\n/);
  return lines.some((line) => line.trim().toLowerCase() === target);
}

function getCkbClientForAddress(address: string): ccc.Client {
  return address.toLowerCase().startsWith("ckb1")
    ? new ccc.ClientPublicMainnet()
    : new ccc.ClientPublicTestnet();
}

function blake160Hex(hexBytes: string): string {
  const prefixed = hexBytes.startsWith("0x") ? hexBytes : `0x${hexBytes}`;
  return ccc.hashCkb(prefixed).slice(0, 42).toLowerCase();
}

/**
 * Cryptographically verifies that `cccSignature.identity` derives the exact
 * claimed `address` (or CKB lock script). Fails closed for any signType or
 * address format whose binding cannot be deterministically proven.
 */
export async function verifyIdentityMatchesAddress(
  address: string,
  cccSignature: CccSignaturePayload
): Promise<boolean> {
  const trimmedAddr = address.trim();
  const identity = cccSignature.identity.trim();

  if (cccSignature.signType === "EvmPersonal") {
    if (!/^0x[0-9a-fA-F]{40}$/.test(identity)) return false;
    const identityLower = identity.toLowerCase();
    const identityNoPrefix = identityLower.slice(2);

    if (/^0x[0-9a-fA-F]{40}$/.test(trimmedAddr)) {
      return trimmedAddr.toLowerCase() === identityLower;
    }

    if (/^ck[bt]1/i.test(trimmedAddr)) {
      try {
        const client = getCkbClientForAddress(trimmedAddr);
        const parsed = await ccc.Address.fromString(trimmedAddr, client);
        const [omniStd, omniDisplay, pwLock] = await Promise.all([
          ccc.Script.fromKnownScript(
            client,
            ccc.KnownScript.OmniLock,
            `0x01${identityNoPrefix}00`
          ),
          ccc.Script.fromKnownScript(
            client,
            ccc.KnownScript.OmniLock,
            `0x12${identityNoPrefix}00`
          ),
          ccc.Script.fromKnownScript(
            client,
            ccc.KnownScript.PWLock,
            identityLower
          ),
        ]);
        const targetHash = parsed.script.hash();
        return (
          targetHash === omniStd.hash() ||
          targetHash === omniDisplay.hash() ||
          targetHash === pwLock.hash()
        );
      } catch {
        return false;
      }
    }

    return false;
  }

  if (cccSignature.signType === "CkbSecp256k1") {
    const normalizedId = identity.startsWith("0x") ? identity : `0x${identity}`;
    if (!/^0x0[23][0-9a-fA-F]{64}$/.test(normalizedId)) return false;

    // Direct Fiber compressed pubkey match
    if (/^(0x)?0[23][0-9a-fA-F]{64}$/.test(trimmedAddr)) {
      const normalizedAddr = trimmedAddr.startsWith("0x")
        ? trimmedAddr.toLowerCase()
        : `0x${trimmedAddr.toLowerCase()}`;
      return normalizedId.toLowerCase() === normalizedAddr;
    }

    if (/^ck[bt]1/i.test(trimmedAddr)) {
      try {
        const client = getCkbClientForAddress(trimmedAddr);
        const parsed = await ccc.Address.fromString(trimmedAddr, client);
        const expectedArgs = blake160Hex(normalizedId);
        const expectedLock = await ccc.Script.fromKnownScript(
          client,
          ccc.KnownScript.Secp256k1Blake160,
          expectedArgs
        );
        return parsed.script.hash() === expectedLock.hash();
      } catch {
        return false;
      }
    }

    return false;
  }

  if (cccSignature.signType === "JoyId") {
    if (!/^ck[bt]1/i.test(trimmedAddr)) return false;
    try {
      const client = getCkbClientForAddress(trimmedAddr);
      const parsed = await ccc.Address.fromString(trimmedAddr, client);
      const joyIdKnown = await ccc.Script.fromKnownScript(
        client,
        ccc.KnownScript.JoyId,
        "0x"
      );
      if (
        parsed.script.codeHash !== joyIdKnown.codeHash ||
        parsed.script.hashType !== joyIdKnown.hashType
      ) {
        return false;
      }

      let pubKeyHex: string | null = null;
      if (identity.startsWith("{")) {
        const meta = JSON.parse(identity) as Record<string, unknown>;
        const rawKey =
          typeof meta.publicKey === "string"
            ? meta.publicKey
            : typeof meta.pubkey === "string"
              ? meta.pubkey
              : null;
        if (rawKey) pubKeyHex = rawKey.replace(/^0x/i, "");
      } else if (/^(0x)?[0-9a-fA-F]{64,132}$/.test(identity)) {
        pubKeyHex = identity.replace(/^0x/i, "");
      }
      if (!pubKeyHex || !/^[0-9a-fA-F]+$/.test(pubKeyHex)) return false;

      const pubKeyHash20 = blake160Hex(`0x${pubKeyHex}`).slice(2);
      const lockArgsHex = parsed.script.args.toLowerCase().replace(/^0x/, "");
      // JoyID lock args format: [2-byte credential/alg prefix][20-byte blake160(pubKey)]
      return lockArgsHex.length >= 44 && lockArgsHex.slice(4, 44) === pubKeyHash20;
    } catch {
      return false;
    }
  }

  if (cccSignature.signType === "NostrEvent") {
    if (!/^ck[bt]1/i.test(trimmedAddr)) return false;
    try {
      const cleanId = identity.toLowerCase().startsWith("npub1")
        ? decodeNpubToHex(identity)
        : identity.replace(/^0x/i, "").toLowerCase();
      if (!cleanId || !/^[0-9a-f]{64}$/.test(cleanId)) return false;
      const client = getCkbClientForAddress(trimmedAddr);
      const parsed = await ccc.Address.fromString(trimmedAddr, client);
      const nostrLock = await ccc.Script.fromKnownScript(
        client,
        ccc.KnownScript.NostrLock,
        `0x00${blake160Hex(`0x${cleanId}`).slice(2)}`
      );
      return parsed.script.hash() === nostrLock.hash();
    } catch {
      return false;
    }
  }

  // Fail closed for any signType without deterministic identity-to-address derivation
  return false;
}

export async function verifyEvmWalletSignature(params: {
  address: string;
  message: string;
  signature: string;
  expectedNonce: string;
  expectedOrigin?: string;
}): Promise<boolean> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(params.address)) return false;
  if (!/^0x[0-9a-fA-F]{128,132}$/.test(params.signature)) return false;

  // Bind the signed message to the single-use server nonce, address, and origin
  if (!hasExactLine(params.message, `Nonce: ${params.expectedNonce}`)) {
    return false;
  }
  if (
    params.expectedOrigin &&
    !hasExactLine(params.message, `Origin: ${params.expectedOrigin}`)
  ) {
    return false;
  }
  if (
    !hasExactLineCaseInsensitive(params.message, `Address: ${params.address}`)
  ) {
    return false;
  }

  try {
    return await verifyMessage({
      address: params.address as `0x${string}`,
      message: params.message,
      signature: params.signature as `0x${string}`,
    });
  } catch {
    return false;
  }
}

/**
 * Verifies a CCC multi-wallet signature (JoyID Passkey, CKB Secp256k1,
 * EVM Personal via CCC, or Nostr) against the signed message,
 * optional single-use nonce, optional domain Origin, AND strict cryptographic
 * identity-to-address binding.
 */
export async function verifyCccWalletSignature(params: {
  address: string;
  message: string;
  cccSignature: CccSignaturePayload;
  expectedNonce?: string;
  expectedOrigin?: string;
}): Promise<boolean> {
  if (
    params.expectedNonce &&
    !hasExactLine(params.message, `Nonce: ${params.expectedNonce}`)
  ) {
    return false;
  }

  if (
    params.expectedOrigin &&
    !hasExactLine(params.message, `Origin: ${params.expectedOrigin}`)
  ) {
    return false;
  }

  const addressMatched = params.expectedNonce
    ? hasExactLineCaseInsensitive(params.message, `Address: ${params.address}`)
    : hasExactLineCaseInsensitive(params.message, `Address: ${params.address}`) ||
      hasExactLineCaseInsensitive(params.message, `Payer: ${params.address}`) ||
      params.message.toLowerCase().includes(params.address.toLowerCase());
  if (!addressMatched) {
    return false;
  }

  // C-1: Enforce cryptographic identity-to-address binding for EVERY signType
  const identityBound = await verifyIdentityMatchesAddress(
    params.address,
    params.cccSignature
  );
  if (!identityBound) {
    return false;
  }

  try {
    return await ccc.Signer.verifyMessage(
      params.message,
      params.cccSignature as unknown as ccc.Signature
    );
  } catch {
    return false;
  }
}
