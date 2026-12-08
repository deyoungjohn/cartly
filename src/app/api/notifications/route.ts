import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActiveMerchant } from "@/lib/merchant-session";

export const dynamic = "force-dynamic";

export interface DashboardNotification {
  id: string;
  kind: "sale" | "shipment" | "stock" | "setup";
  title: string;
  description: string;
  href: string;
  createdAt: string;
}

export async function GET() {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    const notifications: DashboardNotification[] = [];

    if (!isDemo && !merchant.walletAddress) {
      notifications.push({
        id: `setup-wallet-${merchant.id}`,
        kind: "setup",
        title: "Link your payout wallet",
        description: "Add a payout address in Settings before publishing products.",
        href: "/app/settings",
        createdAt: merchant.createdAt.toISOString(),
      });
    }

    const [recentSales, pendingShipments, lowStockProducts] = await Promise.all([
      db.order.findMany({
        where: { merchantId: merchant.id, status: "PAID" },
        orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
        take: 8,
        include: { product: { select: { title: true } } },
      }),
      db.order.findMany({
        where: {
          merchantId: merchant.id,
          status: "PAID",
          productType: "PHYSICAL",
          fulfillmentStatus: "AWAITING_SHIPMENT",
        },
        orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
        take: 5,
        include: { product: { select: { title: true } } },
      }),
      db.product.findMany({
        where: {
          merchantId: merchant.id,
          active: true,
          type: "PHYSICAL",
          stockCount: { lte: 3 },
        },
        orderBy: { updatedAt: "desc" },
        take: 5,
      }),
    ]);

    for (const order of pendingShipments) {
      notifications.push({
        id: `ship-${order.id}`,
        kind: "shipment",
        title: `Shipment needed: ${order.product.title}`,
        description: `${order.buyerName || order.buyerEmail || "Buyer"} paid ${order.amountDisplay} ${order.asset}. Mark shipped once dispatched.`,
        href: "/app/sales",
        createdAt: (order.paidAt ?? order.createdAt).toISOString(),
      });
    }

    for (const product of lowStockProducts) {
      const count = product.stockCount ?? 0;
      notifications.push({
        id: `stock-${product.id}-${count}`,
        kind: "stock",
        title:
          count <= 0
            ? `Out of stock: ${product.title}`
            : `Low stock: ${product.title}`,
        description:
          count <= 0
            ? "0 units remaining. Restock in Products to resume fulfillment."
            : `Only ${count} ${count === 1 ? "unit" : "units"} remaining.`,
        href: "/app/products",
        createdAt: product.updatedAt.toISOString(),
      });
    }

    for (const order of recentSales) {
      const buyer = order.buyerName || order.buyerEmail || "A customer";
      notifications.push({
        id: `sale-${order.id}`,
        kind: "sale",
        title: `New sale · ${order.amountDisplay} ${order.asset}`,
        description: `${buyer} purchased ${order.product.title}`,
        href: `/receipt/${order.id}`,
        createdAt: (order.paidAt ?? order.createdAt).toISOString(),
      });
    }

    notifications.sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );

    return NextResponse.json({
      notifications: notifications.slice(0, 15),
    });
  } catch (err) {
    console.error("[GET /api/notifications] failed:", err);
    return NextResponse.json({ notifications: [] }, { status: 200 });
  }
}
