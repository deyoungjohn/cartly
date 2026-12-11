import { ccc } from "@ckb-ccc/core";
import { createSpore } from "@ckb-ccc/spore";
import {
  getCkbTestnetRpcUrl,
  isValidPudgeTestnetAddress,
  resolveCusdFaucetPrivKey,
} from "@/lib/faucet/cusd";
import { buildExplorerTxUrl } from "@/lib/fiber/explorer";

export interface SporeReceiptPayload {
  protocol: "cartly-receipt-v1";
  orderId: string;
  merchant: string;
  product: string;
  type: "DIGITAL" | "PHYSICAL";
  amount: string;
  asset: string;
  settledAt: string;
  commitment?: string;
}

export interface MintSporeReceiptResult {
  sporeId: string;
  txHash: string;
  ownerAddress: string;
  explorerUrl: string;
  payloadBytes: number;
}

export function buildSporeReceiptPayload(opts: {
  orderId: string;
  merchantName: string;
  productTitle: string;
  productType: "DIGITAL" | "PHYSICAL";
  amountDisplay: string;
  asset: string;
  settledAtIso: string;
  commitment?: string | null;
}): SporeReceiptPayload {
  const payload: SporeReceiptPayload = {
    protocol: "cartly-receipt-v1",
    orderId: opts.orderId,
    merchant: opts.merchantName.slice(0, 80),
    product: opts.productTitle.slice(0, 100),
    type: opts.productType,
    amount: opts.amountDisplay,
    asset: opts.asset,
    settledAt: opts.settledAtIso,
  };
  if (opts.commitment) {
    payload.commitment = opts.commitment;
  }
  return payload;
}

export function isSporeMintConfigured(): boolean {
  return Boolean(resolveCusdFaucetPrivKey());
}

/**
 * Mints a permanent Spore V2 Digital Object (DOB) on CKB Pudge Testnet
 * containing the canonical Cartly receipt payload (`application/json`).
 *
 * Uses Cartly's funded Pudge testnet treasury key to cover the Spore cell's
 * CKB capacity and L1 transaction fee, transferring ownership directly to
 * `recipientAddress` (or to the treasury archive address when omitted).
 */
export async function mintReceiptSpore(opts: {
  payload: SporeReceiptPayload;
  recipientAddress?: string | null;
}): Promise<MintSporeReceiptResult> {
  const privKey = resolveCusdFaucetPrivKey();
  if (!privKey) {
    throw new Error(
      "On-chain Spore minting treasury is not configured on this server."
    );
  }

  const client = new ccc.ClientPublicTestnet({ url: getCkbTestnetRpcUrl() });
  const signer = new ccc.SignerCkbPrivateKey(client, privKey);
  const treasuryAddress = await signer.getRecommendedAddress();

  const targetAddress =
    opts.recipientAddress && isValidPudgeTestnetAddress(opts.recipientAddress)
      ? opts.recipientAddress.trim()
      : treasuryAddress;

  const recipientAddrObj = await ccc.Address.fromString(targetAddress, client);
  const contentBytes = ccc.bytesFrom(JSON.stringify(opts.payload), "utf8");

  const { tx, id } = await createSpore({
    signer,
    data: {
      contentType: "application/json",
      content: contentBytes,
    },
    to: recipientAddrObj.script,
  });

  await tx.completeFeeBy(signer, 1000);
  const txHash = await signer.sendTransaction(tx);

  return {
    sporeId: id,
    txHash,
    ownerAddress: targetAddress,
    explorerUrl: buildExplorerTxUrl(txHash),
    payloadBytes: contentBytes.byteLength,
  };
}
