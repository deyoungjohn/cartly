import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  generateBlobKey,
  getEncryptedBlob,
  putEncryptedBlob,
} from "@/lib/storage";

describe("Encrypted blob storage adapter", () => {
  it("writes and reads encrypted blobs cleanly on local disk", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "cartly-blobs-"));
    try {
      const key = generateBlobKey("sea-fintech-ui-kit");
      const payload = Buffer.from("encrypted-ciphertext-bytes");
      await putEncryptedBlob(key, payload, tmpDir);
      const recovered = await getEncryptedBlob(key, tmpDir);
      expect(recovered.equals(payload)).toBe(true);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects path traversal keys", async () => {
    await expect(
      putEncryptedBlob("../escape.enc", Buffer.from("bad"))
    ).rejects.toThrow(/invalid blob storage key/i);
  });
});
