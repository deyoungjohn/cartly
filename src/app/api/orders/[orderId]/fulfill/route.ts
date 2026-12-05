import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { sendOrderShippedEmail } from "@/lib/email";
import { getOrCreateDefaultMerchant } from "@/lib/merchant-session";

export const runtime = "nodejs";

const fulfillSchema = z.object({
  trackingNumber: z.string().trim().max(120).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await context.params;
    const merchant = await getOrCreateDefaultMerchant();
    const order = await db.order.findFirst({
      where: { id: orderId, merchantId: merchant.id },
      include: { product: { select: { title: true } } },
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (order.productType !== "PHYSICAL") {
      return NextResponse.json(
        { error: "DIGITAL orders are fulfilled cryptographically on payment" },
        { status: 400 }
      );
    }
    if (order.status !== "PAID") {
      return NextResponse.json(
        { error: "Cannot mark an unpaid order as shipped" },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = fulfillSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid tracking number" },
        { status: 400 }
      );
    }

    const updated = await db.order.update({
      where: { id: order.id },
      data: {
        fulfillmentStatus: "SHIPPED",
        trackingNumber: parsed.data.trackingNumber || null,
        shippedAt: new Date(),
      },
    });

    void sendOrderShippedEmail({
      merchantId: merchant.id,
      merchantName: merchant.name,
      orderId: updated.id,
      productTitle: order.product.title,
      buyerEmail: updated.buyerEmail,
      trackingNumber: updated.trackingNumber,
    });

    return NextResponse.json({ order: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fulfill order";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
