import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  resolveChannelFundingTxMap,
  resolvePaymentExplorerUrl,
} from "@/lib/fiber/explorer";
import { getActiveMerchant } from "@/lib/merchant-session";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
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
        productType: "DIGITAL",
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

    const channelTxMap = await resolveChannelFundingTxMap();
    const rows = orders.map((o) => ({
      id: o.id,
      productTitle: o.product.title,
      productSlug: o.product.slug,
      productType: o.productType,
      asset: o.asset,
      amountDisplay: o.amountDisplay,
      status: o.status,
      fulfillmentStatus: o.fulfillmentStatus,
      explorerUrl: resolvePaymentExplorerUrl({
        asset: o.asset,
        channelFundingTxHash: o.channelFundingTxHash,
        txMap: channelTxMap,
      }),
      buyerName: isDemo ? "Demo Buyer" : o.buyerName,
      trackingNumber: o.trackingNumber,
      webhookStatus: o.webhookDeliveries[0]?.statusCode ?? null,
      createdAt: o.createdAt.toISOString(),
      paidAt: o.paidAt?.toISOString() ?? null,
    }));

    return NextResponse.json({ orders: rows });
  } catch (err) {
    console.error("GET /api/dashboard/orders failed:", err);
    return NextResponse.json({ error: "Failed to load orders" }, { status: 500 });
  }
}
