import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuthenticatedMerchant } from "@/lib/merchant-session";

export const runtime = "nodejs";

const patchProductSchema = z.object({
  active: z.boolean().optional(),
  stockCount: z.number().int().min(0).optional(),
  showInventory: z.boolean().optional(),
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().min(2).max(2000).optional(),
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

    const body = await req.json();
    const parsed = patchProductSchema.safeParse(body);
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

    const updated = await db.product.update({
      where: { id: existing.id },
      data: {
        active: parsed.data.active,
        stockCount: parsed.data.stockCount,
        showInventory: parsed.data.showInventory,
        title: parsed.data.title,
        description: parsed.data.description,
      },
    });

    return NextResponse.json({ product: updated });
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
