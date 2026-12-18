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

/**
 * Inspects file magic bytes to verify that an uploaded image is genuinely
 * JPEG, PNG, GIF, or WebP rather than arbitrary HTML/SVG/binary disguised
 * with a spoofed Content-Type header.
 */
export function detectImageExtensionFromBytes(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  // GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "gif";
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }

  return null;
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
