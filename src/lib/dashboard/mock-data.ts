import type { Period } from "@/components/ui/primitives";

import type { SupportedAsset } from "@/lib/assets";

export interface AssetTotals {
  CKB: number;
  RUSD: number;
  SUSD?: number;
  CUSD?: number;
}

export interface PeriodSeriesPoint {
  label: string;
  revenueUsd: number;
  ckb: number;
  rusd: number;
  susd?: number;
  cusd?: number;
  created: number;
  paid: number;
}

export interface PeriodStats {
  checkouts: number;
  finished: number;
  checkoutsPaid: number;
  paidFirstTry: number;
  refunds: number;
  expiredOrFailed: number;
  revenueUsd: number;
  revenueByAsset: AssetTotals;
  previousRevenueUsd: number;
  previousCheckoutsPaid: number;
  series: PeriodSeriesPoint[];
  assets?: AssetRevenueRow[];
}

export interface HeatmapDay {
  level: 0 | 1 | 2 | 3 | 4 | 5;
  title: string;
}

export interface HeatmapData {
  total: number;
  weeks: (HeatmapDay | null)[][];
  months: { column: number; label: string }[];
}

export interface AssetRevenueRow {
  asset: SupportedAsset;
  rail: string;
  amount: number;
  amountDisplay: string;
  revenueUsd: number;
  payments: number;
}

export interface PaymentRow {
  id: string;
  productTitle: string;
  productType: "DIGITAL";
  asset: SupportedAsset;
  amountDisplay: string;
  status: "PAID" | "PENDING" | "EXPIRED" | "FAILED";
  fulfillmentStatus: "AWAITING_PAYMENT" | "DELIVERED_CRYPTOGRAPHICALLY";
  paymentHash: string;
  explorerUrl: string;
  buyerName?: string | null;
  buyerEmail?: string | null;
  createdAt: string;
}

export interface PayoutRow {
  id: string;
  recipient: string;
  asset: SupportedAsset;
  amountDisplay: string;
  kind: "Payout" | "Refund" | "Channel close";
  status: "WAITING" | "PROCESSING" | "COMPLETED" | "FAILED";
  paymentHash?: string | null;
  explorerUrl?: string | null;
  feeDisplay?: string | null;
  errorMessage?: string | null;
  executedAt?: string | null;
  createdAt: string;
}

export interface OverviewSnapshot {
  periods: Record<Period, PeriodStats>;
  heatmap: HeatmapData;
  kpis: {
    revenueUsd: number;
    revenueByAsset: AssetTotals;
    paidPayments: number;
    digitalUnlocks: number;
    activeProducts: number;
  };
  assets: AssetRevenueRow[];
  latestPayments: PaymentRow[];
  allOrders?: PaymentRow[];
}

export interface PayoutsSnapshot {
  pending: number;
  completed: number;
  failed: number;
  sentTotalUsd: number;
  sentByAsset: AssetTotals;
  availableByAsset?: AssetTotals;
  defaultRecipient?: string | null;
  savedPayoutWallet?: string | null;
  usingCustomFnn: boolean;
  periods: Record<
    Period,
    {
      totalUsd: number;
      sentByAsset: AssetTotals;
      count: number;
      labels: string[];
      series: { label: string; ckb: number; rusd: number; susd?: number; cusd?: number; count: number }[];
    }
  >;
  rows: PayoutRow[];
}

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

export function formatShortUtcDate(date: Date): string {
  return `${SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function buildDynamicDateLabels(
  period: Period,
  nowDate = new Date()
): string[] {
  const dayMs = 24 * 60 * 60 * 1000;
  const endUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate()
  );

  if (period === "7d") {
    return Array.from({ length: 7 }, (_, i) =>
      formatShortUtcDate(new Date(endUtc - (6 - i) * dayMs))
    );
  }
  if (period === "30d") {
    return Array.from({ length: 6 }, (_, i) =>
      formatShortUtcDate(new Date(endUtc - (5 - i) * 5 * dayMs))
    );
  }
  // 12m -> 6 bi-monthly labels ending on current month
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(
      Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - (5 - i) * 2, 1)
    );
    return SHORT_MONTHS[d.getUTCMonth()];
  });
}

export function buildEmptyHeatmap(nowDate = new Date()): HeatmapData {
  const weeksCount = 52;
  const dayMs = 24 * 60 * 60 * 1000;
  const endUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate()
  );
  const endDow = new Date(endUtc).getUTCDay(); // 0=Sun..6=Sat
  const startUtc = endUtc - ((weeksCount - 1) * 7 + endDow) * dayMs;

  const weeks: (HeatmapDay | null)[][] = [];
  const months: { column: number; label: string }[] = [];
  let lastMonth = -1;

  for (let w = 0; w < weeksCount; w++) {
    const col: (HeatmapDay | null)[] = [];
    const colStart = new Date(startUtc + w * 7 * dayMs);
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
      const cellMs = startUtc + (w * 7 + d) * dayMs;
      if (cellMs > endUtc) {
        col.push(null);
      } else {
        col.push({
          level: 0,
          title: `${formatShortUtcDate(new Date(cellMs))}: 0 paid sales`,
        });
      }
    }
    weeks.push(col);
  }

  return { total: 0, weeks, months };
}

function emptyPeriod(period: Period, nowDate = new Date()): PeriodStats {
  return {
    checkouts: 0,
    finished: 0,
    checkoutsPaid: 0,
    paidFirstTry: 0,
    refunds: 0,
    expiredOrFailed: 0,
    revenueUsd: 0,
    revenueByAsset: { CKB: 0, RUSD: 0 },
    previousRevenueUsd: 0,
    previousCheckoutsPaid: 0,
    series: buildDynamicDateLabels(period, nowDate).map((label) => ({
      label,
      revenueUsd: 0,
      ckb: 0,
      rusd: 0,
      created: 0,
      paid: 0,
    })),
  };
}

export function getInitialOverviewSnapshot(
  nowDate = new Date()
): OverviewSnapshot {
  return {
    periods: {
      "7d": emptyPeriod("7d", nowDate),
      "30d": emptyPeriod("30d", nowDate),
      "12m": emptyPeriod("12m", nowDate),
    },
    heatmap: buildEmptyHeatmap(nowDate),
    kpis: {
      revenueUsd: 0,
      revenueByAsset: { CKB: 0, RUSD: 0 },
      paidPayments: 0,
      digitalUnlocks: 0,
      activeProducts: 0,
    },
    assets: [],
    latestPayments: [],
    allOrders: [],
  };
}

export function getInitialPayoutsSnapshot(
  nowDate = new Date()
): PayoutsSnapshot {
  const mkPeriod = (period: Period) => {
    const labels = buildDynamicDateLabels(period, nowDate);
    return {
      totalUsd: 0,
      sentByAsset: { CKB: 0, RUSD: 0 },
      count: 0,
      labels,
      series: labels.map((label) => ({ label, ckb: 0, rusd: 0, count: 0 })),
    };
  };
  return {
    pending: 0,
    completed: 0,
    failed: 0,
    sentTotalUsd: 0,
    sentByAsset: { CKB: 0, RUSD: 0 },
    usingCustomFnn: false,
    periods: {
      "7d": mkPeriod("7d"),
      "30d": mkPeriod("30d"),
      "12m": mkPeriod("12m"),
    },
    rows: [],
  };
}

export function formatAssetNumber(amount: number): string {
  const isWhole = Math.abs(amount - Math.round(amount)) < 1e-6;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats multi-asset Fiber revenue honestly using native asset tickers
 * (never prefixing CKB totals with a USD `$` sign).
 */
export function formatAssetTotalLines(totals: AssetTotals): string[] {
  const parts: string[] = [];
  if ((totals.SUSD ?? 0) > 0) {
    parts.push(`${formatAssetNumber(totals.SUSD ?? 0)} SUSD`);
  }
  if ((totals.CUSD ?? 0) > 0) {
    parts.push(`${formatAssetNumber(totals.CUSD ?? 0)} CUSD`);
  }
  if (totals.RUSD > 0) {
    parts.push(`${formatAssetNumber(totals.RUSD)} RUSD`);
  }
  if (totals.CKB > 0) {
    parts.push(`${formatAssetNumber(totals.CKB)} CKB`);
  }
  return parts.length > 0 ? parts : ["0 CKB"];
}

export function formatAssetTotals(totals: AssetTotals): string {
  return formatAssetTotalLines(totals).join(" · ");
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function sharePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}
