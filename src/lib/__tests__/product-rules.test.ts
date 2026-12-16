import { describe, expect, it } from "vitest";
import { createProductSchema } from "@/lib/product-rules";

const baseFields = {
  title: "SEA Fintech UI Kit",
  description: "Figma + React component pack for modern commerce.",
  slug: "sea-fintech-ui-kit",
  priceDisplay: "2.00",
  priceAmount: "2000000",
  asset: "RUSD" as const,
};

describe("createProductSchema (digital-only gate & product-name slug)", () => {
  it("accepts a valid DIGITAL product with file metadata", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      type: "DIGITAL",
      fileName: "ui-kit.zip",
      fileSizeBytes: 1024 * 512,
      fileMimeType: "application/zip",
      fileSha256: "a".repeat(64),
    });

    expect(result.success).toBe(true);
  });

  it("rejects a DIGITAL product missing file metadata", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      type: "DIGITAL",
    });

    expect(result.success).toBe(false);
  });

  it("rejects legacy PHYSICAL product submissions", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      title: "Studio Tee",
      slug: "studio-tee",
      type: "PHYSICAL",
      stockCount: 25,
      showInventory: false,
      collectShippingAddress: true,
    });

    expect(result.success).toBe(false);
  });

  it("rejects products without an explicit type choice", () => {
    const result = createProductSchema.safeParse(baseFields);
    expect(result.success).toBe(false);
  });

  it("rejects a slug that does not include the product name", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      slug: "opaque-link-1234",
      type: "DIGITAL",
      fileName: "ui-kit.zip",
      fileSizeBytes: 1024 * 512,
      fileMimeType: "application/zip",
      fileSha256: "a".repeat(64),
    });
    expect(result.success).toBe(false);
  });
});
