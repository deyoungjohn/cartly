import { describe, expect, it } from "vitest";
import {
  buildUniqueProductSlug,
  decimalPriceToMinorUnits,
  slugifyProductName,
  slugIncludesProductName,
} from "@/lib/slug";

describe("Product-name slug rules", () => {
  it("normalizes product titles into clean kebab-case slugs", () => {
    expect(slugifyProductName("SEA Fintech UI Kit")).toBe("sea-fintech-ui-kit");
    expect(slugifyProductName("  Café & Merch — 2026! ")).toBe("cafe-merch-2026");
  });

  it("attaches apostrophe letters to the preceding word instead of splitting with a hyphen", () => {
    expect(slugifyProductName("Men's Long Sleeve T shirt")).toBe(
      "mens-long-sleeve-t-shirt"
    );
    expect(slugifyProductName("Women’s Knit Sweater")).toBe(
      "womens-knit-sweater"
    );
    expect(slugifyProductName("O'Reilly's Fiber Guide")).toBe(
      "oreillys-fiber-guide"
    );
  });

  it("enforces that slugs include the normalized product name", () => {
    expect(slugIncludesProductName("sea-fintech-ui-kit", "SEA Fintech UI Kit")).toBe(true);
    expect(slugIncludesProductName("sea-fintech-ui-kit-v2", "SEA Fintech UI Kit")).toBe(true);
    expect(slugIncludesProductName("mens-long-sleeve-t-shirt", "Men's Long Sleeve T shirt")).toBe(true);
    expect(slugIncludesProductName("random-id-8f9a", "SEA Fintech UI Kit")).toBe(false);
  });

  it("appends a short suffix on collision while preserving the product name", async () => {
    const taken = new Set(["studio-tee"]);
    const slug = await buildUniqueProductSlug("Studio Tee", async (c) => taken.has(c));
    expect(slug.startsWith("studio-tee-")).toBe(true);
    expect(slugIncludesProductName(slug, "Studio Tee")).toBe(true);
  });

  it("converts decimal prices into minor integer units accurately", () => {
    expect(decimalPriceToMinorUnits("2.50", "RUSD")).toBe("2500000");
    expect(decimalPriceToMinorUnits("1.25", "CKB")).toBe("125000000");
    expect(() => decimalPriceToMinorUnits("0", "RUSD")).toThrow();
  });
});
