import { db } from "@/lib/db";
import {
  getInitialOverviewSnapshot,
  type OverviewSnapshot,
  type PaymentRow,
} from "@/lib/dashboard/mock-data";
import { getOrCreateDefaultMerchant } from "@/lib/merchant-session";

/**
 * Loads live Overview and Sales metrics from PostgreSQL.
 * Auto-expires stale PENDING checkouts past expiresAt, and shows only
 * settled (PAID) sales in the sales ledger (`latestPayments`).
 */
export async function getLiveOverviewSnapshot(): Promise<OverviewSnapshot> {
  const fallback = getInitialOverviewSnapshot();
  if (!process.env.DATABASE_URL) return fallback;

  try {
    const merchant = await getOrCreateDefaultMerchant();
    const nowDate = new Date();

    // Auto-expire abandoned checkouts whose invoice window has passed
    await db.order.updateMany({
      where: {
        merchantId: merchant.id,
        status: "PENDING",
        expiresAt: { lt: nowDate },
      },
      data: { status: "EXPIRED" },
    });

    const orders = await db.order.findMany({
      where: { merchantId: merchant.id },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { product: { select: { title: true } } },
    });

    if (orders.length === 0) return fallback;

    const now = nowDate.getTime();
    const ms7d = 7 * 24 * 60 * 60 * 1000;
    const ms30d = 30 * 24 * 60 * 60 * 1000;
    const ms12m = 365 * 24 * 60 * 60 * 1000;

    const buildPeriod = (windowMs: number) => {
      const inWindow = orders.filter(
        (o) => now - o.createdAt.getTime() <= windowMs
      );
      const paid = inWindow.filter((o) => o.status === "PAID");
      const expiredOrFailed = inWindow.filter(
        (o) => o.status === "EXPIRED" || o.status === "FAILED"
      );
      const revenueUsd = paid.reduce(
        (sum, o) => sum + (Number(o.amountDisplay) || 0),
        0
      );
      return {
        ...fallback.periods["30d"],
        checkouts: inWindow.length,
        finished: paid.length + expiredOrFailed.length,
        checkoutsPaid: paid.length,
        paidFirstTry: paid.length,
        refunds: 0,
        expiredOrFailed: expiredOrFailed.length,
        revenueUsd,
      };
    };

    const p7 = buildPeriod(ms7d);
    const p30 = buildPeriod(ms30d);
    const p12 = buildPeriod(ms12m);

    const digitalUnlocks7d = orders.filter(
      (o) =>
        now - o.createdAt.getTime() <= ms7d &&
        o.status === "PAID" &&
        o.productType === "DIGITAL"
    ).length;

    const pendingShipments = orders.filter(
      (o) =>
        o.status === "PAID" &&
        o.productType === "PHYSICAL" &&
        o.fulfillmentStatus === "AWAITING_SHIPMENT"
    ).length;

    // Sales table strictly lists settled PAID sales — never abandoned checkouts
    const paidOrders = orders.filter((o) => o.status === "PAID");
    const latestPayments: PaymentRow[] = paidOrders.slice(0, 50).map((o) => ({
      id: o.id,
      productTitle: o.product.title,
      productType: o.productType,
      asset: o.asset,
      amountDisplay: o.amountDisplay,
      status: o.status,
      fulfillmentStatus: o.fulfillmentStatus,
      paymentHash: o.paymentHash,
      createdAt: (o.paidAt ?? o.createdAt).toISOString(),
    }));

    return {
      ...fallback,
      periods: {
        "7d": p7,
        "30d": p30,
        "12m": p12,
      },
      kpis: {
        revenueUsd: p7.revenueUsd,
        paidPayments: p7.checkoutsPaid,
        digitalUnlocks: digitalUnlocks7d,
        pendingShipments,
      },
      latestPayments,
    };
  } catch {
    return fallback;
  }
}
