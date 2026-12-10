import { createHash } from "node:crypto";
import type { StatementEnvelope } from "./client";

export type { StatementEnvelope };

export type StatementAsset = "CKB" | "RUSD";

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
  payment_hash: string;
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
  const divisor = asset === "CKB" ? 1_000_000n : 10_000n;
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
    "payment_hash",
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
        row.payment_hash,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function buildCsvEnvelope(
  rows: readonly StatementSaleCsvRow[],
  from: string,
  to: string,
  now: Date = new Date(),
): StatementEnvelope {
  const csv = renderSalesCsv(rows);
  const generatedAt = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const base = `statement-${from}-${to}`;
  return {
    format: "csv",
    filename: `${base}.csv`,
    content_type: "text/csv",
    content_base64: Buffer.from(csv, "utf8").toString("base64"),
    sha256: sha256Hex0x(csv),
    generated_at: generatedAt,
    from,
    to,
  };
}
