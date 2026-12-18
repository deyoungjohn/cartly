import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

const DEFAULT_LOCAL_DIR = path.join(process.cwd(), "storage", "blobs");

function resolveSafeBlobPath(key: string, baseDir = DEFAULT_LOCAL_DIR): string {
  if (!/^[a-zA-Z0-9._-]+$/.test(key)) {
    throw new Error("Invalid blob storage key");
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, key);
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error("Path traversal detected in blob key");
  }
  return resolvedTarget;
}

export function generateBlobKey(productSlug: string): string {
  const safePrefix = productSlug.replace(/[^a-z0-9-]/gi, "").slice(0, 32) || "asset";
  const nonce = randomBytes(8).toString("hex");
  return `${safePrefix}-${nonce}.enc`;
}

export async function putEncryptedBlob(
  key: string,
  bytes: Buffer | Uint8Array,
  baseDir = DEFAULT_LOCAL_DIR
): Promise<string> {
  const driver = process.env.BLOB_STORAGE_DRIVER ?? "local";
  if (driver !== "local") {
    throw new Error(
      `BLOB_STORAGE_DRIVER="${driver}" is not configured yet; use "local" for MVP`
    );
  }
  const targetPath = resolveSafeBlobPath(key, baseDir);
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, bytes);
  return key;
}

export async function getEncryptedBlob(
  key: string,
  baseDir = DEFAULT_LOCAL_DIR
): Promise<Buffer> {
  const driver = process.env.BLOB_STORAGE_DRIVER ?? "local";
  if (driver !== "local") {
    throw new Error(
      `BLOB_STORAGE_DRIVER="${driver}" is not configured yet; use "local" for MVP`
    );
  }
  const targetPath = resolveSafeBlobPath(key, baseDir);
  return readFile(targetPath);
}

export async function deleteEncryptedBlob(
  key: string,
  baseDir = DEFAULT_LOCAL_DIR
): Promise<void> {
  try {
    const targetPath = resolveSafeBlobPath(key, baseDir);
    await unlink(targetPath);
  } catch {
    // Best-effort cleanup (ignore ENOENT or already-deleted blobs)
  }
}

// Store product images inside DEFAULT_LOCAL_DIR ("storage/blobs/product-images")
// so they persist across container rebuilds on the mounted cartly_blobs volume.
const DEFAULT_IMAGES_DIR = path.join(DEFAULT_LOCAL_DIR, "product-images");
const LEGACY_IMAGES_DIR = path.join(process.cwd(), "storage", "product-images");

export function generateProductImageKey(productSlug: string, ext: string): string {
  const safePrefix =
    productSlug.replace(/[^a-z0-9-]/gi, "").toLowerCase().slice(0, 32) || "product";
  const safeExt = ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg";
  const nonce = randomBytes(8).toString("hex");
  return `img-${safePrefix}-${nonce}.${safeExt}`;
}

export async function putProductImage(
  key: string,
  bytes: Buffer | Uint8Array,
  baseDir = DEFAULT_IMAGES_DIR
): Promise<string> {
  const targetPath = resolveSafeBlobPath(key, baseDir);
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, bytes);
  return key;
}

export async function getProductImage(
  key: string,
  baseDir = DEFAULT_IMAGES_DIR
): Promise<Buffer> {
  const targetPath = resolveSafeBlobPath(key, baseDir);
  try {
    return await readFile(targetPath);
  } catch (err) {
    if (baseDir === DEFAULT_IMAGES_DIR) {
      const legacyPath = resolveSafeBlobPath(key, LEGACY_IMAGES_DIR);
      return readFile(legacyPath);
    }
    throw err;
  }
}

export async function deleteProductImage(
  key: string,
  baseDir = DEFAULT_IMAGES_DIR
): Promise<void> {
  try {
    const targetPath = resolveSafeBlobPath(key, baseDir);
    await unlink(targetPath);
  } catch {
    // Best-effort cleanup (ignore ENOENT)
  }
}
