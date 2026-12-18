import { createDecipheriv, scryptSync } from "node:crypto";
import { ccc } from "@ckb-ccc/core";

const DECIMALS = BigInt(100_000_000); // 8 decimals (matches CUSD / RUSD / CKB base units)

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

/**
 * Decrypts a Fiber Network Node (`fnn`) encrypted `ckb/key` file:
 *   format: version(1B=0x00) || salt(16B) || nonce(12B) || ciphertext || gcmTag(16B)
 *   KDF:    scrypt(password, salt, N=131072 or 32768, r=8, p=1, dkLen=32)
 */
export function decryptFiberKeyBytes(
  fileBytes: Buffer,
  password: string
): `0x${string}` {
  // Handle unencrypted plaintext 64-char hex key file
  const asText = fileBytes.toString("utf8").trim();
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(asText)) {
    return normalizePrivKey(asText);
  }
  // Handle raw 32-byte binary key
  if (fileBytes.length === 32) {
    return `0x${fileBytes.toString("hex")}`;
  }
  if (fileBytes.length < 1 + 16 + 12 + 16 + 32 || fileBytes[0] !== 0) {
    throw new Error(
      `Unsupported Fiber ckb/key format (length=${fileBytes.length}, version=${fileBytes[0]}).`
    );
  }

  const salt = fileBytes.subarray(1, 17);
  const nonce = fileBytes.subarray(17, 29);
  const authTag = fileBytes.subarray(fileBytes.length - 16);
  const ciphertext = fileBytes.subarray(29, fileBytes.length - 16);

  // Rust `scrypt::Params::recommended()` uses log_n=17 (N=131072, r=8, p=1);
  // older versions used log_n=15 (N=32768). Try both in order.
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

  throw new Error(
    "Failed to decrypt Fiber ckb/key with FIBER_SECRET_KEY_PASSWORD."
  );
}

function resolveIssuerPrivKey(): `0x${string}` {
  const rawHex = process.env.ISSUER_PRIVKEY?.trim();
  if (rawHex) {
    return normalizePrivKey(rawHex);
  }

  const b64 = process.env.ISSUER_KEY_B64?.trim();
  if (b64) {
    const password = process.env.FIBER_SECRET_KEY_PASSWORD ?? "";
    return decryptFiberKeyBytes(Buffer.from(b64, "base64"), password);
  }

  throw new Error(
    "Provide either ISSUER_PRIVKEY (64 hex chars) or ISSUER_KEY_B64 + FIBER_SECRET_KEY_PASSWORD."
  );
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

  const privKey = resolveIssuerPrivKey();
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
  log(`CUSD xUDT args: ${xudtArgs}`);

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
      `Existing CUSD balance found (${(existingBalance / DECIMALS).toString()} CUSD). Skipping mint (pass --force to mint more).`
    );
  } else {
    const baseUnits = amountTokens * DECIMALS;
    log(
      `Minting ${amountTokens.toString()} CUSD (${baseUnits.toString()} base units) on Pudge testnet…`
    );

    const tx = ccc.Transaction.from({
      outputs: [{ lock: lockScript, type: typeScript }],
      outputsData: [ccc.numLeToBytes(baseUnits, 16)],
    });

    await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.XUdt);
    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer, 1500);

    txHash = await signer.sendTransaction(tx);
    log(`Broadcasted CUSD xUDT issuance tx: ${txHash}`);
    await waitForCommitted(client, txHash, log);
    finalBalance = existingBalance + baseUnits;
    log(
      `Committed! Total issuer balance: ${(finalBalance / DECIMALS).toString()} CUSD.`
    );
  }

  const output = {
    symbol: "CUSD",
    issuerAddress,
    txHash,
    balanceBaseUnits: finalBalance.toString(),
    balanceTokens: (finalBalance / DECIMALS).toString(),
    udtTypeScript: udtScriptJson,
    cellDepTypeId,
  };

  console.log(JSON.stringify(output));
}

if (process.argv[1]?.includes("issue-testnet-xudt")) {
  main().catch((err) => {
    console.error(
      "CUSD xUDT issuance failed:",
      err instanceof Error ? err.message : err
    );
    process.exit(1);
  });
}
