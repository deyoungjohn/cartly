import type { Period } from "@/components/ui/primitives";

export interface PeriodStats {
  checkouts: number;
  finished: number;
  checkoutsPaid: number;
  paidFirstTry: number;
  refunds: number;
  expiredOrFailed: number;
  revenueUsd: number;
  previousRevenueUsd: number;
  previousCheckoutsPaid: number;
  series: { label: string; revenueUsd: number; created: number; paid: number }[];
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
  asset: string;
  rail: string;
  revenueUsd: number;
  payments: number;
}

export interface PaymentRow {
  id: string;
  productTitle: string;
  productType: "DIGITAL" | "PHYSICAL";
  asset: "RUSD" | "CKB";
  amountDisplay: string;
  status: "PAID" | "PENDING" | "EXPIRED" | "FAILED";
  fulfillmentStatus:
    | "AWAITING_PAYMENT"
    | "DELIVERED_CRYPTOGRAPHICALLY"
    | "AWAITING_SHIPMENT"
    | "SHIPPED";
  paymentHash: string;
  createdAt: string;
}

export interface PayoutRow {
  id: string;
  recipient: string;
  asset: "RUSD" | "CKB";
  amountDisplay: string;
  kind: "Payout" | "Refund" | "Channel close";
  status: "WAITING" | "COMPLETED" | "FAILED";
  createdAt: string;
}

export interface OverviewSnapshot {
  periods: Record<Period, PeriodStats>;
  heatmap: HeatmapData;
  kpis: {
    revenueUsd: number;
    paidPayments: number;
    digitalUnlocks: number;
    pendingShipments: number;
  };
  assets: AssetRevenueRow[];
  latestPayments: PaymentRow[];
}

export interface PayoutsSnapshot {
  pending: number;
  completed: number;
  failed: number;
  sentTotalUsd: number;
  periods: Record<
    Period,
    { totalUsd: number; count: number; labels: string[] }
  >;
  rows: PayoutRow[];
}

const DEFAULT_DATES = ["Nov 6", "Nov 11", "Nov 17", "Nov 23", "Nov 29", "Dec 5"];

function buildEmptyHeatmap(): HeatmapData {
  const weeksCount = 52;
  const weeks: HeatmapDay[][] = [];
  for (let w = 0; w < weeksCount; w++) {
    const col: HeatmapDay[] = [];
    for (let d = 0; d < 7; d++) {
      col.push({ level: 0, title: "0 paid payments" });
    }
    weeks.push(col);
  }
  const monthNames = [
    "Dec",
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
  ];
  const months = monthNames.map((label, i) => ({
    column: Math.min(weeksCount - 2, Math.round((i * weeksCount) / 12)),
    label,
  }));
  return { total: 0, weeks, months };
}

function emptyPeriod(): PeriodStats {
  return {
    checkouts: 0,
    finished: 0,
    checkoutsPaid: 0,
    paidFirstTry: 0,
    refunds: 0,
    expiredOrFailed: 0,
    revenueUsd: 0,
    previousRevenueUsd: 0,
    previousCheckoutsPaid: 0,
    series: DEFAULT_DATES.map((label) => ({
      label,
      revenueUsd: 0,
      created: 0,
      paid: 0,
    })),
  };
}

export function getInitialOverviewSnapshot(): OverviewSnapshot {
  return {
    periods: {
      "7d": emptyPeriod(),
      "30d": emptyPeriod(),
      "12m": emptyPeriod(),
    },
    heatmap: buildEmptyHeatmap(),
    kpis: {
      revenueUsd: 0,
      paidPayments: 0,
      digitalUnlocks: 0,
      pendingShipments: 0,
    },
    assets: [],
    latestPayments: [],
  };
}

export function getInitialPayoutsSnapshot(): PayoutsSnapshot {
  return {
    pending: 0,
    completed: 0,
    failed: 0,
    sentTotalUsd: 0,
    periods: {
      "7d": { totalUsd: 0, count: 0, labels: DEFAULT_DATES },
      "30d": { totalUsd: 0, count: 0, labels: DEFAULT_DATES },
      "12m": { totalUsd: 0, count: 0, labels: DEFAULT_DATES },
    },
    rows: [],
  };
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
