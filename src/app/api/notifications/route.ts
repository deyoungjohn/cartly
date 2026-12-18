import { NextRequest, NextResponse } from "next/server";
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

export async function GET(request: NextRequest) {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    const { searchParams } = new URL(request.url);
    const all = searchParams.get("limit") === "all";

    const prefs = {
      webNotifySales: merchant.webNotifySales,
      webNotifyShipments: merchant.webNotifyShipments,
      webNotifyStock: merchant.webNotifyStock,
      webNotifyAccount: merchant.webNotifyAccount,
    };

    const notifications: DashboardNotification[] = [];

    if (prefs.webNotifyAccount && !isDemo && !merchant.walletAddress) {
      notifications.push({
        id: `setup-wallet-${merchant.id}`,
        kind: "setup",
        title: "Link your payout wallet",
        description: "Add a payout address in Settings before publishing products.",
        href: "/app/settings",
        createdAt: merchant.createdAt.toISOString(),
      });
    }

    const recentSales = prefs.webNotifySales
      ? await db.order.findMany({
          where: { merchantId: merchant.id, status: "PAID", productType: "DIGITAL" },
          orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
          take: all ? 80 : 8,
          include: { product: { select: { title: true } } },
        })
      : [];

    for (const order of recentSales) {
      const buyer = isDemo ? "Demo buyer" : (order.buyerName || order.buyerEmail || "A customer");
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

    const sliced = all ? notifications : notifications.slice(0, 8);

    return NextResponse.json({
      notifications: sliced,
      totalCount: notifications.length,
      preferences: prefs,
    });
  } catch (err) {
    console.error("[GET /api/notifications] failed:", err);
    return NextResponse.json(
      { notifications: [], totalCount: 0 },
      { status: 200 },
    );
  }
}
