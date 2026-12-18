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
 * Deterministic 16-byte (22-char base64url) v2 Zero-Knowledge E2EE link fragments
 * for the public flagship demo products.
 * Matches the v2 KDF in `src/lib/crypto/browser.ts`:
 *   mask = SHA-256("cartly-e2ee-v2:" || base64url_decode(linkKey))
 *   serverShare = FEK XOR mask
 */
export const DEMO_DIGITAL_E2EE_LINK_KEY = "Y2FydGx5LWRlbW8temswMQ";
export const DEMO_STABLECOIN_E2EE_LINK_KEY = "Y2FydGx5LWRlbW8temswMg";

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

export const DEMO_STABLECOIN_SPEC = {
  type: "DIGITAL" as const,
  title: "Fiber Commerce Playbook",
  slug: slugifyProductName("Fiber Commerce Playbook"),
  description:
    "Complete engineering handbook covering Nervos Fiber HTLC preimages, xUDT stablecoin channels, and zero-knowledge browser decryption. Priced in CUSD for instant stablecoin settlement.",
  priceDisplay: "5.00",
  asset: "CUSD" as const,
  fileName: "fiber-commerce-playbook.json",
  fileMimeType: "application/json",
  e2eeClientEncrypted: true,
  demoLinkKey: DEMO_STABLECOIN_E2EE_LINK_KEY,
};

/**
 * Derives the 32-byte v2 XOR mask on Node.js identically to `deriveLinkKeyMask`
 * in `src/lib/crypto/browser.ts`.
 */
export function computeDemoLinkKeyCommitment(linkKeyBase64Url: string): string {
  return createHash("sha256")
    .update(`cartly:e2ee-key-commit:v1:${linkKeyBase64Url.trim()}`, "utf8")
    .digest("hex");
}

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
  linkKeyBase64Url = DEMO_DIGITAL_E2EE_LINK_KEY,
  productTitle = DEMO_DIGITAL_SPEC.title
): {
  samplePayload: Buffer;
  encryptedBlob: Buffer;
  serverShare: Buffer;
  fileSha256: string;
} {
  const samplePayload = Buffer.from(
    JSON.stringify(
      {
        product: productTitle,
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

async function upsertZeroKnowledgeDemoProduct(
  merchantId: string,
  merchantName: string,
  masterKey: Buffer,
  spec: typeof DEMO_DIGITAL_SPEC | typeof DEMO_STABLECOIN_SPEC
) {
  let product = await db.product.findUnique({
    where: { slug: spec.slug },
  });

  if (!product) {
    const { samplePayload, encryptedBlob, serverShare, fileSha256 } =
      buildDemoZeroKnowledgeDigitalPayload(
        merchantName,
        spec.demoLinkKey,
        spec.title
      );
    const encryptedFek = wrapFekForStorage(serverShare, masterKey);
    const blobKey = generateBlobKey(spec.slug);
    await putEncryptedBlob(blobKey, encryptedBlob);

    product = await db.product.create({
      data: {
        merchantId,
        slug: spec.slug,
        type: "DIGITAL",
        title: spec.title,
        description: spec.description,
        priceDisplay: spec.priceDisplay,
        priceAmount: decimalPriceToMinorUnits(spec.priceDisplay, spec.asset),
        asset: spec.asset,
        e2eeClientEncrypted: true,
        e2eeKeyCommitment: computeDemoLinkKeyCommitment(spec.demoLinkKey),
        encryptedBlobKey: blobKey,
        encryptedFek,
        fileName: spec.fileName,
        fileSizeBytes: samplePayload.byteLength,
        fileMimeType: spec.fileMimeType,
        fileSha256,
        stockCount: null,
        showInventory: false,
        collectShippingAddress: false,
      },
    });
  } else if (product.merchantId !== merchantId) {
    // Never overwrite a product slug owned by another merchant
    return product;
  } else if (
    !product.e2eeClientEncrypted ||
    !product.e2eeKeyCommitment ||
    product.asset !== spec.asset ||
    product.priceDisplay !== spec.priceDisplay
  ) {
    let e2eePatch: {
      e2eeClientEncrypted?: boolean;
      encryptedBlobKey?: string;
      encryptedFek?: string;
      fileSha256?: string;
      fileSizeBytes?: number;
      description?: string;
    } = {};

    if (!product.e2eeClientEncrypted) {
      const { samplePayload, encryptedBlob, serverShare, fileSha256 } =
        buildDemoZeroKnowledgeDigitalPayload(
          merchantName,
          spec.demoLinkKey,
          spec.title
        );
      const encryptedFek = wrapFekForStorage(serverShare, masterKey);
      const blobKey = generateBlobKey(spec.slug);
      await putEncryptedBlob(blobKey, encryptedBlob);
      e2eePatch = {
        e2eeClientEncrypted: true,
        encryptedBlobKey: blobKey,
        encryptedFek,
        fileSha256,
        fileSizeBytes: samplePayload.byteLength,
        description: spec.description,
      };
    }

    product = await db.product.update({
      where: { id: product.id },
      data: {
        priceDisplay: spec.priceDisplay,
        priceAmount: decimalPriceToMinorUnits(spec.priceDisplay, spec.asset),
        asset: spec.asset,
        e2eeKeyCommitment: computeDemoLinkKeyCommitment(spec.demoLinkKey),
        ...e2eePatch,
      },
    });
  }

  return product;
}

/**
 * Idempotently seeds the Nusantara Studio demo merchant with 2 Zero-Knowledge E2EE
 * DIGITAL products (one priced in CKB, one priced in CUSD) and deactivates any
 * legacy physical demo rows.
 */
export async function seedDemoStore() {
  const merchant = await getDemoMerchant();
  const masterKey = getMasterKeyBuffer();

  const digital = await upsertZeroKnowledgeDemoProduct(
    merchant.id,
    merchant.name,
    masterKey,
    DEMO_DIGITAL_SPEC
  );

  const stablecoinDigital = await upsertZeroKnowledgeDemoProduct(
    merchant.id,
    merchant.name,
    masterKey,
    DEMO_STABLECOIN_SPEC
  );

  // Deactivate any legacy PHYSICAL products on the demo merchant
  await db.product.updateMany({
    where: { merchantId: merchant.id, type: "PHYSICAL", active: true },
    data: { active: false },
  });

  return { merchant, digital, stablecoinDigital };
}
