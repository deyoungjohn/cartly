import { NextRequest, NextResponse } from "next/server";
import { parseSupportedAsset, type SupportedAsset } from "@/lib/assets";
import { db } from "@/lib/db";
import {
  encryptFilePayload,
  wrapFekForStorage,
} from "@/lib/crypto/envelope";
import { getMasterKeyBuffer } from "@/lib/crypto/master-key";
import {
  getAppBaseUrl,
  getOrCreateDefaultMerchant,
  isAuthError,
  requireAuthenticatedMerchant,
} from "@/lib/merchant-session";
import { createProductSchema } from "@/lib/product-rules";
import {
  buildUniqueProductSlug,
  decimalPriceToMinorUnits,
} from "@/lib/slug";
import {
  buildProductImageUrl,
  detectImageExtensionFromBytes,
  getExtensionForImageMime,
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  resolveProductImageUrls,
} from "@/lib/product-images";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  deleteEncryptedBlob,
  deleteProductImage,
  generateBlobKey,
  generateProductImageKey,
  putEncryptedBlob,
  putProductImage,
} from "@/lib/storage";

const MAX_PRODUCTS_PER_MERCHANT = 100;

export const runtime = "nodejs";
const MAX_DIGITAL_UPLOAD_BYTES = 25 * 1024 * 1024;

export async function GET() {
  try {
    const merchant = await getOrCreateDefaultMerchant();
    const products = await db.product.findMany({
      where: { merchantId: merchant.id, type: "DIGITAL" },
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: {
            orders: {
              where: { status: "PAID" },
            },
          },
        },
      },
    });

    const baseUrl = getAppBaseUrl();
    const items = products.map((p) => ({
      id: p.id,
      slug: p.slug,
      type: p.type,
      title: p.title,
      description: p.description,
      priceDisplay: p.priceDisplay,
      priceAmount: p.priceAmount,
      asset: p.asset,
      active: p.active,
      e2eeClientEncrypted: p.e2eeClientEncrypted,
      hasKeyCommitment: Boolean(p.e2eeKeyCommitment),
      fileName: p.fileName,
      fileSizeBytes: p.fileSizeBytes,
      fileSha256: p.fileSha256,
      images: resolveProductImageUrls(p.imageKeys, p.imageUrl),
      orderCount: p._count.orders,
      paymentLink: `${baseUrl}/pay/${p.slug}`,
      createdAt: p.createdAt.toISOString(),
    }));

    return NextResponse.json({ products: items });
  } catch (err) {
    console.error("GET /api/products failed:", err);
    return NextResponse.json({ error: "Failed to load products" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const merchant = await requireAuthenticatedMerchant();
    const rl = checkRateLimit({
      namespace: "products:create",
      key: merchant.id,
      limit: 20,
      windowMs: 60 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many product creations. Please wait before adding more products." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const existingCount = await db.product.count({
      where: { merchantId: merchant.id },
    });
    if (existingCount >= MAX_PRODUCTS_PER_MERCHANT) {
      return NextResponse.json(
        { error: `Maximum of ${MAX_PRODUCTS_PER_MERCHANT} products per store reached.` },
        { status: 400 }
      );
    }
    if (!merchant.walletAddress && merchant.slug !== "nusantara-studio") {
      return NextResponse.json(
        {
          error:
            "Set a payout wallet address before creating your first product.",
          code: "WALLET_REQUIRED",
        },
        { status: 400 }
      );
    }
    const contentType = req.headers.get("content-type") ?? "";

    let type: string;
    let title: string;
    let description: string;
    let priceDisplay: string;
    let asset: SupportedAsset;
    let customSuffix: string | undefined;
    let uploadedFile: File | null = null;
    let uploadedImages: File[] = [];
    let e2eeClientEncrypted = false;
    let e2eeEncryptedBlob: File | null = null;
    let e2eeServerShareB64 = "";
    let e2eeFileName = "";
    let e2eeFileSizeBytes = 0;
    let e2eeFileMimeType = "application/octet-stream";
    let e2eeFileSha256 = "";
    let e2eeKeyCommitment: string | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      type = String(form.get("type") ?? "").toUpperCase();
      title = String(form.get("title") ?? "");
      description = String(form.get("description") ?? "");
      priceDisplay = String(form.get("priceDisplay") ?? "");
      asset = parseSupportedAsset(form.get("asset"), "CKB");
      const suffixField = form.get("slugSuffix");
      customSuffix = suffixField ? String(suffixField) : undefined;

      e2eeClientEncrypted = String(form.get("e2eeClientEncrypted") ?? "") === "true";
      if (e2eeClientEncrypted) {
        const blobField = form.get("encryptedBlob");
        e2eeEncryptedBlob = blobField instanceof File && blobField.size > 0 ? blobField : null;
        e2eeServerShareB64 = String(form.get("serverShare") ?? "").trim();
        e2eeFileName = String(form.get("fileName") ?? "").trim();
        e2eeFileSizeBytes = Number(form.get("fileSizeBytes") ?? 0);
        e2eeFileMimeType =
          String(form.get("fileMimeType") ?? "").trim() || "application/octet-stream";
        e2eeFileSha256 = String(form.get("fileSha256") ?? "").trim();
        const rawCommit = String(form.get("e2eeKeyCommitment") ?? "").trim().toLowerCase();
        if (/^[a-f0-9]{64}$/.test(rawCommit)) {
          e2eeKeyCommitment = rawCommit;
        }
      } else {
        const fileField = form.get("file");
        uploadedFile = fileField instanceof File && fileField.size > 0 ? fileField : null;
      }

      uploadedImages = form
        .getAll("images")
        .filter((entry): entry is File => entry instanceof File && entry.size > 0);
    } else {
      const body = (await req.json()) as Record<string, unknown>;
      type = String(body.type ?? "").toUpperCase();
      title = String(body.title ?? "");
      description = String(body.description ?? "");
      priceDisplay = String(body.priceDisplay ?? "");
      asset = parseSupportedAsset(body.asset, "CKB");
      customSuffix = typeof body.slugSuffix === "string" ? body.slugSuffix : undefined;
    }

    if (type && type !== "DIGITAL") {
      return NextResponse.json(
        { error: "Cartly supports encrypted DIGITAL products only." },
        { status: 400 }
      );
    }
    type = "DIGITAL";

    let priceAmount: string;
    try {
      priceAmount = decimalPriceToMinorUnits(priceDisplay, asset);
    } catch {
      return NextResponse.json(
        { error: "Enter a valid positive price." },
        { status: 400 }
      );
    }

    if (uploadedImages.length > MAX_PRODUCT_IMAGES) {
      return NextResponse.json(
        { error: `You can upload at most ${MAX_PRODUCT_IMAGES} product images.` },
        { status: 400 }
      );
    }

    // Validate all images (MIME, size, AND magic bytes) in memory BEFORE writing to disk
    const validatedImages: Array<{ bytes: Buffer; ext: string }> = [];
    for (const img of uploadedImages) {
      const declaredExt = getExtensionForImageMime(img.type);
      if (!declaredExt) {
        return NextResponse.json(
          { error: `Unsupported image format for "${img.name}". Use JPG, PNG, WebP, or GIF.` },
          { status: 400 }
        );
      }
      if (img.size > MAX_PRODUCT_IMAGE_BYTES) {
        return NextResponse.json(
          { error: `Image "${img.name}" exceeds the 5 MB limit.` },
          { status: 413 }
        );
      }
      const bytes = Buffer.from(await img.arrayBuffer());
      const detectedExt = detectImageExtensionFromBytes(bytes);
      if (!detectedExt) {
        return NextResponse.json(
          { error: `Image "${img.name}" is not a valid JPG, PNG, WebP, or GIF file.` },
          { status: 400 }
        );
      }
      validatedImages.push({
        bytes,
        ext: detectedExt,
      });
    }

    const slug = await buildUniqueProductSlug(
      title,
      async (candidate) =>
        Boolean(await db.product.findUnique({ where: { slug: candidate }, select: { id: true } })),
      customSuffix
    );

    // Validate digital payload and schema BEFORE persisting any image or blob to disk
    const masterKey = getMasterKeyBuffer();

    let encryptedBlob: Buffer;
    let keyMaterialToWrap: Buffer;
    let fileName: string;
    let fileSizeBytes: number;
    let fileMimeType: string;
    let fileSha256: string;

    if (e2eeClientEncrypted) {
      if (!e2eeEncryptedBlob) {
        return NextResponse.json(
          { error: "Encrypted file data is missing. Please re-select your file and try again." },
          { status: 400 }
        );
      }
      const serverShare = Buffer.from(e2eeServerShareB64, "base64");
      if (serverShare.byteLength !== 32) {
        return NextResponse.json(
          { error: "Encryption key data is incomplete. Please refresh and try uploading again." },
          { status: 400 }
        );
      }
      if (e2eeEncryptedBlob.size > MAX_DIGITAL_UPLOAD_BYTES + 1024) {
        return NextResponse.json(
          { error: "Encrypted file exceeds the 25 MB upload limit" },
          { status: 413 }
        );
      }
      encryptedBlob = Buffer.from(await e2eeEncryptedBlob.arrayBuffer());
      // Minimum valid AES-256-GCM blob: 12-byte IV + 16-byte authTag + >=1 byte ciphertext
      if (encryptedBlob.byteLength <= 28) {
        return NextResponse.json(
          { error: "Encrypted file is invalid or truncated" },
          { status: 400 }
        );
      }
      keyMaterialToWrap = serverShare;
      fileName = e2eeFileName;
      fileSizeBytes = e2eeFileSizeBytes;
      fileMimeType = e2eeFileMimeType;
      fileSha256 = e2eeFileSha256;
    } else {
      if (!uploadedFile) {
        return NextResponse.json(
          { error: "DIGITAL products require a file upload for pay-to-decrypt delivery" },
          { status: 400 }
        );
      }
      if (uploadedFile.size > MAX_DIGITAL_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: "File exceeds the 25 MB upload limit" },
          { status: 413 }
        );
      }
      const rawBytes = Buffer.from(await uploadedFile.arrayBuffer());
      const encrypted = encryptFilePayload(rawBytes);
      encryptedBlob = encrypted.encryptedBlob;
      keyMaterialToWrap = encrypted.fek;
      fileName = uploadedFile.name;
      fileSizeBytes = rawBytes.byteLength;
      fileMimeType = uploadedFile.type || "application/octet-stream";
      fileSha256 = encrypted.fileSha256;
    }

    const parsed = createProductSchema.safeParse({
      type: "DIGITAL",
      title,
      description,
      slug,
      priceDisplay,
      priceAmount,
      asset,
      fileName,
      fileSizeBytes,
      fileMimeType,
      fileSha256,
    });

    if (!parsed.success || parsed.data.type !== "DIGITAL") {
      return NextResponse.json(
        {
          error: !parsed.success
            ? (parsed.error.issues[0]?.message ?? "Invalid product details")
            : "Invalid product details",
        },
        { status: 400 }
      );
    }

    // All validation passed — write images and encrypted blob, cleaning up orphans on failure
    const savedImageKeys: string[] = [];
    let blobKeyWritten: string | null = null;
    let savedImageUrls: string[] = [];
    let created;
    try {
      for (const img of validatedImages) {
        const key = generateProductImageKey(slug, img.ext);
        await putProductImage(key, img.bytes);
        savedImageKeys.push(key);
      }
      savedImageUrls = savedImageKeys.map(buildProductImageUrl);
      const savedImageKeysJson = JSON.stringify(savedImageKeys);
      const coverImageUrl = savedImageUrls[0] ?? null;

      // For E2EE products, encryptedFek wraps ONLY serverShare (FEK XOR mask).
      // Cartly never receives plaintext, FEK, or linkKey.
      const encryptedFek = wrapFekForStorage(keyMaterialToWrap, masterKey);
      const blobKey = generateBlobKey(slug);
      await putEncryptedBlob(blobKey, encryptedBlob);
      blobKeyWritten = blobKey;

      created = await db.product.create({
        data: {
          merchantId: merchant.id,
          slug: parsed.data.slug,
          type: "DIGITAL",
          title: parsed.data.title,
          description: parsed.data.description,
          imageUrl: coverImageUrl,
          imageKeys: savedImageKeysJson,
          priceDisplay: parsed.data.priceDisplay,
          priceAmount: parsed.data.priceAmount,
          asset: parsed.data.asset,
          encryptedBlobKey: blobKey,
          encryptedFek,
          e2eeClientEncrypted,
          e2eeKeyCommitment,
          fileName: parsed.data.fileName,
          fileSizeBytes: parsed.data.fileSizeBytes,
          fileMimeType: parsed.data.fileMimeType,
          fileSha256: parsed.data.fileSha256,
          stockCount: null,
          showInventory: false,
          collectShippingAddress: false,
        },
      });
    } catch (persistErr) {
      await Promise.all([
        ...savedImageKeys.map((k) => deleteProductImage(k)),
        ...(blobKeyWritten ? [deleteEncryptedBlob(blobKeyWritten)] : []),
      ]);
      throw persistErr;
    }

    return NextResponse.json(
      {
        product: {
          id: created.id,
          slug: created.slug,
          type: created.type,
          title: created.title,
          priceDisplay: created.priceDisplay,
          asset: created.asset,
          e2eeClientEncrypted: created.e2eeClientEncrypted,
          fileName: created.fileName,
          fileSha256: created.fileSha256,
          images: savedImageUrls,
          paymentLink: `${getAppBaseUrl()}/pay/${created.slug}`,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (isAuthError(err)) {
      return NextResponse.json(
        {
          error:
            err.status === 403
              ? err.message
              : "Sign in to your merchant workspace to create products.",
        },
        { status: err.status }
      );
    }
    console.error("POST /api/products failed:", err);
    return NextResponse.json(
      { error: "Could not create product. Please check your details and try again." },
      { status: 500 }
    );
  }
}
