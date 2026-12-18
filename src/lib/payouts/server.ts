import { isSupportedAsset, type SupportedAsset } from "@/lib/assets";
import type { Period } from "@/components/ui/primitives";
import { db } from "@/lib/db";
import {
  resolveChannelFundingTxMap,
  resolvePaymentExplorerUrl,
  type ChannelFundingTxMap,
} from "@/lib/fiber/explorer";
import {
  formatShortUtcDate,
  getInitialPayoutsSnapshot,
  type AssetTotals,
  type PayoutRow,
  type PayoutsSnapshot,
} from "@/lib/dashboard/mock-data";
import { getActiveMerchant } from "@/lib/merchant-session";
import { decimalPriceToMinorUnits } from "@/lib/slug";

export interface PayoutRecord {
  id: string;
  recipient: string;
  asset: SupportedAsset;
  amountDisplay: string;
  kind: "PAYOUT" | "REFUND" | "CHANNEL_CLOSE";
  status: "WAITING" | "PROCESSING" | "COMPLETED" | "FAILED";
  paymentHash: string | null;
  channelFundingTxHash?: string | null;
  feeDisplay: string | null;
  errorMessage: string | null;
  executedAt: Date | null;
  createdAt: Date;
}

export interface ParsedPayoutInput {
  recipient: string;
  asset: SupportedAsset;
  amountDisplay: string;
  amount: string;
  kind: "PAYOUT" | "REFUND" | "CHANNEL_CLOSE";
}

export type AssetMinorUnitTotals = Record<SupportedAsset, bigint>;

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

export function isFiberInvoice(recipient: string): boolean {
  return /^fib[tbd]1[0-9a-z]{20,}$/i.test(recipient.trim());
}

export function isFiberNodePubkey(recipient: string): boolean {
  return /^(0x)?0[23][0-9a-fA-F]{64}$/.test(recipient.trim());
}

export function isCkbAddress(recipient: string): boolean {
  return /^ck[bt]1[0-9a-z]{30,160}$/i.test(recipient.trim());
}

export function isValidPayoutRecipient(recipient: string): boolean {
  return (
    isFiberInvoice(recipient) ||
    isFiberNodePubkey(recipient) ||
    isCkbAddress(recipient)
  );
}

/**
 * Pure string decimal normalization without IEEE-754 floating-point coercion.
 * Preserves up to 8 fractional digits and pads short values to at least 2
 * fractional digits for display (e.g. "5" -> "5.00", "0.005" -> "0.005").
 */
export function normalizePayoutDecimalString(raw: string): string {
  const trimmed = raw.trim();
  const [rawInt, rawFrac = ""] = trimmed.split(".");
  const intPart = rawInt.replace(/^0+(?=\d)/, "") || "0";
  const strippedFrac = rawFrac.replace(/0+$/, "");
  if (strippedFrac.length >= 2) {
    return `${intPart}.${strippedFrac}`;
  }
  return `${intPart}.${strippedFrac.padEnd(2, "0")}`;
}

export function parsePayoutCsvLines(rawCsv: string): {
  items: ParsedPayoutInput[];
  error?: string;
} {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { items: [], error: "Enter at least one payout line." };
  }
  if (lines.length > 25) {
    return { items: [], error: "Maximum 25 payout rows per batch." };
  }

  const items: ParsedPayoutInput[] = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(",").map((p) => p.trim());
    if (parts.length !== 3) {
      return {
        items: [],
        error: `Line ${i + 1}: expected recipient,asset,amount`,
      };
    }
    const [recipient, rawAsset, rawAmount] = parts;
    if (!isValidPayoutRecipient(recipient)) {
      return {
        items: [],
        error: `Line ${i + 1}: recipient must be a Fiber invoice (fibt1…), Fiber pubkey (02…/03…), or CKB address (ckt1…)`,
      };
    }
    const asset = rawAsset.toUpperCase();
    if (!isSupportedAsset(asset)) {
      return {
        items: [],
        error: `Line ${i + 1}: asset must be CKB, SUSD, CUSD, or RUSD`,
      };
    }
    if (!/^\d{1,12}(?:\.\d{1,8})?$/.test(rawAmount)) {
      return { items: [], error: `Line ${i + 1}: invalid positive amount` };
    }

    const amountDisplay = normalizePayoutDecimalString(rawAmount);
    let amount: string;
    try {
      amount = decimalPriceToMinorUnits(amountDisplay, asset);
      if (BigInt(amount) <= BigInt(0)) {
        return { items: [], error: `Line ${i + 1}: amount must be greater than zero` };
      }
    } catch {
      return { items: [], error: `Line ${i + 1}: invalid positive amount` };
    }

    items.push({
      recipient,
      asset,
      amountDisplay,
      amount,
      kind: "PAYOUT",
    });
  }

  return { items };
}

/**
 * Computes exact merchant available balances per asset in integer minor units
 * (`BigInt`): total PAID order minor units minus all non-FAILED payouts
 * (WAITING, PROCESSING, COMPLETED). Optionally excludes a single payout ID
 * when validating that payout during execution.
 */
export async function getAvailableBalancesMinorUnits(
  merchantId: string,
  excludePayoutId?: string,
  client: Pick<typeof db, "order" | "payout"> = db
): Promise<AssetMinorUnitTotals> {
  const [paidOrders, committedPayouts] = await Promise.all([
    client.order.findMany({
      where: { merchantId, status: "PAID" },
      select: { asset: true, amount: true },
    }),
    client.payout.findMany({
      where: {
        merchantId,
        status: { in: ["WAITING", "PROCESSING", "COMPLETED"] },
        ...(excludePayoutId ? { id: { not: excludePayoutId } } : {}),
      },
      select: { asset: true, amount: true },
    }),
  ]);

  const earned: AssetMinorUnitTotals = {
    CKB: BigInt(0),
    RUSD: BigInt(0),
    SUSD: BigInt(0),
    CUSD: BigInt(0),
  };
  for (const order of paidOrders) {
    if (isSupportedAsset(order.asset)) {
      try {
        earned[order.asset] += BigInt(order.amount);
      } catch {
        // Ignore malformed legacy rows
      }
    }
  }

  const committed: AssetMinorUnitTotals = {
    CKB: BigInt(0),
    RUSD: BigInt(0),
    SUSD: BigInt(0),
    CUSD: BigInt(0),
  };
  for (const payout of committedPayouts) {
    if (isSupportedAsset(payout.asset)) {
      try {
        committed[payout.asset] += BigInt(payout.amount);
      } catch {
        // Ignore malformed legacy rows
      }
    }
  }

  return {
    CKB: earned.CKB - committed.CKB,
    RUSD: earned.RUSD - committed.RUSD,
    SUSD: earned.SUSD - committed.SUSD,
    CUSD: earned.CUSD - committed.CUSD,
  };
}

function mapKind(kind: PayoutRecord["kind"]): PayoutRow["kind"] {
  if (kind === "REFUND") return "Refund";
  if (kind === "CHANNEL_CLOSE") return "Channel close";
  return "Payout";
}

function buildPayoutPeriodSeries(
  period: Period,
  completed: PayoutRecord[],
  nowDate: Date
) {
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

  return buckets.map((b) => {
    let ckb = 0;
    let rusd = 0;
    let susd = 0;
    let cusd = 0;
    let count = 0;
    for (const p of completed) {
      const ts = (p.executedAt ?? p.createdAt).getTime();
      if (ts >= b.start && ts < b.end) {
        count += 1;
        const amt = Number(p.amountDisplay) || 0;
        if (p.asset === "CKB") ckb += amt;
        else if (p.asset === "SUSD") susd += amt;
        else if (p.asset === "CUSD") cusd += amt;
        else rusd += amt;
      }
    }
    return { label: b.label, ckb, rusd, susd, cusd, count };
  });
}

export function buildPayoutsSnapshotFromRecords(
  records: PayoutRecord[],
  usingCustomFnn = false,
  nowDate = new Date(),
  channelTxMap?: ChannelFundingTxMap
): PayoutsSnapshot {
  const fallback = getInitialPayoutsSnapshot(nowDate);
  if (records.length === 0) {
    return { ...fallback, usingCustomFnn };
  }

  const now = nowDate.getTime();
  const completed = records.filter((r) => r.status === "COMPLETED");
  const pending = records.filter(
    (r) => r.status === "WAITING" || r.status === "PROCESSING"
  ).length;
  const failed = records.filter((r) => r.status === "FAILED").length;

  const sentByAsset: AssetTotals = { CKB: 0, RUSD: 0 };
  for (const r of completed) {
    const amt = Number(r.amountDisplay) || 0;
    if (r.asset === "RUSD") sentByAsset.RUSD += amt;
    else if (r.asset === "SUSD") sentByAsset.SUSD = (sentByAsset.SUSD ?? 0) + amt;
    else if (r.asset === "CUSD") sentByAsset.CUSD = (sentByAsset.CUSD ?? 0) + amt;
    else sentByAsset.CKB += amt;
  }

  const buildPeriod = (period: Period, windowMs: number) => {
    const inWin = completed.filter(
      (r) => now - (r.executedAt ?? r.createdAt).getTime() <= windowMs
    );
    const periodAssets: AssetTotals = { CKB: 0, RUSD: 0 };
    for (const r of inWin) {
      const amt = Number(r.amountDisplay) || 0;
      if (r.asset === "RUSD") periodAssets.RUSD += amt;
      else if (r.asset === "SUSD") periodAssets.SUSD = (periodAssets.SUSD ?? 0) + amt;
      else if (r.asset === "CUSD") periodAssets.CUSD = (periodAssets.CUSD ?? 0) + amt;
      else periodAssets.CKB += amt;
    }
    const series = buildPayoutPeriodSeries(period, completed, nowDate);
    return {
      totalUsd:
        periodAssets.RUSD +
        periodAssets.CKB +
        (periodAssets.SUSD ?? 0) +
        (periodAssets.CUSD ?? 0),
      sentByAsset: periodAssets,
      count: inWin.length,
      labels: series.map((s) => s.label),
      series,
    };
  };

  const rows: PayoutRow[] = records.slice(0, 100).map((r) => ({
    id: r.id,
    recipient: r.recipient,
    asset: r.asset,
    amountDisplay: r.amountDisplay,
    kind: mapKind(r.kind),
    status: r.status,
    paymentHash: r.paymentHash,
    explorerUrl:
      r.status === "COMPLETED"
        ? resolvePaymentExplorerUrl({
            asset: r.asset,
            channelFundingTxHash: r.channelFundingTxHash,
            txMap: channelTxMap,
          })
        : null,
    feeDisplay: r.feeDisplay,
    errorMessage: r.errorMessage,
    executedAt: r.executedAt ? r.executedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  }));

  return {
    pending,
    completed: completed.length,
    failed,
    sentTotalUsd:
      sentByAsset.RUSD +
      sentByAsset.CKB +
      (sentByAsset.SUSD ?? 0) +
      (sentByAsset.CUSD ?? 0),
    sentByAsset,
    usingCustomFnn,
    periods: {
      "7d": buildPeriod("7d", 7 * DAY_MS),
      "30d": buildPeriod("30d", 30 * DAY_MS),
      "12m": buildPeriod("12m", 365 * DAY_MS),
    },
    rows,
  };
}

export async function getLivePayoutsSnapshot(): Promise<PayoutsSnapshot> {
  const nowDate = new Date();
  const fallback = getInitialPayoutsSnapshot(nowDate);
  if (!process.env.DATABASE_URL) return fallback;

  try {
    const { merchant, isDemo } = await getActiveMerchant();
    const [records, paidOrders] = await Promise.all([
      db.payout.findMany({
        where: { merchantId: merchant.id },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      db.order.findMany({
        where: { merchantId: merchant.id, status: "PAID" },
        select: { asset: true, amountDisplay: true },
      }),
    ]);

    const earned: AssetTotals = { CKB: 0, RUSD: 0, SUSD: 0, CUSD: 0 };
    for (const o of paidOrders) {
      const amt = Number(o.amountDisplay) || 0;
      if (o.asset === "SUSD") earned.SUSD = (earned.SUSD ?? 0) + amt;
      else if (o.asset === "CUSD") earned.CUSD = (earned.CUSD ?? 0) + amt;
      else if (o.asset === "RUSD") earned.RUSD += amt;
      else earned.CKB += amt;
    }

    const committed: AssetTotals = { CKB: 0, RUSD: 0, SUSD: 0, CUSD: 0 };
    for (const r of records) {
      if (r.status === "FAILED") continue;
      const amt = Number(r.amountDisplay) || 0;
      if (r.asset === "SUSD") committed.SUSD = (committed.SUSD ?? 0) + amt;
      else if (r.asset === "CUSD") committed.CUSD = (committed.CUSD ?? 0) + amt;
      else if (r.asset === "RUSD") committed.RUSD += amt;
      else committed.CKB += amt;
    }

    const round8 = (n: number) => Math.max(0, Math.round(n * 1e8) / 1e8);
    const availableByAsset: AssetTotals = {
      CKB: round8(earned.CKB - committed.CKB),
      SUSD: round8((earned.SUSD ?? 0) - (committed.SUSD ?? 0)),
      CUSD: round8((earned.CUSD ?? 0) - (committed.CUSD ?? 0)),
      RUSD: round8(earned.RUSD - committed.RUSD),
    };

    const channelTxMap = await resolveChannelFundingTxMap();
    const base = buildPayoutsSnapshotFromRecords(
      records,
      !isDemo && Boolean(merchant.customFnnRpcUrl),
      nowDate,
      channelTxMap
    );
    return {
      ...base,
      availableByAsset,
      defaultRecipient: isDemo ? null : merchant.fiberNodePubkey ?? null,
      savedPayoutWallet:
        !isDemo && merchant.walletAddress && isCkbAddress(merchant.walletAddress)
          ? merchant.walletAddress
          : null,
    };
  } catch {
    return fallback;
  }
}
