import { db } from "@/lib/db";
import {
  encryptFilePayload,
  parseMasterKey,
  wrapFekForStorage,
} from "@/lib/crypto/envelope";
import { getDemoMerchant } from "@/lib/merchant-session";
import { decimalPriceToMinorUnits, slugifyProductName } from "@/lib/slug";
import { generateBlobKey, putEncryptedBlob } from "@/lib/storage";

export const DEMO_DIGITAL_SPEC = {
  type: "DIGITAL" as const,
  title: "SEA Fintech UI Kit",
  slug: slugifyProductName("SEA Fintech UI Kit"),
  description:
    "Production-ready Figma + React checkout components built for Southeast Asian commerce. Encrypted with AES-256-GCM and unlocked atomically by your Fiber payment preimage.",
  priceDisplay: "10.00",
  asset: "CKB" as const,
  fileName: "sea-fintech-ui-kit-manifest.json",
  fileMimeType: "application/json",
};

export const DEMO_PHYSICAL_SPEC = {
  type: "PHYSICAL" as const,
  title: "Heavyweight Studio Tee",
  slug: slugifyProductName("Heavyweight Studio Tee"),
  description:
    "280gsm combed cotton Nusantara Studio limited-edition tee. Collects shipping details, decrements stock atomically on Fiber settlement, and fires a signed order.paid webhook.",
  priceDisplay: "25.00",
  asset: "CKB" as const,
  stockCount: 50,
};

/**
 * Idempotently seeds the Nusantara Studio demo merchant with 1 DIGITAL
 * (AES-256-GCM encrypted) product and 1 PHYSICAL product.
 */
export async function seedDemoStore() {
  const merchant = await getDemoMerchant();
  const masterKey = parseMasterKey(
    process.env.CARTLY_MASTER_KEY ??
      "0000000000000000000000000000000000000000000000000000000000000000"
  );

  // 1. Seed DIGITAL product
  let digital = await db.product.findUnique({
    where: { slug: DEMO_DIGITAL_SPEC.slug },
  });

  if (!digital) {
    const samplePayload = Buffer.from(
      JSON.stringify(
        {
          product: DEMO_DIGITAL_SPEC.title,
          merchant: merchant.name,
          license: "Commercial Single-Team License",
          deliveredVia: "Cartly Atomic Pay-to-Decrypt (Fiber HTLC Preimage)",
          components: [
            "CheckoutBand.tsx",
            "FiberStatusTrack.tsx",
            "OrderTable.tsx",
            "DesignTokens.json",
          ],
          note: "This file was decrypted locally in your browser using the Fiber payment preimage.",
        },
        null,
        2
      ),
      "utf8"
    );

    const { fek, encryptedBlob, fileSha256 } = encryptFilePayload(samplePayload);
    const encryptedFek = wrapFekForStorage(fek, masterKey);
    const blobKey = generateBlobKey(DEMO_DIGITAL_SPEC.slug);
    await putEncryptedBlob(blobKey, encryptedBlob);

    digital = await db.product.create({
      data: {
        merchantId: merchant.id,
        slug: DEMO_DIGITAL_SPEC.slug,
        type: "DIGITAL",
        title: DEMO_DIGITAL_SPEC.title,
        description: DEMO_DIGITAL_SPEC.description,
        priceDisplay: DEMO_DIGITAL_SPEC.priceDisplay,
        priceAmount: decimalPriceToMinorUnits(
          DEMO_DIGITAL_SPEC.priceDisplay,
          DEMO_DIGITAL_SPEC.asset
        ),
        asset: DEMO_DIGITAL_SPEC.asset,
        encryptedBlobKey: blobKey,
        encryptedFek,
        fileName: DEMO_DIGITAL_SPEC.fileName,
        fileSizeBytes: samplePayload.byteLength,
        fileMimeType: DEMO_DIGITAL_SPEC.fileMimeType,
        fileSha256,
        stockCount: null,
        collectShippingAddress: false,
      },
    });
  } else if (digital.asset !== DEMO_DIGITAL_SPEC.asset || digital.priceDisplay !== DEMO_DIGITAL_SPEC.priceDisplay) {
    digital = await db.product.update({
      where: { id: digital.id },
      data: {
        priceDisplay: DEMO_DIGITAL_SPEC.priceDisplay,
        priceAmount: decimalPriceToMinorUnits(
          DEMO_DIGITAL_SPEC.priceDisplay,
          DEMO_DIGITAL_SPEC.asset
        ),
        asset: DEMO_DIGITAL_SPEC.asset,
      },
    });
  }

  // 2. Seed PHYSICAL product
  let physical = await db.product.findUnique({
    where: { slug: DEMO_PHYSICAL_SPEC.slug },
  });

  if (!physical) {
    physical = await db.product.create({
      data: {
        merchantId: merchant.id,
        slug: DEMO_PHYSICAL_SPEC.slug,
        type: "PHYSICAL",
        title: DEMO_PHYSICAL_SPEC.title,
        description: DEMO_PHYSICAL_SPEC.description,
        priceDisplay: DEMO_PHYSICAL_SPEC.priceDisplay,
        priceAmount: decimalPriceToMinorUnits(
          DEMO_PHYSICAL_SPEC.priceDisplay,
          DEMO_PHYSICAL_SPEC.asset
        ),
        asset: DEMO_PHYSICAL_SPEC.asset,
        stockCount: DEMO_PHYSICAL_SPEC.stockCount,
        collectShippingAddress: true,
      },
    });
  } else if (physical.asset !== DEMO_PHYSICAL_SPEC.asset || physical.priceDisplay !== DEMO_PHYSICAL_SPEC.priceDisplay) {
    physical = await db.product.update({
      where: { id: physical.id },
      data: {
        priceDisplay: DEMO_PHYSICAL_SPEC.priceDisplay,
        priceAmount: decimalPriceToMinorUnits(
          DEMO_PHYSICAL_SPEC.priceDisplay,
          DEMO_PHYSICAL_SPEC.asset
        ),
        asset: DEMO_PHYSICAL_SPEC.asset,
      },
    });
  }

  return { merchant, digital, physical };
}
