import { describe, expect, it } from "vitest";
import { buildReceiptPdfBytes, sanitizePdfText } from "@/lib/receipt/pdf";

describe("Cartly Receipt PDF Generator", () => {
  it("generates a valid PDF 1.4 Receipt containing all order details with zero mojibake", () => {
    const bytes = buildReceiptPdfBytes({
      orderId: "ord_test_9912ab",
      productTitle: "Men’s Long Sleeve — Studio Edition",
      merchantName: "Nusantara Studio",
      amountDisplay: "99.99",
      asset: "CKB",
      productType: "PHYSICAL",
      status: "PAID",
      fulfillment: "AWAITING SHIPMENT",
      explorerUrl:
        "https://pudge.explorer.nervos.org/transaction/0x9b4f8c1d2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c",
      commitment:
        "4f8c1d2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c01",
      settledAt: "Dec 9, 2026, 7:14 PM UTC",
    });

    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);

    // Must be titled Receipt, never Invoice
    expect(text).toContain("(Receipt) Tj");
    expect(text).not.toContain("(Invoice) Tj");

    // Must include all field values (positioned via absolute Tm, not lost off-page)
    expect(text).toContain("ord_test_9912ab");
    expect(text).toContain("Nusantara Studio");
    expect(text).toContain("Men's Long Sleeve - Studio Edition");
    expect(text).toContain("99.99 CKB");
    expect(text).toContain("AWAITING SHIPMENT");
    expect(text).toContain("Dec 9, 2026, 7:14 PM UTC");
    expect(text).toContain("/Subtype /Link");
    expect(text).toContain(
      "https://pudge.explorer.nervos.org/transaction/0x9b4f8c1d2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c"
    );
    expect(text).toContain(
      "4f8c1d2e3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c01"
    );

    // Zero UTF-8 mojibake characters
    expect(text).not.toContain("â");
    expect(text).not.toContain("—");
  });

  it("sanitizes smart punctuation and PDF control characters", () => {
    expect(sanitizePdfText("A — B ‘test’ (100%)")).toBe(
      "A - B 'test' \\(100%\\)"
    );
  });
});
