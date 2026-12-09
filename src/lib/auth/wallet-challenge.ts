import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { verifyMessage } from "viem";

export const WALLET_NONCE_COOKIE_NAME = "cartly_wallet_nonce";
const NONCE_TTL_SECONDS = 300; // 5 minutes

function getNonceSigningSecret(): Buffer {
  const base =
    process.env.CARTLY_MASTER_KEY ||
    process.env.SESSION_SECRET ||
    "0000000000000000000000000000000000000000000000000000000000000000";
  return createHmac("sha256", base)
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
  if (!/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9]+$/.test(expRaw) || !/^[0-9a-f]{64}$/.test(sig)) {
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

export function buildWalletAuthMessage(params: {
  address: string;
  nonce: string;
  issuedAt: string;
}): string {
  return [
    "Sign in to Cartly Merchant Workspace",
    `Address: ${params.address}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
  ].join("\n");
}

export async function verifyEvmWalletSignature(params: {
  address: string;
  message: string;
  signature: string;
  expectedNonce: string;
}): Promise<boolean> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(params.address)) return false;
  if (!/^0x[0-9a-fA-F]{128,132}$/.test(params.signature)) return false;

  // Bind the signed message to both the single-use server nonce and address
  if (!params.message.includes(`Nonce: ${params.expectedNonce}`)) {
    return false;
  }
  if (
    !params.message.toLowerCase().includes(params.address.toLowerCase())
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
