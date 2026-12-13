import { describe, expect, it } from "vitest";
import {
  buildProductImageUrl,
  getExtensionForImageMime,
  getMimeForImageKey,
  isValidProductImageKey,
  MAX_PRODUCT_IMAGES,
  parseProductImageKeys,
  resolveProductImageUrls,
} from "@/lib/product-images";

describe("product image helpers", () => {
  it("enforces allowed MIME types and maps extensions cleanly", () => {
    expect(getExtensionForImageMime("image/jpeg")).toBe("jpg");
    expect(getExtensionForImageMime("image/png")).toBe("png");
    expect(getExtensionForImageMime("image/webp")).toBe("webp");
    expect(getExtensionForImageMime("image/gif")).toBe("gif");
    expect(getExtensionForImageMime("image/svg+xml")).toBeNull();
    expect(getExtensionForImageMime("application/pdf")).toBeNull();
  });

  it("validates keys and caps parsed arrays at MAX_PRODUCT_IMAGES (5)", () => {
    expect(MAX_PRODUCT_IMAGES).toBe(5);
    const keys = [
      "img-hoodie-0123456789abcdef.jpg",
      "img-hoodie-1123456789abcdef.png",
      "img-hoodie-2123456789abcdef.webp",
      "img-hoodie-3123456789abcdef.gif",
      "img-hoodie-4123456789abcdef.jpg",
      "img-hoodie-5123456789abcdef.jpg",
      "../evil.png",
    ];
    expect(isValidProductImageKey(keys[0])).toBe(true);
    expect(isValidProductImageKey("../evil.png")).toBe(false);

    const parsed = parseProductImageKeys(JSON.stringify(keys));
    expect(parsed).toHaveLength(5);
    expect(parsed[0]).toBe(keys[0]);
    expect(getMimeForImageKey(parsed[2])).toBe("image/webp");
    expect(resolveProductImageUrls(JSON.stringify(keys))).toEqual(
      keys.slice(0, 5).map(buildProductImageUrl)
    );
  });

  it("falls back to legacy imageUrl when imageKeys is empty", () => {
    expect(resolveProductImageUrls("[]", "https://example.com/a.png")).toEqual([
      "https://example.com/a.png",
    ]);
    expect(resolveProductImageUrls("[]", null)).toEqual([]);
  });
});
