export const MAX_PRODUCT_IMAGES = 5;
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB per image

export const ALLOWED_PRODUCT_IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

const SAFE_IMAGE_KEY_REGEX =
  /^img-[a-z0-9-]+-[0-9a-f]{16}\.(jpg|png|webp|gif)$/i;

export function isValidProductImageKey(key: string): boolean {
  return SAFE_IMAGE_KEY_REGEX.test(key);
}

export function getExtensionForImageMime(mimeType: string): string | null {
  const normalized = mimeType.trim().toLowerCase().split(";")[0] ?? "";
  return ALLOWED_PRODUCT_IMAGE_MIMES[normalized] ?? null;
}

export function getMimeForImageKey(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

export function buildProductImageUrl(key: string): string {
  return `/api/product-images/${encodeURIComponent(key)}`;
}

export function parseProductImageKeys(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && isValidProductImageKey(item))
      .slice(0, MAX_PRODUCT_IMAGES);
  } catch {
    return [];
  }
}

export function resolveProductImageUrls(
  imageKeysRaw: string | null | undefined,
  fallbackImageUrl?: string | null
): string[] {
  const keys = parseProductImageKeys(imageKeysRaw);
  if (keys.length > 0) {
    return keys.map(buildProductImageUrl);
  }
  if (fallbackImageUrl && fallbackImageUrl.trim()) {
    return [fallbackImageUrl.trim()];
  }
  return [];
}
