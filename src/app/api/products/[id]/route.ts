import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseSupportedAsset, type SupportedAsset } from "@/lib/assets";
import { db } from "@/lib/db";
import { isAuthError, requireAuthenticatedMerchant } from "@/lib/merchant-session";
import {
  buildProductImageUrl,
  detectImageExtensionFromBytes,
  getExtensionForImageMime,
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  parseProductImageKeys,
  resolveProductImageUrls,
} from "@/lib/product-images";
import { decimalPriceToMinorUnits } from "@/lib/slug";
import { checkRateLimit } from "@/lib/rate-limit";
import { deleteProductImage, generateProductImageKey, putProductImage } from "@/lib/storage";

export const runtime = "nodejs";

const patchProductSchema = z.object({
  active: z.boolean().optional(),
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(120).optional(),
  description: z.string().trim().min(2, "Description must be at least 2 characters").max(2000).optional(),
  priceDisplay: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,8})?$/, "Enter a valid positive price")
    .refine((v) => Number(v) > 0, "Price must be greater than 0")
    .optional(),
  asset: z.enum(["CKB", "SUSD", "CUSD", "RUSD"]).optional(),
  e2eeKeyCommitment: z.string().trim().regex(/^[a-f0-9]{64}$/i, "Invalid key commitment").optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const merchant = await requireAuthenticatedMerchant();
    const rl = checkRateLimit({
      namespace: "products:update",
      key: merchant.id,
      limit: 60,
      windowMs: 60 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many product updates. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }
    const existing = await db.product.findFirst({
      where: { id, merchantId: merchant.id },
    });

    if (!existing) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const contentType = req.headers.get("content-type") ?? "";
    const isMultipart = contentType.includes("multipart/form-data");

    let rawFields: Record<string, unknown> = {};
    let uploadedImages: File[] = [];
    let keepImageUrls: string[] | null = null;

    if (isMultipart) {
      const formData = await req.formData();
      const title = formData.get("title");
      const description = formData.get("description");
      const priceDisplay = formData.get("priceDisplay");
      const asset = formData.get("asset");
      const activeRaw = formData.get("active");
      const keepImageUrlsRaw = formData.get("keepImageUrls");

      if (typeof title === "string") rawFields.title = title;
      if (typeof description === "string") rawFields.description = description;
      if (typeof priceDisplay === "string") rawFields.priceDisplay = priceDisplay;
      if (typeof asset === "string" && asset.trim()) {
        rawFields.asset = parseSupportedAsset(asset);
      }
      if (typeof activeRaw === "string") {
        rawFields.active = activeRaw === "true";
      }
      if (typeof keepImageUrlsRaw === "string") {
        try {
          const parsedKeep = JSON.parse(keepImageUrlsRaw) as unknown;
          if (Array.isArray(parsedKeep)) {
            keepImageUrls = parsedKeep.filter(
              (u): u is string => typeof u === "string" && u.trim().length > 0
            );
          }
        } catch {
          return NextResponse.json(
            { error: "Invalid image list payload" },
            { status: 400 }
          );
        }
      }

      uploadedImages = formData
        .getAll("images")
        .filter((item): item is File => item instanceof File && item.size > 0);
    } else {
      rawFields = (await req.json()) as Record<string, unknown>;
    }

    const parsed = patchProductSchema.safeParse(rawFields);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update payload" },
        { status: 400 }
      );
    }

    if (existing.type !== "DIGITAL") {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    const nextAsset = (parsed.data.asset ?? existing.asset) as SupportedAsset;
    const nextPriceDisplay = parsed.data.priceDisplay ?? existing.priceDisplay;
    let nextPriceAmount: string | undefined;
    if (
      parsed.data.priceDisplay !== undefined ||
      parsed.data.asset !== undefined
    ) {
      nextPriceAmount = decimalPriceToMinorUnits(nextPriceDisplay, nextAsset);
    }

    let nextImageKeysJson: string | undefined;
    let nextImageUrl: string | null | undefined;
    let addedImageKeys: string[] = [];
    let removedImageKeys: string[] = [];

    if (keepImageUrls !== null || uploadedImages.length > 0) {
      const existingKeys = parseProductImageKeys(existing.imageKeys);
      const keptKeys =
        keepImageUrls !== null
          ? existingKeys.filter((k) =>
              keepImageUrls!.includes(buildProductImageUrl(k))
            )
          : existingKeys;

      if (keptKeys.length + uploadedImages.length > MAX_PRODUCT_IMAGES) {
        return NextResponse.json(
          {
            error: `You can keep at most ${MAX_PRODUCT_IMAGES} images per product.`,
          },
          { status: 400 }
        );
      }

      // Validate all uploaded images (MIME, size, magic bytes) before writing any to disk
      const validatedImages: Array<{ bytes: Buffer; ext: string }> = [];
      for (const imgFile of uploadedImages) {
        const declaredExt = getExtensionForImageMime(imgFile.type);
        if (!declaredExt) {
          return NextResponse.json(
            {
              error: `Unsupported image format. Use JPG, PNG, WebP, or GIF.`,
            },
            { status: 400 }
          );
        }
        if (imgFile.size > MAX_PRODUCT_IMAGE_BYTES) {
          return NextResponse.json(
            {
              error: `"${imgFile.name}" exceeds the 5 MB per-image limit.`,
            },
            { status: 400 }
          );
        }
        const bytes = Buffer.from(await imgFile.arrayBuffer());
        const detectedExt = detectImageExtensionFromBytes(bytes);
        if (!detectedExt) {
          return NextResponse.json(
            {
              error: `"${imgFile.name}" is not a valid JPG, PNG, WebP, or GIF image.`,
            },
            { status: 400 }
          );
        }
        validatedImages.push({ bytes, ext: detectedExt });
      }

      removedImageKeys = existingKeys.filter((k) => !keptKeys.includes(k));
      for (const img of validatedImages) {
        const key = generateProductImageKey(existing.slug, img.ext);
        await putProductImage(key, img.bytes);
        addedImageKeys.push(key);
      }

      const finalKeys = [...keptKeys, ...addedImageKeys];
      nextImageKeysJson = JSON.stringify(finalKeys);
      nextImageUrl = finalKeys[0] ? buildProductImageUrl(finalKeys[0]) : null;
    }

    let updated;
    try {
      updated = await db.product.update({
        where: { id: existing.id },
        data: {
          active: parsed.data.active,
          title: parsed.data.title,
          description: parsed.data.description,
          priceDisplay: parsed.data.priceDisplay,
          priceAmount: nextPriceAmount,
          asset: parsed.data.asset,
          ...(parsed.data.e2eeKeyCommitment && existing.e2eeClientEncrypted && !existing.e2eeKeyCommitment
            ? { e2eeKeyCommitment: parsed.data.e2eeKeyCommitment.toLowerCase() }
            : {}),
          ...(nextImageKeysJson !== undefined
            ? { imageKeys: nextImageKeysJson, imageUrl: nextImageUrl }
            : {}),
        },
      });
    } catch (updateErr) {
      await Promise.all(addedImageKeys.map((k) => deleteProductImage(k)));
      throw updateErr;
    }

    if (removedImageKeys.length > 0) {
      void Promise.all(removedImageKeys.map((k) => deleteProductImage(k)));
    }

    // Never return internal key material (encryptedFek, encryptedBlobKey) in API responses
    return NextResponse.json({
      product: {
        id: updated.id,
        slug: updated.slug,
        type: updated.type,
        title: updated.title,
        description: updated.description,
        priceDisplay: updated.priceDisplay,
        priceAmount: updated.priceAmount,
        asset: updated.asset,
        active: updated.active,
        e2eeClientEncrypted: updated.e2eeClientEncrypted,
        hasKeyCommitment: Boolean(updated.e2eeKeyCommitment),
        fileName: updated.fileName,
        fileSizeBytes: updated.fileSizeBytes,
        fileSha256: updated.fileSha256,
        images: resolveProductImageUrls(updated.imageKeys, updated.imageUrl),
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (err) {
    if (isAuthError(err)) {
      return NextResponse.json(
        {
          error:
            err.status === 403
              ? err.message
              : "Sign in to your merchant workspace to update products.",
        },
        { status: err.status }
      );
    }
    console.error("PATCH /api/products/[id] failed:", err);
    return NextResponse.json({ error: "Failed to update product" }, { status: 500 });
  }
}
