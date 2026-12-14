import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseSupportedAsset, type SupportedAsset } from "@/lib/assets";
import { db } from "@/lib/db";
import { requireAuthenticatedMerchant } from "@/lib/merchant-session";
import {
  buildProductImageUrl,
  getExtensionForImageMime,
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  parseProductImageKeys,
  resolveProductImageUrls,
} from "@/lib/product-images";
import { decimalPriceToMinorUnits } from "@/lib/slug";
import { generateProductImageKey, putProductImage } from "@/lib/storage";

export const runtime = "nodejs";

const patchProductSchema = z.object({
  active: z.boolean().optional(),
  stockCount: z.number().int().min(0).optional(),
  showInventory: z.boolean().optional(),
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(120).optional(),
  description: z.string().trim().min(2, "Description must be at least 2 characters").max(2000).optional(),
  priceDisplay: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,8})?$/, "Enter a valid positive price")
    .refine((v) => Number(v) > 0, "Price must be greater than 0")
    .optional(),
  asset: z.enum(["CKB", "SUSD", "CUSD", "RUSD"]).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const merchant = await requireAuthenticatedMerchant();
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
      const stockCountRaw = formData.get("stockCount");
      const showInventoryRaw = formData.get("showInventory");
      const activeRaw = formData.get("active");
      const keepImageUrlsRaw = formData.get("keepImageUrls");

      if (typeof title === "string") rawFields.title = title;
      if (typeof description === "string") rawFields.description = description;
      if (typeof priceDisplay === "string") rawFields.priceDisplay = priceDisplay;
      if (typeof asset === "string" && asset.trim()) {
        rawFields.asset = parseSupportedAsset(asset);
      }
      if (typeof stockCountRaw === "string" && stockCountRaw.trim() !== "") {
        rawFields.stockCount = Number(stockCountRaw);
      }
      if (typeof showInventoryRaw === "string") {
        rawFields.showInventory = showInventoryRaw === "true";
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

    if (
      (parsed.data.stockCount !== undefined ||
        parsed.data.showInventory !== undefined) &&
      existing.type !== "PHYSICAL"
    ) {
      return NextResponse.json(
        { error: "Inventory settings apply only to PHYSICAL products (DIGITAL products are unlimited)" },
        { status: 400 }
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

      const addedKeys: string[] = [];
      for (const imgFile of uploadedImages) {
        const ext = getExtensionForImageMime(imgFile.type);
        if (!ext) {
          return NextResponse.json(
            {
              error: `Unsupported image format (${imgFile.type || "unknown"}). Use JPG, PNG, WebP, or GIF.`,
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
        const key = generateProductImageKey(existing.slug, ext);
        const bytes = Buffer.from(await imgFile.arrayBuffer());
        await putProductImage(key, bytes);
        addedKeys.push(key);
      }

      const finalKeys = [...keptKeys, ...addedKeys];
      nextImageKeysJson = JSON.stringify(finalKeys);
      nextImageUrl = finalKeys[0] ? buildProductImageUrl(finalKeys[0]) : null;
    }

    const updated = await db.product.update({
      where: { id: existing.id },
      data: {
        active: parsed.data.active,
        stockCount: parsed.data.stockCount,
        showInventory: parsed.data.showInventory,
        title: parsed.data.title,
        description: parsed.data.description,
        priceDisplay: parsed.data.priceDisplay,
        priceAmount: nextPriceAmount,
        asset: parsed.data.asset,
        ...(nextImageKeysJson !== undefined
          ? { imageKeys: nextImageKeysJson, imageUrl: nextImageUrl }
          : {}),
      },
    });

    return NextResponse.json({
      product: {
        ...updated,
        images: resolveProductImageUrls(updated.imageKeys, updated.imageUrl),
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === "AUTH_REQUIRED") {
      return NextResponse.json(
        { error: "Sign in to your merchant workspace to update products." },
        { status: 401 }
      );
    }
    console.error("PATCH /api/products/[id] failed:", err);
    return NextResponse.json({ error: "Failed to update product" }, { status: 500 });
  }
}
