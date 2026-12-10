import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import {
  encryptFilePayload,
  wrapFekForStorage,
} from "@/lib/crypto/envelope";
import { getMasterKeyBuffer } from "@/lib/crypto/master-key";
import { getDemoMerchant } from "@/lib/merchant-session";
import { decimalPriceToMinorUnits, slugifyProductName } from "@/lib/slug";
import { generateBlobKey, putEncryptedBlob } from "@/lib/storage";

/**
 * Deterministic 16-byte (22-char base64url) v2 Zero-Knowledge E2EE link fragment
 * for the public flagship demo product (`SEA Fintech UI Kit`).
 * Matches the v2 KDF in `src/lib/crypto/browser.ts`:
 *   mask = SHA-256("cartly-e2ee-v2:" || base64url_decode(linkKey))
 *   serverShare = FEK XOR mask
 */
export const DEMO_DIGITAL_E2EE_LINK_KEY = "Y2FydGx5LWRlbW8temswMQ";

export const DEMO_DIGITAL_SPEC = {
  type: "DIGITAL" as const,
  title: "SEA Fintech UI Kit",
  slug: slugifyProductName("SEA Fintech UI Kit"),
  description:
    "Production-ready Figma + React checkout components built for Southeast Asian commerce. Zero-knowledge AES-256-GCM encrypted with a 2-of-2 split: URL #fragment + Fiber HTLC payment preimage.",
  priceDisplay: "10.00",
  asset: "CKB" as const,
  fileName: "sea-fintech-ui-kit-manifest.json",
  fileMimeType: "application/json",
  e2eeClientEncrypted: true,
  demoLinkKey: DEMO_DIGITAL_E2EE_LINK_KEY,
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
 * Derives the 32-byte v2 XOR mask on Node.js identically to `deriveLinkKeyMask`
 * in `src/lib/crypto/browser.ts`.
 */
export function deriveDemoV2LinkKeyMask(linkKeyBase64Url: string): Buffer {
  const keyBytes = Buffer.from(linkKeyBase64Url, "base64url");
  if (keyBytes.byteLength !== 16) {
    throw new Error("Expected 16-byte v2 base64url link key");
  }
  return createHash("sha256")
    .update(Buffer.concat([Buffer.from("cartly-e2ee-v2:", "utf8"), keyBytes]))
    .digest();
}

function xorBuffers(a: Buffer, b: Buffer): Buffer {
  if (a.length !== b.length) {
    throw new Error(`Buffer XOR length mismatch: ${a.length} vs ${b.length}`);
  }
  const out = Buffer.alloc(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = a[i] ^ b[i];
  }
  return out;
}

export function buildDemoZeroKnowledgeDigitalPayload(
  merchantName: string,
  linkKeyBase64Url = DEMO_DIGITAL_E2EE_LINK_KEY
): {
  samplePayload: Buffer;
  encryptedBlob: Buffer;
  serverShare: Buffer;
  fileSha256: string;
} {
  const samplePayload = Buffer.from(
    JSON.stringify(
      {
        product: DEMO_DIGITAL_SPEC.title,
        merchant: merchantName,
        license: "Commercial Single-Team License",
        deliveredVia:
          "Cartly Zero-Knowledge E2EE (2-of-2 XOR Split: URL #fragment + Fiber HTLC Preimage)",
        components: [
          "CheckoutBand.tsx",
          "FiberStatusTrack.tsx",
          "OrderTable.tsx",
          "DesignTokens.json",
        ],
        note: "Decrypted locally in your browser by combining the URL #fragment key with the Fiber payment preimage.",
      },
      null,
      2
    ),
    "utf8"
  );

  const { fek, encryptedBlob, fileSha256 } = encryptFilePayload(samplePayload);
  const mask = deriveDemoV2LinkKeyMask(linkKeyBase64Url);
  const serverShare = xorBuffers(fek, mask);

  return { samplePayload, encryptedBlob, serverShare, fileSha256 };
}

/**
 * Idempotently seeds the Nusantara Studio demo merchant with 1 DIGITAL
 * (Zero-Knowledge E2EE `#<22-char>` + Fiber HTLC preimage) product and
 * 1 PHYSICAL product. Automatically upgrades legacy non-E2EE demo rows in place.
 */
export async function seedDemoStore() {
  const merchant = await getDemoMerchant();
  const masterKey = getMasterKeyBuffer();

  // 1. Seed or upgrade DIGITAL product to true Zero-Knowledge E2EE
  let digital = await db.product.findUnique({
    where: { slug: DEMO_DIGITAL_SPEC.slug },
  });

  if (!digital) {
    const { samplePayload, encryptedBlob, serverShare, fileSha256 } =
      buildDemoZeroKnowledgeDigitalPayload(merchant.name);
    const encryptedFek = wrapFekForStorage(serverShare, masterKey);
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
        e2eeClientEncrypted: true,
        encryptedBlobKey: blobKey,
        encryptedFek,
        fileName: DEMO_DIGITAL_SPEC.fileName,
        fileSizeBytes: samplePayload.byteLength,
        fileMimeType: DEMO_DIGITAL_SPEC.fileMimeType,
        fileSha256,
        stockCount: null,
        showInventory: false,
        collectShippingAddress: false,
      },
    });
  } else if (
    !digital.e2eeClientEncrypted ||
    digital.asset !== DEMO_DIGITAL_SPEC.asset ||
    digital.priceDisplay !== DEMO_DIGITAL_SPEC.priceDisplay
  ) {
    let e2eePatch: {
      e2eeClientEncrypted?: boolean;
      encryptedBlobKey?: string;
      encryptedFek?: string;
      fileSha256?: string;
      fileSizeBytes?: number;
      description?: string;
    } = {};

    if (!digital.e2eeClientEncrypted) {
      const { samplePayload, encryptedBlob, serverShare, fileSha256 } =
        buildDemoZeroKnowledgeDigitalPayload(merchant.name);
      const encryptedFek = wrapFekForStorage(serverShare, masterKey);
      const blobKey = generateBlobKey(DEMO_DIGITAL_SPEC.slug);
      await putEncryptedBlob(blobKey, encryptedBlob);
      e2eePatch = {
        e2eeClientEncrypted: true,
        encryptedBlobKey: blobKey,
        encryptedFek,
        fileSha256,
        fileSizeBytes: samplePayload.byteLength,
        description: DEMO_DIGITAL_SPEC.description,
      };
    }

    digital = await db.product.update({
      where: { id: digital.id },
      data: {
        priceDisplay: DEMO_DIGITAL_SPEC.priceDisplay,
        priceAmount: decimalPriceToMinorUnits(
          DEMO_DIGITAL_SPEC.priceDisplay,
          DEMO_DIGITAL_SPEC.asset
        ),
        asset: DEMO_DIGITAL_SPEC.asset,
        ...e2eePatch,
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
  } else if (
    physical.asset !== DEMO_PHYSICAL_SPEC.asset ||
    physical.priceDisplay !== DEMO_PHYSICAL_SPEC.priceDisplay
  ) {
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
