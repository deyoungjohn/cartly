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
  resolveCusdFaucetPrivKey,
  resolveMerchantL1PrivKey,
} from "@/lib/faucet/cusd";

const MIN_CKB_CELL_SHANNONS = BigInt(61) * BigInt(100_000_000);

export interface L1PayoutResult {
  txHash: string;
  explorerUrl: string;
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
 * - CKB & SUSD use the merchant L1 treasury key (`MERCHANT_L1_PRIVKEY` / `MERCHANT_L1_KEY_B64`),
 *   falling back to `CUSD_FAUCET_PRIVKEY` / `CUSD_FAUCET_KEY_B64` if unset.
 * - CUSD prefers the CUSD issuer key (`CUSD_FAUCET_PRIVKEY` / `CUSD_FAUCET_KEY_B64`) so
 *   owner-mode transfers work without requiring pre-split CUSD cells, falling back to the
 *   merchant L1 key if unset.
 */
export async function executeL1PayoutTransfer(params: {
  recipientAddress: string;
  asset: SupportedAsset;
  amountMinorUnits: string;
}): Promise<L1PayoutResult> {
  const recipient = params.recipientAddress.trim();
  if (!isValidPudgeTestnetAddress(recipient)) {
    throw new Error(
      "Direct L1 payouts require a valid Nervos Pudge testnet address starting with ckt1…."
    );
  }

  const privKey =
    params.asset === "CUSD"
      ? resolveCusdFaucetPrivKey() ?? resolveMerchantL1PrivKey()
      : resolveMerchantL1PrivKey() ?? resolveCusdFaucetPrivKey();

  if (!privKey) {
    throw new Error(
      "L1 payout treasury signer is not configured on this server yet."
    );
  }

  const amountBigInt = BigInt(params.amountMinorUnits);
  if (amountBigInt <= BigInt(0)) {
    throw new Error("Withdrawal amount must be greater than zero.");
  }

  const client = new ccc.ClientPublicTestnet({ url: getCkbTestnetRpcUrl() });
  const signer = new ccc.SignerCkbPrivateKey(client, privKey);
  const recipientAddrObj = await ccc.Address.fromString(recipient, client);

  if (params.asset === "CKB") {
    if (amountBigInt < MIN_CKB_CELL_SHANNONS) {
      throw new Error(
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

    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer, 1500);

    const txHash = await signer.sendTransaction(tx);
    return {
      txHash,
      explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${txHash}`,
    };
  }

  if (params.asset === "CUSD") {
    const issuerAddr = await signer.getAddressObjSecp256k1();
    const expectedArgs = `${issuerAddr.script.hash()}00000000`.toLowerCase();
    const configuredArgs = PUDGE_CUSD_UDT_SCRIPT.args.toLowerCase();

    const typeScript = await ccc.Script.fromKnownScript(
      client,
      ccc.KnownScript.XUdt,
      (expectedArgs === configuredArgs
        ? expectedArgs
        : configuredArgs) as ccc.Hex
    );

    const tx = ccc.Transaction.from({
      outputs: [
        {
          lock: recipientAddrObj.script,
          type: typeScript,
        },
      ],
      outputsData: [ccc.numLeToBytes(amountBigInt, 16)],
    });

    await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
    // If signer is not the CUSD issuer, collect existing CUSD UDT cells as inputs.
    if (expectedArgs !== configuredArgs) {
      await tx.completeInputsByUdt(signer, typeScript);
      await addUdtChangeOutputIfNeeded(tx, client, signer, typeScript);
    }
    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer, 1500);

    const txHash = await signer.sendTransaction(tx);
    return {
      txHash,
      explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${txHash}`,
    };
  }

  if (params.asset === "SUSD") {
    const typeScript = await ccc.Script.fromKnownScript(
      client,
      ccc.KnownScript.XUdt,
      PUDGE_SUSD_UDT_SCRIPT.args as ccc.Hex
    );

    const tx = ccc.Transaction.from({
      outputs: [
        {
          lock: recipientAddrObj.script,
          type: typeScript,
        },
      ],
      outputsData: [ccc.numLeToBytes(amountBigInt, 16)],
    });

    await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
    try {
      await tx.completeInputsByUdt(signer, typeScript);
      await addUdtChangeOutputIfNeeded(tx, client, signer, typeScript);
    } catch (err) {
      const signerAddr = await signer.getRecommendedAddress().catch(() => "unknown");
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `L1 treasury (${signerAddr.slice(0, 14)}…${signerAddr.slice(-6)}) could not assemble SUSD cells (${detail}). Ensure MERCHANT_L1_KEY_B64 is set and holds enough SUSD, or withdraw via Fiber (fibt1…).`
      );
    }
    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer, 1500);

    const txHash = await signer.sendTransaction(tx);
    return {
      txHash,
      explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${txHash}`,
    };
  }

  throw new Error(
    `Direct L1 wallet withdrawals are supported for CKB, CUSD, and SUSD (not ${params.asset}).`
  );
}
