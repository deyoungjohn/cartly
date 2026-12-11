import { createHash } from "node:crypto";
import type { StatementEnvelope } from "./client";

export type { StatementEnvelope };

export type StatementAsset = "CKB" | "SUSD" | "CUSD" | "RUSD";

export interface StatementSaleCsvRow {
  order_id: string;
  date_utc: string;
  product_title: string;
  product_type: string;
  buyer_name: string;
  buyer_email: string;
  asset: StatementAsset;
  amount_minor_units: bigint;
  amount_display: string;
  status: string;
  fulfillment_status: string;
  explorer_url: string;
}

export function sha256Hex0x(value: string | Uint8Array): string {
  return `0x${createHash("sha256").update(value).digest("hex")}`;
}

/**
 * Inclusive UTC date range [fromMs, toMs).
 * Rejects malformed dates or inverted ranges where to < from.
 */
export function parseInclusiveUtcRange(
  from: string,
  to: string,
): { fromMs: number; toMs: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new Error("INVALID_DATE");
  }
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`) + 86_400_000;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) {
    throw new Error("INVALID_DATE_RANGE");
  }
  return { fromMs, toMs };
}

export function baseUnits(value: string): bigint {
  return /^\d+$/.test(value) ? BigInt(value) : 0n;
}

/**
 * Exact BigInt formatting rounded once, half-up, to 2 decimal places.
 * CKB uses 8 decimals (shannons); RUSD uses 6 decimals.
 */
export function formatAssetUnits(value: string | bigint, asset: StatementAsset): string {
  const units = typeof value === "bigint" ? value : baseUnits(value);
  const divisor = asset === "RUSD" ? 10_000n : 1_000_000n;
  const half = divisor / 2n;
  const cents = (units + half) / divisor;
  return `${(cents / 100n).toString()}.${(cents % 100n).toString().padStart(2, "0")} ${asset}`;
}

export function csvEscape(value: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(neutralized)
    ? `"${neutralized.replaceAll('"', '""')}"`
    : neutralized;
}

export function renderSalesCsv(rows: readonly StatementSaleCsvRow[]): string {
  const header = [
    "order_id",
    "date_utc",
    "product_title",
    "product_type",
    "buyer_name",
    "buyer_email",
    "asset",
    "amount_minor_units",
    "amount_display",
    "status",
    "fulfillment_status",
    "explorer_url",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.order_id,
        row.date_utc,
        row.product_title,
        row.product_type,
        row.buyer_name,
        row.buyer_email,
        row.asset,
        row.amount_minor_units.toString(),
        row.amount_display,
        row.status,
        row.fulfillment_status,
        row.explorer_url,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

const MONTHS_SHORT = [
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
] as const;

export function sanitizeStoreNameForFilename(storeName: string): string {
  const cleaned = storeName
    .trim()
    .replace(/[^a-zA-Z0-9\s-]+/g, "")
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "Cartly-Store";
}

/**
 * Formats an inclusive UTC YYYY-MM-DD range as a concise human-readable duration,
 * e.g. "Nov-11-to-Dec-11-2026", "Dec-11-2026", or "Dec-20-2025-to-Jan-19-2026".
 */
export function formatHumanDuration(from: string, to: string): string {
  const parseParts = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return {
      year: y,
      month: MONTHS_SHORT[(m ?? 1) - 1] ?? "Jan",
      day: d ?? 1,
    };
  };
  const start = parseParts(from);
  const end = parseParts(to);

  if (from === to) {
    return `${start.month}-${start.day}-${start.year}`;
  }
  if (start.year === end.year) {
    return `${start.month}-${start.day}-to-${end.month}-${end.day}-${end.year}`;
  }
  return `${start.month}-${start.day}-${start.year}-to-${end.month}-${end.day}-${end.year}`;
}

export function buildStatementFilename(
  storeName: string,
  from: string,
  to: string,
  ext: "pdf" | "csv",
): string {
  const safeStore = sanitizeStoreNameForFilename(storeName);
  const duration = formatHumanDuration(from, to);
  return `${safeStore}-${duration}.${ext}`;
}

export function buildCsvEnvelope(
  rows: readonly StatementSaleCsvRow[],
  from: string,
  to: string,
  now: Date = new Date(),
  storeName?: string,
): StatementEnvelope {
  const csv = renderSalesCsv(rows);
  const generatedAt = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const filename = storeName
    ? buildStatementFilename(storeName, from, to, "csv")
    : `statement-${from}-${to}.csv`;
  return {
    format: "csv",
    filename,
    content_type: "text/csv",
    content_base64: Buffer.from(csv, "utf8").toString("base64"),
    sha256: sha256Hex0x(csv),
    generated_at: generatedAt,
    from,
    to,
  };
}
