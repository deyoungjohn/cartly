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

describe("createProductSchema (mandatory DIGITAL vs PHYSICAL gate, inventory & product-name slug)", () => {
  it("accepts a valid DIGITAL product with cryptographic file metadata and inventory count", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      type: "DIGITAL",
      stockCount: 50,
      showInventory: true,
      fileName: "ui-kit.zip",
      fileSizeBytes: 1024 * 512,
      fileMimeType: "application/zip",
      fileSha256: "a".repeat(64),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.stockCount).toBe(50);
      expect(result.data.showInventory).toBe(true);
    }
  });

  it("rejects a DIGITAL product missing file metadata or inventory count", () => {
    const missingFile = createProductSchema.safeParse({
      ...baseFields,
      type: "DIGITAL",
      stockCount: 10,
    });
    const missingStock = createProductSchema.safeParse({
      ...baseFields,
      type: "DIGITAL",
      fileName: "ui-kit.zip",
      fileSizeBytes: 1024,
      fileMimeType: "application/zip",
      fileSha256: "a".repeat(64),
    });
    const zeroStock = createProductSchema.safeParse({
      ...baseFields,
      type: "DIGITAL",
      stockCount: 0,
      fileName: "ui-kit.zip",
      fileSizeBytes: 1024,
      fileMimeType: "application/zip",
      fileSha256: "a".repeat(64),
    });

    expect(missingFile.success).toBe(false);
    expect(missingStock.success).toBe(false);
    expect(zeroStock.success).toBe(false);
  });

  it("accepts a valid PHYSICAL product with stock, showInventory toggle, and shipping collection", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      title: "Studio Tee",
      slug: "studio-tee",
      type: "PHYSICAL",
      stockCount: 25,
      showInventory: false,
      collectShippingAddress: true,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.showInventory).toBe(false);
    }
  });

  it("rejects a PHYSICAL product with zero stock or missing shipping flag", () => {
    const zeroStock = createProductSchema.safeParse({
      ...baseFields,
      title: "Studio Tee",
      slug: "studio-tee",
      type: "PHYSICAL",
      stockCount: 0,
      collectShippingAddress: true,
    });
    const noShipping = createProductSchema.safeParse({
      ...baseFields,
      title: "Studio Tee",
      slug: "studio-tee",
      type: "PHYSICAL",
      stockCount: 5,
      collectShippingAddress: false,
    });

    expect(zeroStock.success).toBe(false);
    expect(noShipping.success).toBe(false);
  });

  it("rejects products without an explicit type choice", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      stockCount: 10,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a slug that does not include the product name", () => {
    const result = createProductSchema.safeParse({
      ...baseFields,
      slug: "opaque-link-1234",
      type: "PHYSICAL",
      stockCount: 10,
      collectShippingAddress: true,
    });
    expect(result.success).toBe(false);
  });
});
