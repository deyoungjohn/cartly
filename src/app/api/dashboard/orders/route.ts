import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateDefaultMerchant } from "@/lib/merchant-session";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const merchant = await getOrCreateDefaultMerchant();
    const includeUnpaid =
      new URL(request.url).searchParams.get("includeUnpaid") === "1";

    await db.order.updateMany({
      where: {
        merchantId: merchant.id,
        status: "PENDING",
        expiresAt: { lt: new Date() },
      },
      data: { status: "EXPIRED" },
    });

    const orders = await db.order.findMany({
      where: {
        merchantId: merchant.id,
        ...(includeUnpaid ? {} : { status: "PAID" }),
      },
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
      take: 50,
      include: {
        product: { select: { title: true, slug: true, type: true } },
        webhookDeliveries: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    const rows = orders.map((o) => ({
      id: o.id,
      productTitle: o.product.title,
      productSlug: o.product.slug,
      productType: o.productType,
      asset: o.asset,
      amountDisplay: o.amountDisplay,
      status: o.status,
      fulfillmentStatus: o.fulfillmentStatus,
      paymentHash: o.paymentHash,
      buyerName: o.buyerName,
      trackingNumber: o.trackingNumber,
      webhookStatus: o.webhookDeliveries[0]?.statusCode ?? null,
      createdAt: o.createdAt.toISOString(),
      paidAt: o.paidAt?.toISOString() ?? null,
    }));

    return NextResponse.json({ orders: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load orders";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
