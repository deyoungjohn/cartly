import { describe, expect, it } from "vitest";
import { buildSporeReceiptPayload } from "../spore/receipt";

describe("On-chain Spore DOB receipt payload builder", () => {
  it("builds a canonical compact JSON payload with commitment and caps long strings", () => {
    const longTitle = "A".repeat(140);
    const longMerchant = "M".repeat(100);

    const payload = buildSporeReceiptPayload({
      orderId: "ord_1234567890",
      merchantName: longMerchant,
      productTitle: longTitle,
      productType: "DIGITAL",
      amountDisplay: "25.00",
      asset: "CUSD",
      settledAtIso: "2026-12-11T10:00:00.000Z",
      commitment: "0xdeadbeef12345678",
    });

    expect(payload.protocol).toBe("cartly-receipt-v1");
    expect(payload.orderId).toBe("ord_1234567890");
    expect(payload.merchant.length).toBe(80);
    expect(payload.product.length).toBe(100);
    expect(payload.type).toBe("DIGITAL");
    expect(payload.amount).toBe("25.00");
    expect(payload.asset).toBe("CUSD");
    expect(payload.settledAt).toBe("2026-12-11T10:00:00.000Z");
    expect(payload.commitment).toBe("0xdeadbeef12345678");
  });

  it("omits commitment when null", () => {
    const payload = buildSporeReceiptPayload({
      orderId: "ord_no_commit",
      merchantName: "Cartly Demo",
      productTitle: "Audio Pack",
      productType: "DIGITAL",
      amountDisplay: "100",
      asset: "CKB",
      settledAtIso: "2026-12-11T10:00:00.000Z",
      commitment: null,
    });

    expect(payload.commitment).toBeUndefined();
  });
});
