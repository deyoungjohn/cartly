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
 * for CKB, CUSD, or SUSD using the server's configured Pudge treasury signer.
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

  const privKey = resolveCusdFaucetPrivKey();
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
    // If treasury is not the CUSD issuer, collect existing CUSD UDT cells as inputs.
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
    } catch {
      throw new Error(
        "The testnet L1 treasury wallet does not currently hold enough on-chain SUSD cells for a direct L1 withdrawal. Fund the treasury with SUSD or withdraw via a Fiber invoice (fibt1…)."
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
