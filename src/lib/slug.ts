import { randomBytes } from "node:crypto";

const MAX_BASE_LENGTH = 48;

/**
 * Converts a product title into a clean lowercase kebab-case slug.
 * Strips apostrophes (straight and curly) so possessives stay attached
 * to the preceding word (e.g. "Men's Long Sleeve T shirt" -> "mens-long-sleeve-t-shirt").
 * Guaranteed to be non-empty for any title with alphanumeric characters.
 */
export function slugifyProductName(title: string): string {
  const normalized = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

  if (!normalized) {
    throw new Error("Product title must contain at least one letter or number");
  }

  return normalized.slice(0, MAX_BASE_LENGTH).replace(/-+$/g, "");
}

/**
 * Enforces the Cartly rule that every product slug MUST include the product name.
 * Accepts either the exact product-name slug or `<product-name-slug>-<suffix>`.
 */
export function slugIncludesProductName(slug: string, title: string): boolean {
  try {
    const base = slugifyProductName(title);
    const clean = slug.trim().toLowerCase();
    return clean === base || clean.startsWith(`${base}-`);
  } catch {
    return false;
  }
}

/**
 * Builds a unique slug that always includes the product name.
 * Uses the exact product-name slug if available, otherwise appends a short random suffix.
 */
export async function buildUniqueProductSlug(
  title: string,
  exists: (candidate: string) => Promise<boolean>,
  preferredSuffix?: string
): Promise<string> {
  const base = slugifyProductName(title);

  if (preferredSuffix) {
    const cleanSuffix = preferredSuffix
      .replace(/['’]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (cleanSuffix) {
      const candidate = `${base}-${cleanSuffix}`.slice(0, 64).replace(/-+$/g, "");
      if (!(await exists(candidate))) return candidate;
    }
  }

  if (!(await exists(base))) {
    return base;
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const suffix = randomBytes(2).toString("hex");
    const candidate = `${base}-${suffix}`;
    if (!(await exists(candidate))) {
      return candidate;
    }
  }

  return `${base}-${Date.now().toString(36)}`;
}

/**
 * Converts a decimal price string (e.g. "2.50") into minor integer units string.
 * CKB uses 8 decimals (shannons); RUSD uses 6 decimals.
 */
export function decimalPriceToMinorUnits(
  priceDisplay: string,
  asset: "RUSD" | "SUSD" | "CUSD" | "CKB"
): string {
  const decimals = asset === "RUSD" ? 6 : 8;
  const trimmed = priceDisplay.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new Error("Invalid decimal price");
  }
  const [whole, frac = ""] = trimmed.split(".");
  if (frac.length > decimals) {
    throw new Error(`${asset} supports at most ${decimals} decimal places`);
  }
  const padded = frac.padEnd(decimals, "0");
  const minor = BigInt(`${whole}${padded}`);
  if (minor <= BigInt(0)) {
    throw new Error("Price must be greater than zero");
  }
  return minor.toString();
}
