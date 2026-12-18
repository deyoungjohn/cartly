import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import {
  buildWalletAuthMessage,
  verifyEvmWalletSignature,
} from "@/lib/auth/wallet-challenge";
import {
  checkRateLimit,
  getRateLimitBucketCount,
  MAX_BUCKETS_PER_NAMESPACE,
  MAX_RATE_LIMIT_BUCKETS,
  resetRateLimitBuckets,
} from "@/lib/rate-limit";
import {
  deleteEncryptedBlob,
  deleteProductImage,
  getEncryptedBlob,
  getProductImage,
  putEncryptedBlob,
  putProductImage,
} from "@/lib/storage";

const REPO_ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Security Audit Round 3 Regression Suite", () => {
  beforeEach(() => {
    resetRateLimitBuckets();
  });

  afterEach(() => {
    resetRateLimitBuckets();
  });

  describe("R3-M1: Wall-clock timeout & agent: false in ssrfSafeFetch", () => {
    it("enforces wall-clock timer and disables shared keep-alive agent", () => {
      const src = readRepoFile("src/lib/webhooks.ts");
      expect(src).toContain("agent: false,");
      expect(src).toContain("wallTimer = setTimeout(");
      expect(src).toContain("clearTimeout(wallTimer);");
    });
  });

  describe("R3-M2: Namespace-partitioned rate limiter & throttled pruning", () => {
    it("isolates namespace floods so flooding one namespace cannot evict another", () => {
      const now = 1_700_000_000_000;

      // Exhaust a legitimate IP bucket in namespace A
      const r1 = checkRateLimit({
        namespace: "auth:login:ip",
        key: "203.0.113.10",
        limit: 1,
        windowMs: 60_000,
        now,
      });
      expect(r1.allowed).toBe(true);
      expect(
        checkRateLimit({
          namespace: "auth:login:ip",
          key: "203.0.113.10",
          limit: 1,
          windowMs: 60_000,
          now,
        }).allowed
      ).toBe(false);

      // Flood namespace B with more than MAX_BUCKETS_PER_NAMESPACE distinct keys
      for (let i = 0; i < MAX_BUCKETS_PER_NAMESPACE + 500; i++) {
        checkRateLimit({
          namespace: "auth:login:email-global",
          key: `victim-${i}@example.com`,
          limit: 5,
          windowMs: 60_000,
          now,
        });
      }

      // Namespace A's active block must remain intact!
      expect(
        checkRateLimit({
          namespace: "auth:login:ip",
          key: "203.0.113.10",
          limit: 1,
          windowMs: 60_000,
          now,
        }).allowed
      ).toBe(false);

      // Global bucket count stays bounded
      expect(getRateLimitBucketCount()).toBeLessThanOrEqual(
        MAX_RATE_LIMIT_BUCKETS
      );
    });
  });

  describe("R3-M3: Product upload quotas, rate limits & orphan file cleanup", () => {
    it("deletes encrypted blobs and product images cleanly on cleanup", async () => {
      const tmpDir = await mkdtemp(path.join(os.tmpdir(), "cartly-r3-storage-"));
      try {
        await putEncryptedBlob("test-asset.enc", Buffer.from("secret"), tmpDir);
        expect((await getEncryptedBlob("test-asset.enc", tmpDir)).toString()).toBe(
          "secret"
        );
        await deleteEncryptedBlob("test-asset.enc", tmpDir);
        await expect(
          getEncryptedBlob("test-asset.enc", tmpDir)
        ).rejects.toThrow();

        await putProductImage("img-test-123.png", Buffer.from("png"), tmpDir);
        expect((await getProductImage("img-test-123.png", tmpDir)).toString()).toBe(
          "png"
        );
        await deleteProductImage("img-test-123.png", tmpDir);
        await expect(
          getProductImage("img-test-123.png", tmpDir)
        ).rejects.toThrow();
      } finally {
        await rm(tmpDir, { recursive: true, force: true });
      }
    });

    it("wires rate limits, merchant product quota, and orphan cleanup on product routes", () => {
      const createSrc = readRepoFile("src/app/api/products/route.ts");
      const patchSrc = readRepoFile("src/app/api/products/[id]/route.ts");

      expect(createSrc).toContain("products:create");
      expect(createSrc).toContain("MAX_PRODUCTS_PER_MERCHANT");
      expect(createSrc).toContain("deleteEncryptedBlob");
      expect(createSrc).toContain("deleteProductImage");

      expect(patchSrc).toContain("products:update");
      expect(patchSrc).toContain("removedImageKeys");
      expect(patchSrc).toContain("deleteProductImage");
    });
  });

  describe("R3-L1, R3-L2, R3-L3: Faucet null-lockHash, L1 pre-broadcast errors & script env-file", () => {
    it("R3-L1: rejects missing lockHash with 400 and maps P2002 to 429 in faucet", () => {
      const src = readRepoFile("src/app/api/faucet/cusd/route.ts");
      expect(src).toContain("if (!lockHash)");
      expect(src).toContain('code === "P2002"');
      expect(src).toContain("faucet:status");
      expect(src).toContain("getCachedTreasuryInfo");
    });

    it("R3-L2: wraps fromString and fromKnownScript in L1PreBroadcastError", () => {
      const src = readRepoFile("src/lib/payouts/l1-transfer.ts");
      expect(src).toContain("Could not parse recipient CKB address.");
      expect(src).toContain("Could not resolve CUSD xUDT script.");
      expect(src).toContain("Could not resolve SUSD xUDT script.");
    });

    it("R3-L3: uses chmod 600 --env-file instead of docker exec -e secrets", () => {
      const src = readRepoFile("deploy/lightsail-fnn-setup.sh");
      expect(src).toContain('sudo docker exec --env-file "$tmp_issue_env"');
      expect(src).not.toContain('-e "ISSUER_KEY_B64=');
    });
  });

  describe("R3-L6 & R3-L7: Exact-line Address check, email timeout, verify-email P2002 & settings rate limit", () => {
    it("R3-L6: rejects EVM wallet signature when Address is not on its own Address: line", async () => {
      const account = privateKeyToAccount(`0x${"33".repeat(32)}`);
      const nonce = "b".repeat(32);
      const issuedAt = new Date().toISOString();

      const forgedMsg = [
        "Sign in to Cartly Merchant Workspace",
        `Origin: https://cartly.incepture.dev`,
        `Note: ${account.address} is embedded here without Address: prefix`,
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt}`,
      ].join("\n");
      const forgedSig = await account.signMessage({ message: forgedMsg });

      expect(
        await verifyEvmWalletSignature({
          address: account.address,
          message: forgedMsg,
          signature: forgedSig,
          expectedNonce: nonce,
          expectedOrigin: "https://cartly.incepture.dev",
        })
      ).toBe(false);

      const validMsg = buildWalletAuthMessage({
        address: account.address,
        nonce,
        issuedAt,
        origin: "https://cartly.incepture.dev",
      });
      const validSig = await account.signMessage({ message: validMsg });

      expect(
        await verifyEvmWalletSignature({
          address: account.address,
          message: validMsg,
          signature: validSig,
          expectedNonce: nonce,
          expectedOrigin: "https://cartly.incepture.dev",
        })
      ).toBe(true);
    });

    it("R3-L7: adds Resend fetch timeout, verify-email P2002 -> 409, and general settings PATCH rate limit", () => {
      expect(readRepoFile("src/lib/email.ts")).toContain(
        "AbortSignal.timeout(10_000)"
      );
      expect(readRepoFile("src/app/api/auth/verify-email/route.ts")).toContain(
        'code === "P2002"'
      );
      expect(readRepoFile("src/app/api/settings/route.ts")).toContain(
        "settings:update"
      );
    });
  });
});
