import { describe, expect, it } from "vitest";
import {
  DEMO_DIGITAL_SPEC,
  DEMO_PHYSICAL_SPEC,
} from "@/lib/demo-seed";
import {
  decimalPriceToMinorUnits,
  slugIncludesProductName,
} from "@/lib/slug";

describe("Demo store seed specifications", () => {
  it("uses product-name slugs for both demo products", () => {
    expect(
      slugIncludesProductName(DEMO_DIGITAL_SPEC.slug, DEMO_DIGITAL_SPEC.title)
    ).toBe(true);
    expect(
      slugIncludesProductName(DEMO_PHYSICAL_SPEC.slug, DEMO_PHYSICAL_SPEC.title)
    ).toBe(true);
  });

  it("defines valid positive CKB prices and stock for live testnet demo", () => {
    expect(DEMO_DIGITAL_SPEC.asset).toBe("CKB");
    expect(DEMO_PHYSICAL_SPEC.asset).toBe("CKB");
    expect(
      BigInt(
        decimalPriceToMinorUnits(
          DEMO_DIGITAL_SPEC.priceDisplay,
          DEMO_DIGITAL_SPEC.asset
        )
      )
    ).toBeGreaterThan(BigInt(0));
    expect(DEMO_PHYSICAL_SPEC.stockCount).toBeGreaterThan(0);
  });
});
