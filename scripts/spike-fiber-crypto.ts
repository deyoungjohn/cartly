import { webcrypto } from "node:crypto";
import {
  encryptFilePayload,
  generatePreimageAndHash,
  parseMasterKey,
  unwrapFekFromStorage,
  wrapFekForOrder,
  wrapFekForStorage,
} from "../src/lib/crypto/envelope";
import { unlockDigitalDelivery } from "../src/lib/crypto/browser";
import {
  createDemoBuyerFiberClient,
  createMerchantFiberClient,
  decimalToHexUint,
  getConfiguredFiberCurrency,
} from "../src/lib/fiber/client";
import { encodeCartlyCustomRecords } from "../src/lib/fiber/custom-records";

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
    configurable: true,
  });
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const masterKey = parseMasterKey(
    process.env.CARTLY_MASTER_KEY ??
      "1111111111111111111111111111111111111111111111111111111111111111"
  );

  console.log("=== Cartly Phase 1 Spike: Fiber Preimage -> AES-256-GCM Decrypt ===");

  // 1. Simulate merchant uploading a DIGITAL deliverable
  const originalContent = Buffer.from(
    `Cartly Digital Deliverable — verified at ${new Date().toISOString()}\n`,
    "utf8"
  );
  const { fek, encryptedBlob, fileSha256 } = encryptFilePayload(originalContent);
  const encryptedFek = wrapFekForStorage(fek, masterKey);
  console.log(`[1] Encrypted digital file (${encryptedBlob.length} bytes), sha256=${fileSha256}`);

  // 2. Simulate buyer creating an order: unwrap FEK, generate per-order preimage_i, wrap FEK
  const orderId = `ord_spike_${Date.now()}`;
  const recoveredFek = unwrapFekFromStorage(encryptedFek, masterKey);
  const { preimageHex, paymentHashHex } = generatePreimageAndHash();
  const wrappedFek = wrapFekForOrder(recoveredFek, preimageHex);
  const customRecords = encodeCartlyCustomRecords({
    orderId,
    productType: "DIGITAL",
    commitment: fileSha256,
  });
  console.log(`[2] Created order ${orderId}, payment_hash=${paymentHashHex}`);

  let revealedPreimage = preimageHex;

  if (dryRun) {
    console.log("[3] --dry-run enabled: skipping live FNN RPC calls");
  } else {
    const merchant = createMerchantFiberClient();
    const buyer = createDemoBuyerFiberClient();

    const [mInfo, bInfo] = await Promise.all([
      merchant.nodeInfo(),
      buyer.nodeInfo(),
    ]);
    console.log(`[3] Merchant FNN: ${mInfo.node_id} (v${mInfo.version})`);
    console.log(`    Demo Buyer FNN: ${bInfo.node_id} (v${bInfo.version})`);

    // 3a. Merchant creates Fiber invoice locked to preimage_i
    const invoiceRes = await merchant.newInvoice({
      amount: decimalToHexUint(100_000_000), // 1 CKB in shannons
      currency: getConfiguredFiberCurrency(),
      description: `Cartly Spike Order ${orderId}`,
      payment_preimage: preimageHex,
      expiry: decimalToHexUint(900),
      hash_algorithm: "sha256",
    });
    console.log(`[4] Created Fiber invoice: ${invoiceRes.invoice_address.slice(0, 48)}...`);

    // 3b. Demo Buyer pays the invoice with custom_records
    const payRes = await buyer.sendPayment({
      invoice: invoiceRes.invoice_address,
      custom_records: customRecords,
    });
    console.log(`[5] Sent payment: status=${payRes.status}, fee=${payRes.fee}`);

    // 3c. Poll Merchant FNN until Paid
    let settled = false;
    for (let attempt = 1; attempt <= 20; attempt++) {
      const statusRes = await merchant.getInvoice(paymentHashHex);
      if (statusRes.status === "Paid") {
        settled = true;
        console.log(`[6] Invoice confirmed PAID on poll #${attempt}`);
        break;
      }
      await sleep(500);
    }
    if (!settled) {
      throw new Error("Timed out waiting for Fiber invoice settlement");
    }
    revealedPreimage = preimageHex;
  }

  // 4. Buyer browser decrypts the file using the revealed preimage
  const unlocked = await unlockDigitalDelivery({
    encryptedBlob: new Uint8Array(encryptedBlob),
    wrappedFek,
    preimageHex: revealedPreimage,
    expectedSha256: fileSha256,
  });

  const decodedText = Buffer.from(unlocked.plaintext).toString("utf8");
  if (decodedText !== originalContent.toString("utf8")) {
    throw new Error("Decrypted plaintext does not match original content");
  }

  console.log(`[7] Browser Web Crypto decrypt & SHA-256 integrity PASSED!`);
  console.log(`    Recovered plaintext: ${decodedText.trim()}`);
}

main().catch((err) => {
  console.error("Spike failed:", err);
  process.exit(1);
});
