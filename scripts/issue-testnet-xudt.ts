import { ccc } from "@ckb-ccc/core";

const DECIMALS = BigInt(100_000_000); // 8 decimals (matches RUSD / CKB base units)

function parseArgs(argv: string[]) {
  let amountTokens = BigInt(10_000);
  let forceMint = false;
  let jsonOnly = false;
  let rpcUrl = process.env.CKB_TESTNET_RPC_URL ?? "https://testnet.ckbapp.dev/";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--amount" && argv[i + 1]) {
      amountTokens = BigInt(argv[++i]);
    } else if (arg === "--force") {
      forceMint = true;
    } else if (arg === "--json") {
      jsonOnly = true;
    } else if (arg === "--rpc" && argv[i + 1]) {
      rpcUrl = argv[++i];
    }
  }

  return { amountTokens, forceMint, jsonOnly, rpcUrl };
}

function normalizePrivKey(raw: string): `0x${string}` {
  const cleaned = raw.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(cleaned)) {
    throw new Error(
      "ISSUER_PRIVKEY must be a 32-byte (64 hex chars) CKB private key."
    );
  }
  return `0x${cleaned.toLowerCase()}`;
}

async function waitForCommitted(
  client: ccc.ClientPublicTestnet,
  txHash: string,
  log: (msg: string) => void
): Promise<void> {
  for (let attempt = 1; attempt <= 45; attempt++) {
    const res = await client.getTransaction(txHash);
    const status = res?.status ?? "unknown";
    log(`  [${attempt}/45] tx ${txHash.slice(0, 14)}… status=${status}`);
    if (status === "committed") {
      return;
    }
    if (status === "rejected") {
      throw new Error(`xUDT issuance transaction rejected: ${txHash}`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(
    `Timed out waiting for xUDT issuance tx ${txHash} to commit on Pudge testnet.`
  );
}

async function main() {
  const { amountTokens, forceMint, jsonOnly, rpcUrl } = parseArgs(
    process.argv.slice(2)
  );
  const log = (msg: string) => {
    if (!jsonOnly) {
      console.log(msg);
    } else {
      console.error(msg);
    }
  };

  const rawKey = process.env.ISSUER_PRIVKEY;
  if (!rawKey) {
    throw new Error(
      "Missing ISSUER_PRIVKEY env var (pass buyer FNN private key from ~/cartly-fnn/buyer/ckb/key)."
    );
  }

  const privKey = normalizePrivKey(rawKey);
  const client = new ccc.ClientPublicTestnet({ url: rpcUrl });
  const signer = new ccc.SignerCkbPrivateKey(client, privKey);
  const addrObj = await signer.getAddressObjSecp256k1();
  const lockScript = addrObj.script;
  const issuerAddress = addrObj.toString();

  // Official Nervos xUDT standard: 32-byte issuer lock script hash + 4-byte zero flags
  const xudtArgs = `${lockScript.hash()}00000000` as ccc.Hex;
  const typeScript = await ccc.Script.fromKnownScript(
    client,
    ccc.KnownScript.XUdt,
    xudtArgs
  );
  const knownInfo = await client.getKnownScript(ccc.KnownScript.XUdt);
  const udtScriptJson = {
    code_hash: typeScript.codeHash,
    hash_type: typeScript.hashType,
    args: typeScript.args,
  };
  const cellDepTypeId = knownInfo.cellDeps?.[0]?.type
    ? {
        code_hash: knownInfo.cellDeps[0].type.codeHash,
        hash_type: knownInfo.cellDeps[0].type.hashType,
        args: knownInfo.cellDeps[0].type.args,
      }
    : null;

  log(`Issuer address: ${issuerAddress}`);
  log(`xUDT args:      ${xudtArgs}`);

  // Check existing live xUDT balance for idempotency
  let existingBalance = BigInt(0);
  for await (const cell of client.findCellsByLock(
    lockScript,
    typeScript,
    true
  )) {
    if (cell.outputData && cell.outputData.length >= 34) {
      existingBalance += ccc.numFromBytes(
        ccc.bytesFrom(cell.outputData).slice(0, 16)
      );
    }
  }

  let txHash: string | null = null;
  let finalBalance = existingBalance;

  if (existingBalance > BigInt(0) && !forceMint) {
    log(
      `Existing xUDT balance found (${(existingBalance / DECIMALS).toString()} tokens). Skipping mint (pass --force to mint more).`
    );
  } else {
    const baseUnits = amountTokens * DECIMALS;
    log(
      `Minting ${amountTokens.toString()} Cartly Testnet USD (${baseUnits.toString()} base units) on Pudge testnet…`
    );

    const tx = ccc.Transaction.from({
      outputs: [{ lock: lockScript, type: typeScript }],
      outputsData: [ccc.numLeToBytes(baseUnits, 16)],
    });

    await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer, 1500);

    txHash = await signer.sendTransaction(tx);
    log(`Broadcasted xUDT issuance tx: ${txHash}`);
    await waitForCommitted(client, txHash, log);
    finalBalance = existingBalance + baseUnits;
    log(`Committed! Total issuer balance: ${(finalBalance / DECIMALS).toString()} tokens.`);
  }

  const output = {
    issuerAddress,
    txHash,
    balanceBaseUnits: finalBalance.toString(),
    balanceTokens: (finalBalance / DECIMALS).toString(),
    udtTypeScript: udtScriptJson,
    cellDepTypeId,
  };

  console.log(JSON.stringify(output));
}

main().catch((err) => {
  console.error("xUDT issuance failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
