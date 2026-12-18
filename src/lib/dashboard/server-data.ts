import { ASSET_SPECS, type SupportedAsset } from "@/lib/assets";
import { db } from "@/lib/db";
import {
  resolveChannelFundingTxMap,
  resolvePaymentExplorerUrl,
  type ChannelFundingTxMap,
} from "@/lib/fiber/explorer";
import {
  formatAssetNumber,
  formatShortUtcDate,
  getInitialOverviewSnapshot,
  type AssetRevenueRow,
  type AssetTotals,
  type HeatmapData,
  type HeatmapDay,
  type OverviewSnapshot,
  type PaymentRow,
  type PeriodSeriesPoint,
  type PeriodStats,
} from "@/lib/dashboard/mock-data";
import type { Period } from "@/components/ui/primitives";
import { getActiveMerchant } from "@/lib/merchant-session";

export interface DashboardOrderRecord {
  id: string;
  product: { title: string };
  productType: "DIGITAL" | "PHYSICAL";
  asset: SupportedAsset;
  amountDisplay: string;
  status: "PAID" | "PENDING" | "EXPIRED" | "FAILED";
  fulfillmentStatus:
    | "AWAITING_PAYMENT"
    | "DELIVERED_CRYPTOGRAPHICALLY"
    | "AWAITING_SHIPMENT"
    | "SHIPPED";
  paymentHash: string;
  channelFundingTxHash?: string | null;
  buyerName?: string | null;
  buyerEmail?: string | null;
  createdAt: Date;
  paidAt: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function utcDayKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function heatLevelFromCount(count: number): 0 | 1 | 2 | 3 | 4 | 5 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  if (count <= 7) return 4;
  return 5;
}

function buildHeatmapFromOrders(
  paidOrders: DashboardOrderRecord[],
  nowDate: Date
): HeatmapData {
  const weeksCount = 52;
  const endUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate()
  );
  const endDow = new Date(endUtc).getUTCDay();
  const startUtc = endUtc - ((weeksCount - 1) * 7 + endDow) * DAY_MS;

  const countsByDay = new Map<string, number>();
  let total = 0;

  for (const order of paidOrders) {
    const ts = (order.paidAt ?? order.createdAt).getTime();
    if (ts >= startUtc && ts <= endUtc + DAY_MS - 1) {
      const key = utcDayKey(new Date(ts));
      countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
      total += 1;
    }
  }

  const weeks: (HeatmapDay | null)[][] = [];
  const months: { column: number; label: string }[] = [];
  let lastMonth = -1;

  for (let w = 0; w < weeksCount; w++) {
    const col: (HeatmapDay | null)[] = [];
    const colStart = new Date(startUtc + w * 7 * DAY_MS);
    const colMonth = colStart.getUTCMonth();
    if (colMonth !== lastMonth) {
      const prev = months[months.length - 1];
      if (prev && w - prev.column < 3) {
        if (prev.column === 0) {
          months[months.length - 1] = { column: w, label: SHORT_MONTHS[colMonth] };
        }
      } else {
        months.push({ column: w, label: SHORT_MONTHS[colMonth] });
      }
      lastMonth = colMonth;
    }

    for (let d = 0; d < 7; d++) {
      const cellMs = startUtc + (w * 7 + d) * DAY_MS;
      if (cellMs > endUtc) {
        col.push(null);
      } else {
        const cellDate = new Date(cellMs);
        const count = countsByDay.get(utcDayKey(cellDate)) ?? 0;
        col.push({
          level: heatLevelFromCount(count),
          title: `${formatShortUtcDate(cellDate)}: ${count} paid ${count === 1 ? "sale" : "sales"}`,
        });
      }
    }
    weeks.push(col);
  }

  return { total, weeks, months };
}

function buildPeriodSeries(
  period: Period,
  orders: DashboardOrderRecord[],
  nowDate: Date
): PeriodSeriesPoint[] {
  const endDayStartUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate()
  );
  const endExclusiveUtc = endDayStartUtc + DAY_MS;

  const buckets: { start: number; end: number; label: string }[] = [];

  if (period === "7d") {
    for (let i = 0; i < 7; i++) {
      const start = endDayStartUtc - (6 - i) * DAY_MS;
      buckets.push({
        start,
        end: start + DAY_MS,
        label: formatShortUtcDate(new Date(start)),
      });
    }
  } else if (period === "30d") {
    for (let i = 0; i < 6; i++) {
      const start = endExclusiveUtc - (6 - i) * 5 * DAY_MS;
      const end = start + 5 * DAY_MS;
      buckets.push({
        start,
        end,
        label: formatShortUtcDate(new Date(end - DAY_MS)),
      });
    }
  } else {
    // 12m -> 6 bi-monthly buckets ending with the current month
    for (let i = 0; i < 6; i++) {
      const endMonthStart = Date.UTC(
        nowDate.getUTCFullYear(),
        nowDate.getUTCMonth() - (5 - i) * 2 + 1,
        1
      );
      const startMonthStart = Date.UTC(
        nowDate.getUTCFullYear(),
        nowDate.getUTCMonth() - (5 - i) * 2 - 1,
        1
      );
      const labelDate = new Date(
        Date.UTC(
          nowDate.getUTCFullYear(),
          nowDate.getUTCMonth() - (5 - i) * 2,
          1
        )
      );
      buckets.push({
        start: startMonthStart,
        end: i === 5 ? endExclusiveUtc : endMonthStart,
        label: SHORT_MONTHS[labelDate.getUTCMonth()],
      });
    }
  }

  return buckets.map((bucket) => {
    let ckb = 0;
    let rusd = 0;
    let susd = 0;
    let cusd = 0;
    let created = 0;
    let paid = 0;

    for (const order of orders) {
      const createdMs = order.createdAt.getTime();
      if (createdMs >= bucket.start && createdMs < bucket.end) {
        created += 1;
      }
      if (order.status === "PAID") {
        const settledMs = (order.paidAt ?? order.createdAt).getTime();
        if (settledMs >= bucket.start && settledMs < bucket.end) {
          paid += 1;
          const amount = Number(order.amountDisplay) || 0;
          if (order.asset === "RUSD") {
            rusd += amount;
          } else if (order.asset === "SUSD") {
            susd += amount;
          } else if (order.asset === "CUSD") {
            cusd += amount;
          } else {
            ckb += amount;
          }
        }
      }
    }

    return {
      label: bucket.label,
      revenueUsd: rusd + ckb + susd + cusd,
      ckb,
      rusd,
      susd,
      cusd,
      created,
      paid,
    };
  });
}

function buildAssetBreakdown(
  paidOrders30d: DashboardOrderRecord[]
): AssetRevenueRow[] {
  const byAsset = new Map<SupportedAsset, { amount: number; payments: number }>();

  for (const order of paidOrders30d) {
    const current = byAsset.get(order.asset) ?? { amount: 0, payments: 0 };
    current.amount += Number(order.amountDisplay) || 0;
    current.payments += 1;
    byAsset.set(order.asset, current);
  }

  const rows: AssetRevenueRow[] = [];
  for (const [asset, stats] of byAsset.entries()) {
    rows.push({
      asset,
      rail: ASSET_SPECS[asset]?.railLabel ?? "Fiber xUDT stablecoin",
      amount: stats.amount,
      amountDisplay: `${formatAssetNumber(stats.amount)} ${asset}`,
      revenueUsd: stats.amount,
      payments: stats.payments,
    });
  }

  return rows.sort((a, b) => b.payments - a.payments || b.amount - a.amount);
}

/**
 * Pure aggregation helper that builds the full live OverviewSnapshot from
 * merchant orders (used by both the server loader and unit tests).
 */
export function buildOverviewSnapshotFromOrders(
  orders: DashboardOrderRecord[],
  nowDate = new Date(),
  channelTxMap?: ChannelFundingTxMap,
  activeProducts = 0
): OverviewSnapshot {
  const fallback = getInitialOverviewSnapshot(nowDate);
  if (orders.length === 0) {
    return { ...fallback, kpis: { ...fallback.kpis, activeProducts } };
  }

  const now = nowDate.getTime();
  const ms7d = 7 * DAY_MS;
  const ms30d = 30 * DAY_MS;
  const ms12m = 365 * DAY_MS;

  const buildPeriod = (period: Period, windowMs: number): PeriodStats => {
    const inWindow = orders.filter(
      (o) => now - o.createdAt.getTime() <= windowMs
    );
    const paid = inWindow.filter((o) => o.status === "PAID");
    const expiredOrFailed = inWindow.filter(
      (o) => o.status === "EXPIRED" || o.status === "FAILED"
    );

    const revenueByAsset: AssetTotals = { CKB: 0, RUSD: 0 };
    for (const order of paid) {
      const amt = Number(order.amountDisplay) || 0;
      if (order.asset === "RUSD") {
        revenueByAsset.RUSD += amt;
      } else if (order.asset === "SUSD") {
        revenueByAsset.SUSD = (revenueByAsset.SUSD ?? 0) + amt;
      } else if (order.asset === "CUSD") {
        revenueByAsset.CUSD = (revenueByAsset.CUSD ?? 0) + amt;
      } else {
        revenueByAsset.CKB += amt;
      }
    }

    return {
      checkouts: inWindow.length,
      finished: paid.length + expiredOrFailed.length,
      checkoutsPaid: paid.length,
      paidFirstTry: paid.length,
      refunds: 0,
      expiredOrFailed: expiredOrFailed.length,
      revenueUsd: revenueByAsset.RUSD + revenueByAsset.CKB + (revenueByAsset.SUSD ?? 0) + (revenueByAsset.CUSD ?? 0),
      revenueByAsset,
      previousRevenueUsd: 0,
      previousCheckoutsPaid: 0,
      series: buildPeriodSeries(period, orders, nowDate),
      assets: buildAssetBreakdown(paid),
    };
  };

  const p7 = buildPeriod("7d", ms7d);
  const p30 = buildPeriod("30d", ms30d);
  const p12 = buildPeriod("12m", ms12m);

  const paidOrders = orders.filter((o) => o.status === "PAID");
  const paidOrders30d = paidOrders.filter(
    (o) => now - (o.paidAt ?? o.createdAt).getTime() <= ms30d
  );

  const digitalUnlocks7d = paidOrders.filter(
    (o) =>
      now - (o.paidAt ?? o.createdAt).getTime() <= ms7d &&
      o.productType === "DIGITAL"
  ).length;

  const toPaymentRow = (o: DashboardOrderRecord): PaymentRow => ({
    id: o.id,
    productTitle: o.product.title,
    productType: "DIGITAL",
    asset: o.asset,
    amountDisplay: o.amountDisplay,
    status: o.status,
    fulfillmentStatus:
      o.status === "PAID" ? "DELIVERED_CRYPTOGRAPHICALLY" : "AWAITING_PAYMENT",
    paymentHash: o.paymentHash,
    explorerUrl: resolvePaymentExplorerUrl({
      asset: o.asset,
      channelFundingTxHash: o.channelFundingTxHash,
      txMap: channelTxMap,
    }),
    buyerName: o.buyerName ?? null,
    buyerEmail: o.buyerEmail ?? null,
    createdAt: (o.paidAt ?? o.createdAt).toISOString(),
  });

  const latestPayments: PaymentRow[] = paidOrders.slice(0, 50).map(toPaymentRow);
  const allOrders: PaymentRow[] = orders.slice(0, 100).map(toPaymentRow);

  return {
    periods: {
      "7d": p7,
      "30d": p30,
      "12m": p12,
    },
    heatmap: buildHeatmapFromOrders(paidOrders, nowDate),
    kpis: {
      revenueUsd: p7.revenueUsd,
      revenueByAsset: p7.revenueByAsset,
      paidPayments: p7.checkoutsPaid,
      digitalUnlocks: digitalUnlocks7d,
      activeProducts,
    },
    assets: buildAssetBreakdown(paidOrders30d),
    latestPayments,
    allOrders,
  };
}

/**
 * Loads live Overview and Sales metrics from PostgreSQL.
 * Auto-expires stale PENDING checkouts past expiresAt, and shows only
 * settled (PAID) sales in the sales ledger (`latestPayments`).
 */
export async function getLiveOverviewSnapshot(): Promise<OverviewSnapshot> {
  const nowDate = new Date();
  const fallback = getInitialOverviewSnapshot(nowDate);
  if (!process.env.DATABASE_URL) return fallback;

  try {
    const { merchant, isDemo } = await getActiveMerchant();

    // Auto-expire abandoned checkouts whose invoice window has passed
    await db.order.updateMany({
      where: {
        merchantId: merchant.id,
        status: "PENDING",
        expiresAt: { lt: nowDate },
      },
      data: { status: "EXPIRED" },
    });

    const [orders, activeProducts] = await Promise.all([
      db.order.findMany({
        where: { merchantId: merchant.id, productType: "DIGITAL" },
        orderBy: { createdAt: "desc" },
        take: 500,
        include: { product: { select: { title: true } } },
      }),
      db.product.count({
        where: { merchantId: merchant.id, type: "DIGITAL", active: true },
      }),
    ]);

    const channelTxMap = await resolveChannelFundingTxMap();
    const sanitizedOrders = isDemo
      ? orders.map((o) => ({
          ...o,
          buyerName: o.buyerName ? "Demo Buyer" : null,
          buyerEmail: null,
        }))
      : orders;
    return buildOverviewSnapshotFromOrders(sanitizedOrders, nowDate, channelTxMap, activeProducts);
  } catch {
    return fallback;
  }
}
