import { createDecipheriv, scryptSync } from "node:crypto";
import { hashTrustedIp } from "@/lib/rate-limit";
import { ccc } from "@ckb-ccc/core";
import { PUDGE_CUSD_UDT_SCRIPT } from "@/lib/assets";

export const CUSD_DECIMALS = BigInt(100_000_000); // 8 decimals
export const CUSD_DRIP_TOKENS = 250;
export const CUSD_DRIP_BASE_UNITS = BigInt(CUSD_DRIP_TOKENS) * CUSD_DECIMALS;
/** Permanent, immutable lifetime cap per wallet address (1 claim ever = 250 CUSD). */
export const CUSD_WALLET_HARD_CAP_TOKENS = 250;
/** Permanent global faucet supply cap across all claims (400 x 250 = 100,000 CUSD). */
export const CUSD_FAUCET_LIFETIME_CAP_TOKENS = 100_000;
export const CUSD_FAUCET_MAX_TOTAL_CLAIMS =
  CUSD_FAUCET_LIFETIME_CAP_TOKENS / CUSD_DRIP_TOKENS;
/** Global daily ceiling across all users (10 x 250 = 2,500 CUSD per 24 hours). */
export const FAUCET_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
export const FAUCET_DAILY_MAX_CLAIMS = 10;
export const CUSD_FAUCET_DAILY_CAP_TOKENS =
  FAUCET_DAILY_MAX_CLAIMS * CUSD_DRIP_TOKENS;
export const FAUCET_IP_WINDOW_MS = 12 * 60 * 60 * 1000; // 12 hours
export const FAUCET_IP_MAX_CLAIMS = 5;
export const PUDGE_EXPLORER_BASE = "https://pudge.explorer.nervos.org";

export const CUSD_UDT_WHITELIST_YAML = `ckb:
  udt_whitelist:
    - name: CUSD
      script:
        code_hash: "${PUDGE_CUSD_UDT_SCRIPT.code_hash}"
        hash_type: ${PUDGE_CUSD_UDT_SCRIPT.hash_type}
        args: "${PUDGE_CUSD_UDT_SCRIPT.args}"
      cell_deps:
        - type_id:
            code_hash: "0x00000000000000000000000000000000000000000000000000545950455f4944"
            hash_type: type
            args: "0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae"
      auto_accept_amount: 0`;

export function normalizePudgeAddress(address: string): string {
  return address.trim().toLowerCase();
}

export function isValidPudgeTestnetAddress(address: string): boolean {
  const trimmed = address.trim();
  return /^ckt1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38,160}$/.test(trimmed);
}

export function hashClientIp(ip: string): string {
  return hashTrustedIp(ip).slice(0, 32);
}

export async function resolvePudgeLockHash(address: string): Promise<string | null> {
  try {
    const client = new ccc.ClientPublicTestnet();
    const parsed = await ccc.Address.fromString(address.trim(), client);
    return parsed.script.hash().toLowerCase();
  } catch {
    return null;
  }
}

export function maskTestnetAddress(address: string): string {
  if (address.length <= 18) return address;
  return `${address.slice(0, 10)}…${address.slice(-6)}`;
}

function normalizePrivKey(raw: string): `0x${string}` {
  const cleaned = raw.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(cleaned)) {
    throw new Error("CUSD faucet private key must be 32 bytes (64 hex chars).");
  }
  return `0x${cleaned.toLowerCase()}`;
}

function decryptFiberKeyBytes(fileBytes: Buffer, password: string): `0x${string}` {
  const asText = fileBytes.toString("utf8").trim();
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(asText)) {
    return normalizePrivKey(asText);
  }
  if (fileBytes.length === 32) {
    return `0x${fileBytes.toString("hex")}`;
  }
  if (fileBytes.length < 1 + 16 + 12 + 16 + 32 || fileBytes[0] !== 0) {
    throw new Error("Unsupported encrypted faucet key format.");
  }

  const salt = fileBytes.subarray(1, 17);
  const nonce = fileBytes.subarray(17, 29);
  const authTag = fileBytes.subarray(fileBytes.length - 16);
  const ciphertext = fileBytes.subarray(29, fileBytes.length - 16);

  for (const N of [131072, 32768]) {
    try {
      const derivedKey = scryptSync(Buffer.from(password, "utf8"), salt, 32, {
        N,
        r: 8,
        p: 1,
        maxmem: 256 * 1024 * 1024,
      });
      const decipher = createDecipheriv("aes-256-gcm", derivedKey, nonce, { authTagLength: 16 });
      decipher.setAuthTag(authTag);
      const plain = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      if (plain.length === 32) {
        return `0x${plain.toString("hex")}`;
      }
      const plainText = plain.toString("utf8").trim();
      if (/^(0x)?[0-9a-fA-F]{64}$/.test(plainText)) {
        return normalizePrivKey(plainText);
      }
    } catch {
      // try next scrypt N parameter
    }
  }

  throw new Error("Failed to decrypt CUSD_FAUCET_KEY_B64 with FIBER_SECRET_KEY_PASSWORD.");
}

let cachedPrivKey: `0x${string}` | null = null;

export function resolveCusdFaucetPrivKey(): `0x${string}` | null {
  if (cachedPrivKey) return cachedPrivKey;

  const rawHex = process.env.CUSD_FAUCET_PRIVKEY?.trim();
  if (rawHex) {
    cachedPrivKey = normalizePrivKey(rawHex);
    return cachedPrivKey;
  }

  const b64 = process.env.CUSD_FAUCET_KEY_B64?.trim();
  if (b64) {
    const password = process.env.FIBER_SECRET_KEY_PASSWORD ?? "";
    cachedPrivKey = decryptFiberKeyBytes(Buffer.from(b64, "base64"), password);
    return cachedPrivKey;
  }

  return null;
}

let cachedMerchantL1PrivKey: `0x${string}` | null = null;

export function resolveMerchantL1PrivKey(): `0x${string}` | null {
  if (cachedMerchantL1PrivKey) return cachedMerchantL1PrivKey;

  const rawHex = process.env.MERCHANT_L1_PRIVKEY?.trim();
  if (rawHex) {
    cachedMerchantL1PrivKey = normalizePrivKey(rawHex);
    return cachedMerchantL1PrivKey;
  }

  const b64 = process.env.MERCHANT_L1_KEY_B64?.trim();
  if (b64) {
    const password = process.env.FIBER_SECRET_KEY_PASSWORD ?? "";
    cachedMerchantL1PrivKey = decryptFiberKeyBytes(Buffer.from(b64, "base64"), password);
    return cachedMerchantL1PrivKey;
  }

  return null;
}

export function getCkbTestnetRpcUrl(): string {
  return process.env.CKB_TESTNET_RPC_URL?.trim() || "https://testnet.ckbapp.dev/";
}

export async function getCusdFaucetTreasuryInfo(): Promise<{
  configured: boolean;
  issuerAddress: string | null;
  ckbBalanceDisplay: string | null;
}> {
  const privKey = resolveCusdFaucetPrivKey();
  if (!privKey) {
    return { configured: false, issuerAddress: null, ckbBalanceDisplay: null };
  }

  try {
    const client = new ccc.ClientPublicTestnet({ url: getCkbTestnetRpcUrl() });
    const signer = new ccc.SignerCkbPrivateKey(client, privKey);
    const addrObj = await signer.getAddressObjSecp256k1();
    const balanceShannons = await signer.getBalance();
    const wholeCkb = balanceShannons / CUSD_DECIMALS;
    return {
      configured: true,
      issuerAddress: addrObj.toString(),
      ckbBalanceDisplay: `${wholeCkb.toLocaleString("en-US")} CKB`,
    };
  } catch {
    return { configured: true, issuerAddress: null, ckbBalanceDisplay: null };
  }
}

/**
 * Mints and transfers 250 CUSD directly to `recipientAddress` on Nervos Pudge Testnet
 * using the CUSD issuer lock script (xUDT owner mode). Automatically covers the
 * CKB capacity required for the recipient's xUDT cell (~142 CKB) and tx fee.
 */
export async function dripCusdToAddress(recipientAddress: string): Promise<{
  txHash: string;
  explorerUrl: string;
  amountDisplay: string;
  issuerAddress: string;
}> {
  const privKey = resolveCusdFaucetPrivKey();
  if (!privKey) {
    throw new Error(
      "CUSD faucet signer is not configured on this server yet."
    );
  }

  const client = new ccc.ClientPublicTestnet({ url: getCkbTestnetRpcUrl() });
  const signer = new ccc.SignerCkbPrivateKey(client, privKey);
  const issuerAddr = await signer.getAddressObjSecp256k1();
  const recipientAddrObj = await ccc.Address.fromString(
    recipientAddress.trim(),
    client
  );

  // Official Nervos xUDT type script for the issuer's CUSD token
  const xudtArgs = `${issuerAddr.script.hash()}00000000` as ccc.Hex;
  const typeScript = await ccc.Script.fromKnownScript(
    client,
    ccc.KnownScript.XUdt,
    xudtArgs
  );

  const tx = ccc.Transaction.from({
    outputs: [
      {
        lock: recipientAddrObj.script,
        type: typeScript,
      },
    ],
    outputsData: [ccc.numLeToBytes(CUSD_DRIP_BASE_UNITS, 16)],
  });

  await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1500);

  const txHash = await signer.sendTransaction(tx);

  return {
    txHash,
    explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${txHash}`,
    amountDisplay: `${CUSD_DRIP_TOKENS} CUSD`,
    issuerAddress: issuerAddr.toString(),
  };
}
