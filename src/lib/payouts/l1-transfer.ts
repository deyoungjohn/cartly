import { ccc } from "@ckb-ccc/core";
import {
  PUDGE_CUSD_UDT_SCRIPT,
  PUDGE_SUSD_UDT_SCRIPT,
  type SupportedAsset,
} from "@/lib/assets";
import {
  getCkbTestnetRpcUrl,
  isValidPudgeTestnetAddress,
  PUDGE_EXPLORER_BASE,
  resolveMerchantL1PrivKey,
} from "@/lib/faucet/cusd";

const MIN_CKB_CELL_SHANNONS = BigInt(61) * BigInt(100_000_000);

export interface L1PayoutResult {
  txHash: string;
  explorerUrl: string;
}

/**
 * Thrown when an L1 payout fails deterministically BEFORE transaction
 * broadcast (e.g. invalid address, missing treasury signer, insufficient cells),
 * meaning no funds left the treasury and the payout may safely be marked FAILED.
 */
export class L1PreBroadcastError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "L1PreBroadcastError";
  }
}

async function addUdtChangeOutputIfNeeded(
  tx: ccc.Transaction,
  client: ccc.Client,
  signer: ccc.Signer,
  typeScript: ccc.Script
): Promise<void> {
  const inputUdt = await tx.getInputsUdtBalance(client, typeScript);
  const outputUdt = tx.getOutputsUdtBalance(typeScript);
  if (inputUdt > outputUdt) {
    const changeAddr = await signer.getRecommendedAddressObj();
    tx.addOutput(
      {
        lock: changeAddr.script,
        type: typeScript,
      },
      ccc.numLeToBytes(inputUdt - outputUdt, 16)
    );
  }
}

/**
 * Executes a direct Nervos Pudge Testnet L1 payout to a merchant's `ckt1...` wallet
 * for CKB, CUSD, or SUSD.
 *
 * Strictly uses the dedicated merchant L1 treasury key (`MERCHANT_L1_PRIVKEY` /
 * `MERCHANT_L1_KEY_B64`) and never falls back to the CUSD faucet/issuer key so
 * payout execution cannot trigger arbitrary owner-mode minting.
 */
export async function executeL1PayoutTransfer(params: {
  recipientAddress: string;
  asset: SupportedAsset;
  amountMinorUnits: string;
}): Promise<L1PayoutResult> {
  const recipient = params.recipientAddress.trim();
  if (!isValidPudgeTestnetAddress(recipient)) {
    throw new L1PreBroadcastError(
      "Direct L1 payouts require a valid Nervos Pudge testnet address starting with ckt1…."
    );
  }

  const privKey = resolveMerchantL1PrivKey();
  if (!privKey) {
    throw new L1PreBroadcastError(
      "L1 payout treasury signer is not configured on this server yet."
    );
  }

  const amountBigInt = BigInt(params.amountMinorUnits);
  if (amountBigInt <= BigInt(0)) {
    throw new L1PreBroadcastError("Withdrawal amount must be greater than zero.");
  }

  const client = new ccc.ClientPublicTestnet({ url: getCkbTestnetRpcUrl() });
  const signer = new ccc.SignerCkbPrivateKey(client, privKey);
  let recipientAddrObj: ccc.Address;
  try {
    recipientAddrObj = await ccc.Address.fromString(recipient, client);
  } catch (err) {
    throw new L1PreBroadcastError(
      err instanceof Error ? err.message : "Could not parse recipient CKB address."
    );
  }

  if (params.asset === "CKB") {
    if (amountBigInt < MIN_CKB_CELL_SHANNONS) {
      throw new L1PreBroadcastError(
        "Direct L1 CKB payouts require at least 61 CKB (Nervos CKB minimum cell capacity). Use a Fiber invoice (fibt1…) for smaller amounts."
      );
    }

    const tx = ccc.Transaction.from({
      outputs: [
        {
          lock: recipientAddrObj.script,
          capacity: amountBigInt,
        },
      ],
      outputsData: ["0x"],
    });

    try {
      await tx.completeInputsByCapacity(signer);
      await tx.completeFeeBy(signer, 1500);
    } catch (err) {
      throw new L1PreBroadcastError(
        err instanceof Error ? err.message : "Could not assemble CKB L1 inputs."
      );
    }

    const txHash = await signer.sendTransaction(tx);
    return {
      txHash,
      explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${txHash}`,
    };
  }

  if (params.asset === "CUSD") {
    let typeScript: ccc.Script;
    try {
      typeScript = await ccc.Script.fromKnownScript(
        client,
        ccc.KnownScript.XUdt,
        PUDGE_CUSD_UDT_SCRIPT.args as ccc.Hex
      );
    } catch (err) {
      throw new L1PreBroadcastError(
        err instanceof Error ? err.message : "Could not resolve CUSD xUDT script."
      );
    }

    const tx = ccc.Transaction.from({
      outputs: [
        {
          lock: recipientAddrObj.script,
          type: typeScript,
        },
      ],
      outputsData: [ccc.numLeToBytes(amountBigInt, 16)],
    });

    try {
      await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
      await tx.completeInputsByUdt(signer, typeScript);
      await addUdtChangeOutputIfNeeded(tx, client, signer, typeScript);
      await tx.completeInputsByCapacity(signer);
      await tx.completeFeeBy(signer, 1500);
    } catch (err) {
      throw new L1PreBroadcastError(
        err instanceof Error ? err.message : "Could not assemble CUSD L1 cells."
      );
    }

    const txHash = await signer.sendTransaction(tx);
    return {
      txHash,
      explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${txHash}`,
    };
  }

  if (params.asset === "SUSD") {
    let typeScript: ccc.Script;
    try {
      typeScript = await ccc.Script.fromKnownScript(
        client,
        ccc.KnownScript.XUdt,
        PUDGE_SUSD_UDT_SCRIPT.args as ccc.Hex
      );
    } catch (err) {
      throw new L1PreBroadcastError(
        err instanceof Error ? err.message : "Could not resolve SUSD xUDT script."
      );
    }

    const tx = ccc.Transaction.from({
      outputs: [
        {
          lock: recipientAddrObj.script,
          type: typeScript,
        },
      ],
      outputsData: [ccc.numLeToBytes(amountBigInt, 16)],
    });

    try {
      await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
      await tx.completeInputsByUdt(signer, typeScript);
      await addUdtChangeOutputIfNeeded(tx, client, signer, typeScript);
      await tx.completeInputsByCapacity(signer);
      await tx.completeFeeBy(signer, 1500);
    } catch (err) {
      const signerAddr = await signer.getRecommendedAddress().catch(() => "unknown");
      const detail = err instanceof Error ? err.message : String(err);
      throw new L1PreBroadcastError(
        `L1 treasury (${signerAddr.slice(0, 14)}…${signerAddr.slice(-6)}) could not assemble SUSD cells (${detail}).`
      );
    }

    const txHash = await signer.sendTransaction(tx);
    return {
      txHash,
      explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${txHash}`,
    };
  }

  throw new L1PreBroadcastError(
    `Direct L1 wallet withdrawals are supported for CKB, CUSD, and SUSD (not ${params.asset}).`
  );
}
