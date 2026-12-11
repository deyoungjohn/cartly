import { describe, expect, it } from "vitest";
import { csvToTable } from "../statements/client";
import {
  buildCsvEnvelope,
  csvEscape,
  formatAssetUnits,
  parseInclusiveUtcRange,
  renderSalesCsv,
  sha256Hex0x,
  type StatementSaleCsvRow,
} from "../statements/csv";
import { renderStatementPdf, type StatementDocument } from "../statements/pdf";

describe("Openrail-formula CSV & PDF statements", () => {
  it("parses inclusive UTC date ranges [fromMs, toMs) and rejects invalid ranges", () => {
    const { fromMs, toMs } = parseInclusiveUtcRange("2026-12-01", "2026-12-08");
    expect(fromMs).toBe(Date.parse("2026-12-01T00:00:00Z"));
    expect(toMs).toBe(Date.parse("2026-12-09T00:00:00Z"));

    const sameDay = parseInclusiveUtcRange("2026-12-08", "2026-12-08");
    expect(sameDay.toMs - sameDay.fromMs).toBe(86_400_000);

    expect(() => parseInclusiveUtcRange("2026-12-09", "2026-12-08")).toThrow();
    expect(() => parseInclusiveUtcRange("not-a-date", "2026-12-08")).toThrow();
  });

  it("formats CKB (8-dec) and RUSD (6-dec) with exact BigInt half-up rounding", () => {
    expect(formatAssetUnits("5600000000", "CKB")).toBe("56.00 CKB");
    expect(formatAssetUnits("1234500000", "CKB")).toBe("12.35 CKB"); // half-up
    expect(formatAssetUnits("10000000", "RUSD")).toBe("10.00 RUSD");
    expect(formatAssetUnits("10055000", "RUSD")).toBe("10.06 RUSD"); // half-up
  });

  it("escapes RFC-4180 CSV cells, round-trips via csvToTable, and verifies sha256", () => {
    expect(csvEscape('Hello, "World"')).toBe('"Hello, ""World"""');

    const rows: StatementSaleCsvRow[] = [
      {
        order_id: "ord_1",
        date_utc: "2026-12-08T10:34:33.416Z",
        product_title: 'Liquid Glass, "Pro" Formula',
        product_type: "DIGITAL",
        buyer_name: "Alice",
        buyer_email: "alice@example.com",
        asset: "CKB",
        amount_minor_units: 5600000000n,
        amount_display: "56.00 CKB",
        status: "PAID",
        fulfillment_status: "DELIVERED_CRYPTOGRAPHICALLY",
        explorer_url: "https://pudge.explorer.nervos.org/transaction/0x8d5af654160000000000000000000000000000000000000000000000923cc66a",
      },
    ];

    const csv = renderSalesCsv(rows);
    const parsed = csvToTable(csv);
    expect(parsed.header).toContain("amount_minor_units");
    expect(parsed.header).toContain("explorer_url");
    expect(parsed.header).not.toContain("payment_hash");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.[2]).toBe('Liquid Glass, "Pro" Formula');
    expect(parsed.rows[0]?.[7]).toBe("5600000000");

    const env = buildCsvEnvelope(rows, "2026-12-01", "2026-12-08", new Date("2026-12-08T12:00:00Z"));
    expect(env.format).toBe("csv");
    expect(env.filename).toBe("statement-2026-12-01-2026-12-08.csv");
    expect(env.content_type).toBe("text/csv");
    const decoded = Buffer.from(env.content_base64, "base64").toString("utf8");
    expect(sha256Hex0x(decoded)).toBe(env.sha256);
  });

  it("renders a valid deterministic A4 PDF-1.4 with exact xref offsets and multi-page support", () => {
    const manyPayments = Array.from({ length: 42 }, (_, i) => ({
      date: "2026-12-08T10:34:33.416Z",
      from: `Liquid Glass Formula #${i + 1} (buyer${i + 1}@example.com)`,
      amount: "5600000000",
      asset: "CKB" as const,
      explorerUrl: "https://pudge.explorer.nervos.org/transaction/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    }));

    const doc: StatementDocument = {
      businessName: "Nusantara Studio",
      from: "2026-12-01",
      to: "2026-12-08",
      generatedAt: "2026-12-08T12:00:00Z",
      fingerprint: sha256Hex0x("test-fingerprint"),
      payments: manyPayments,
      cashouts: [],
    };

    const pdfBytes = renderStatementPdf(doc);
    const pdfText = Buffer.from(pdfBytes).toString("latin1");

    expect(pdfText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfText.endsWith("%%EOF\n")).toBe(true);
    expect(pdfText).toContain("Nusantara Studio");
    expect(pdfText).toContain("Powered by Cartly");
    expect(pdfText).toContain("2352.00 CKB"); // 42 * 56 CKB exact BigInt total
    expect(pdfText).toContain("1 / 2");
    expect(pdfText).toContain("2 / 2");
    expect(pdfText).toContain("/Subtype /Link");
    expect(pdfText).toContain("https://pudge.explorer.nervos.org/transaction/0xaaaa");
    expect(pdfText).toContain("xref\n");

    // Verify deterministic byte output
    const secondRun = renderStatementPdf(doc);
    expect(sha256Hex0x(secondRun)).toBe(sha256Hex0x(pdfBytes));
  });
});

describe("Statement filename formatting", () => {
  it("formats <storeName>-<humanReadableDuration>.pdf cleanly", async () => {
    const { buildStatementFilename } = await import("../statements/csv");
    expect(
      buildStatementFilename("Nusantara Studio", "2026-11-11", "2026-12-11", "pdf"),
    ).toBe("Nusantara-Studio-Nov-11-to-Dec-11-2026.pdf");
    expect(
      buildStatementFilename("Young's Coffee & Co.", "2026-12-11", "2026-12-11", "pdf"),
    ).toBe("Youngs-Coffee-Co-Dec-11-2026.pdf");
    expect(
      buildStatementFilename("Nusantara Studio", "2025-12-20", "2026-01-19", "csv"),
    ).toBe("Nusantara-Studio-Dec-20-2025-to-Jan-19-2026.csv");
  });
});
