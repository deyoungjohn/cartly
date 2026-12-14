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
  requireAuthenticatedMerchant,
} from "@/lib/merchant-session";
import { createProductSchema } from "@/lib/product-rules";
import {
  buildUniqueProductSlug,
  decimalPriceToMinorUnits,
} from "@/lib/slug";
import {
  buildProductImageUrl,
  getExtensionForImageMime,
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  resolveProductImageUrls,
} from "@/lib/product-images";
import {
  generateBlobKey,
  generateProductImageKey,
  putEncryptedBlob,
  putProductImage,
} from "@/lib/storage";

export const runtime = "nodejs";
const MAX_DIGITAL_UPLOAD_BYTES = 25 * 1024 * 1024;

export async function GET() {
  try {
    const merchant = await getOrCreateDefaultMerchant();
    const products = await db.product.findMany({
      where: { merchantId: merchant.id },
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
      fileName: p.fileName,
      fileSizeBytes: p.fileSizeBytes,
      fileSha256: p.fileSha256,
      stockCount: p.stockCount,
      showInventory: p.showInventory,
      collectShippingAddress: p.collectShippingAddress,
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
    let stockCountRaw: string | number | undefined;
    let showInventory = true;
    let uploadedFile: File | null = null;
    let uploadedImages: File[] = [];
    let e2eeClientEncrypted = false;
    let e2eeEncryptedBlob: File | null = null;
    let e2eeServerShareB64 = "";
    let e2eeFileName = "";
    let e2eeFileSizeBytes = 0;
    let e2eeFileMimeType = "application/octet-stream";
    let e2eeFileSha256 = "";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      type = String(form.get("type") ?? "").toUpperCase();
      title = String(form.get("title") ?? "");
      description = String(form.get("description") ?? "");
      priceDisplay = String(form.get("priceDisplay") ?? "");
      asset = parseSupportedAsset(form.get("asset"), "CKB");
      const suffixField = form.get("slugSuffix");
      customSuffix = suffixField ? String(suffixField) : undefined;
      const stockField = form.get("stockCount");
      stockCountRaw = stockField !== null ? String(stockField) : undefined;
      const showInvField = form.get("showInventory");
      if (showInvField !== null) {
        showInventory = String(showInvField).toLowerCase() !== "false";
      }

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
      stockCountRaw =
        typeof body.stockCount === "number" || typeof body.stockCount === "string"
          ? body.stockCount
          : undefined;
      if (typeof body.showInventory === "boolean") {
        showInventory = body.showInventory;
      }
    }

    if (type !== "DIGITAL" && type !== "PHYSICAL") {
      return NextResponse.json(
        { error: "Product type must be explicitly chosen: DIGITAL or PHYSICAL" },
        { status: 400 }
      );
    }

    const stockCount = Number(stockCountRaw);
    const priceAmount = decimalPriceToMinorUnits(priceDisplay, asset);
    if (uploadedImages.length > MAX_PRODUCT_IMAGES) {
      return NextResponse.json(
        { error: `You can upload at most ${MAX_PRODUCT_IMAGES} product images.` },
        { status: 400 }
      );
    }

    const validatedImages: Array<{ bytes: Buffer; ext: string }> = [];
    for (const img of uploadedImages) {
      const ext = getExtensionForImageMime(img.type);
      if (!ext) {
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
      validatedImages.push({
        bytes: Buffer.from(await img.arrayBuffer()),
        ext,
      });
    }

    const slug = await buildUniqueProductSlug(
      title,
      async (candidate) =>
        Boolean(await db.product.findUnique({ where: { slug: candidate }, select: { id: true } })),
      customSuffix
    );

    const savedImageKeys: string[] = [];
    for (const img of validatedImages) {
      const key = generateProductImageKey(slug, img.ext);
      await putProductImage(key, img.bytes);
      savedImageKeys.push(key);
    }
    const savedImageUrls = savedImageKeys.map(buildProductImageUrl);
    const savedImageKeysJson = JSON.stringify(savedImageKeys);
    const coverImageUrl = savedImageUrls[0] ?? null;

    if (type === "DIGITAL") {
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
            { error: "Zero-Knowledge E2EE upload requires an encryptedBlob" },
            { status: 400 }
          );
        }
        const serverShare = Buffer.from(e2eeServerShareB64, "base64");
        if (serverShare.byteLength !== 32) {
          return NextResponse.json(
            { error: "Zero-Knowledge E2EE upload requires a 32-byte serverShare" },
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
            { error: "Encrypted blob is invalid or truncated" },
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
          { error: !parsed.success ? (parsed.error.issues[0]?.message ?? "Invalid DIGITAL product") : "Invalid DIGITAL product" },
          { status: 400 }
        );
      }

      // For E2EE products, encryptedFek wraps ONLY serverShare (FEK XOR mask).
      // Cartly never receives plaintext, FEK, or linkKey.
      const encryptedFek = wrapFekForStorage(keyMaterialToWrap, masterKey);
      const blobKey = generateBlobKey(slug);
      await putEncryptedBlob(blobKey, encryptedBlob);

      const created = await db.product.create({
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
          fileName: parsed.data.fileName,
          fileSizeBytes: parsed.data.fileSizeBytes,
          fileMimeType: parsed.data.fileMimeType,
          fileSha256: parsed.data.fileSha256,
          stockCount: null,
          showInventory: false,
          collectShippingAddress: false,
        },
      });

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
            stockCount: created.stockCount,
            showInventory: created.showInventory,
            fileName: created.fileName,
            fileSha256: created.fileSha256,
            images: savedImageUrls,
            paymentLink: `${getAppBaseUrl()}/pay/${created.slug}`,
          },
        },
        { status: 201 }
      );
    }

    // PHYSICAL product flow
    const parsed = createProductSchema.safeParse({
      type: "PHYSICAL",
      title,
      description,
      slug,
      priceDisplay,
      priceAmount,
      asset,
      stockCount,
      showInventory,
      collectShippingAddress: true,
    });

    if (!parsed.success || parsed.data.type !== "PHYSICAL") {
      return NextResponse.json(
        { error: !parsed.success ? (parsed.error.issues[0]?.message ?? "Invalid PHYSICAL product") : "Invalid PHYSICAL product" },
        { status: 400 }
      );
    }

    const created = await db.product.create({
      data: {
        merchantId: merchant.id,
        slug: parsed.data.slug,
        type: "PHYSICAL",
        title: parsed.data.title,
        description: parsed.data.description,
        imageUrl: coverImageUrl,
        imageKeys: savedImageKeysJson,
        priceDisplay: parsed.data.priceDisplay,
        priceAmount: parsed.data.priceAmount,
        asset: parsed.data.asset,
        stockCount: parsed.data.stockCount,
        showInventory: parsed.data.showInventory,
        collectShippingAddress: true,
      },
    });

    return NextResponse.json(
      {
        product: {
          id: created.id,
          slug: created.slug,
          type: created.type,
          title: created.title,
          priceDisplay: created.priceDisplay,
          asset: created.asset,
          stockCount: created.stockCount,
          showInventory: created.showInventory,
          images: savedImageUrls,
          paymentLink: `${getAppBaseUrl()}/pay/${created.slug}`,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof Error && err.message === "AUTH_REQUIRED") {
      return NextResponse.json(
        { error: "Sign in to your merchant workspace to create products." },
        { status: 401 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to create product";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
