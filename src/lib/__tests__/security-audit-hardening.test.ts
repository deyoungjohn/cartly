import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  hashPasswordAsync,
  runDummyPasswordCheck,
  verifyPasswordAsync,
} from "@/lib/auth/password";
import { verifyIdentityMatchesAddress } from "@/lib/auth/wallet-challenge";
import {
  generateBuyerDownloadToken,
  verifyBuyerDownloadToken,
} from "@/lib/crypto/download-token";
import {
  createFiberClientForMerchant,
  FiberRpcClient,
} from "@/lib/fiber/client";
import {
  AuthError,
  isAuthError,
  isAuthRequiredError,
} from "@/lib/merchant-session";
import { parsePayoutCsvLines } from "@/lib/payouts/server";
import { detectImageExtensionFromBytes } from "@/lib/product-images";
import {
  checkRateLimit,
  getTrustedClientIp,
  hashTrustedIp,
  resetRateLimitBuckets,
} from "@/lib/rate-limit";
import { isPrivateOrReservedIp } from "@/lib/webhooks";

const REPO_ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Security Audit Hardening Regression Suite", () => {
  beforeEach(() => {
    resetRateLimitBuckets();
  });

  // C-1: Cryptographic identity-to-address binding for CCC wallet auth
  describe("C-1: CCC wallet identity-to-address binding", () => {
    it("accepts matching EvmPersonal identity and address (case-insensitive)", async () => {
      const addr = "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01";
      expect(
        await verifyIdentityMatchesAddress(addr, {
          signature: "0x00",
          identity: addr.toLowerCase(),
          signType: "EvmPersonal",
        })
      ).toBe(true);
    });

    it("rejects mismatched EvmPersonal identity (prevents cross-account takeover)", async () => {
      const victim = "0x1111111111111111111111111111111111111111";
      const attacker = "0x2222222222222222222222222222222222222222";
      expect(
        await verifyIdentityMatchesAddress(victim, {
          signature: "0x00",
          identity: attacker,
          signType: "EvmPersonal",
        })
      ).toBe(false);
    });

    it("rejects unknown signType fail-closed", async () => {
      expect(
        await verifyIdentityMatchesAddress(
          "0x1111111111111111111111111111111111111111",
          {
            signature: "0x00",
            identity: "0x1111111111111111111111111111111111111111",
            signType: "BtcEcdsa",
          }
        )
      ).toBe(false);
    });

    it("rejects CkbSecp256k1 identity against an EVM address", async () => {
      expect(
        await verifyIdentityMatchesAddress(
          "0x1111111111111111111111111111111111111111",
          {
            signature: "0x00",
            identity: `0x02${"aa".repeat(32)}`,
            signType: "CkbSecp256k1",
          }
        )
      ).toBe(false);
    });
  });

  // C-2: Payout CSV precision without float coercion
  describe("C-2: Payout CSV pure decimal parsing", () => {
    const validPubkey = `02${"ab".repeat(32)}`;

    it("preserves exact fractional precision without Number().toFixed(2) truncation", () => {
      const { items, error } = parsePayoutCsvLines(
        `${validPubkey},CKB,0.005\n${validPubkey},CUSD,12.345678`
      );
      expect(error).toBeUndefined();
      expect(items).toHaveLength(2);
      expect(items[0].amountDisplay).toBe("0.005");
      expect(items[0].amount).toBe("500000");
      expect(items[1].amountDisplay).toBe("12.345678");
      expect(items[1].amount).toBe("1234567800");
    });

    it("rejects zero and negative payout amounts", () => {
      expect(parsePayoutCsvLines(`${validPubkey},CKB,0`).error).toBeDefined();
      expect(parsePayoutCsvLines(`${validPubkey},CKB,0.00`).error).toBeDefined();
      expect(parsePayoutCsvLines(`${validPubkey},CKB,-5`).error).toBeDefined();
    });
  });

  // C-3: Expanded SSRF IP blocklist & fetch-time Fiber RPC guard
  describe("C-3: SSRF protection & DNS rebinding defenses", () => {
    it("blocks expanded IPv4 and IPv6 reserved/special-use ranges", () => {
      const blocked = [
        "127.0.0.1",
        "10.0.0.1",
        "169.254.169.254",
        "192.0.0.1",
        "192.0.2.1",
        "198.18.0.1",
        "198.51.100.1",
        "203.0.113.1",
        "::1",
        "::ffff:127.0.0.1",
        "64:ff9b::1",
        "100::1",
        "2001:db8::1",
        "fe80::1",
        "fc00::1",
      ];
      for (const ip of blocked) {
        expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
      }

      expect(isPrivateOrReservedIp("1.1.1.1")).toBe(false);
      expect(isPrivateOrReservedIp("8.8.8.8")).toBe(false);
      expect(isPrivateOrReservedIp("2606:4700:4700::1111")).toBe(false);
    });

    it("rejects private/HTTP customFnnRpcUrl at fetch time before calling network", async () => {
      const customClient = createFiberClientForMerchant(
        "https://169.254.169.254/latest/meta-data"
      );
      await expect(customClient.nodeInfo()).rejects.toThrow(
        /disallowed internal network address/i
      );

      const httpClient = createFiberClientForMerchant("http://127.0.0.1:8227");
      await expect(httpClient.nodeInfo()).rejects.toThrow(/must use HTTPS/i);
    });

    it("always passes redirect: 'error' on FiberRpcClient fetch calls", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ jsonrpc: "2.0", id: 1, result: { channels: [] } }),
      });
      const client = new FiberRpcClient({
        rpcUrl: "http://127.0.0.1:18227",
        fetchImpl: mockFetch as unknown as typeof fetch,
      });
      await client.listChannels();
      expect(mockFetch).toHaveBeenCalledWith(
        "http://127.0.0.1:18227",
        expect.objectContaining({ redirect: "error" })
      );
    });
  });

  // M-1: Trusted IP extraction, sliding-window rate limiter, master-keyed IP hash
  describe("M-1: Rate limiting and trusted client IP extraction", () => {
    it("prefers X-Real-IP and takes rightmost X-Forwarded-For hop (ignores spoofed leftmost)", () => {
      const reqWithRealIp = new Request("https://cartly.incepture.dev/api/auth/login", {
        headers: {
          "x-forwarded-for": "1.2.3.4, 5.6.7.8",
          "x-real-ip": "9.9.9.9",
        },
      });
      expect(getTrustedClientIp(reqWithRealIp)).toBe("9.9.9.9");

      const reqWithXffOnly = new Request("https://cartly.incepture.dev/api/auth/login", {
        headers: {
          "x-forwarded-for": "spoofed.attacker.ip, 203.0.113.50",
        },
      });
      expect(getTrustedClientIp(reqWithXffOnly)).toBe("203.0.113.50");
    });

    it("enforces sliding-window rate limit buckets", () => {
      const t0 = 1_700_000_000_000;
      expect(
        checkRateLimit({ namespace: "test", key: "ip1", limit: 2, windowMs: 60_000, now: t0 })
          .allowed
      ).toBe(true);
      expect(
        checkRateLimit({ namespace: "test", key: "ip1", limit: 2, windowMs: 60_000, now: t0 + 1000 })
          .allowed
      ).toBe(true);
      const blocked = checkRateLimit({
        namespace: "test",
        key: "ip1",
        limit: 2,
        windowMs: 60_000,
        now: t0 + 2000,
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

      // Resets after window elapses
      expect(
        checkRateLimit({
          namespace: "test",
          key: "ip1",
          limit: 2,
          windowMs: 60_000,
          now: t0 + 61_000,
        }).allowed
      ).toBe(true);
    });

    it("hashes IPs using master-keyed HMAC-SHA256", () => {
      const h1 = hashTrustedIp("203.0.113.5");
      const h2 = hashTrustedIp("203.0.113.5");
      const h3 = hashTrustedIp("203.0.113.6");
      expect(h1).toMatch(/^[a-f0-9]{64}$/);
      expect(h1).toBe(h2);
      expect(h1).not.toBe(h3);
    });
  });

  // M-3: Fail-closed buyer download token verification
  describe("M-3: Fail-closed buyer download token verification", () => {
    it("fails closed when expectedHash is null or undefined", () => {
      expect(verifyBuyerDownloadToken(null, null)).toBe(false);
      expect(verifyBuyerDownloadToken("any-token", null)).toBe(false);
      expect(verifyBuyerDownloadToken("any-token", undefined)).toBe(false);
    });

    it("accepts only the matching token", () => {
      const { token, tokenHash } = generateBuyerDownloadToken();
      expect(verifyBuyerDownloadToken(token, tokenHash)).toBe(true);
      expect(verifyBuyerDownloadToken("wrong-token", tokenHash)).toBe(false);
      expect(verifyBuyerDownloadToken(null, tokenHash)).toBe(false);
    });
  });

  // M-4: Async scrypt password hashing & dummy verification
  describe("M-4: Non-blocking async scrypt password hashing", () => {
    it("hashes and verifies passwords asynchronously", async () => {
      const hash = await hashPasswordAsync("CorrectHorseBatteryStaple!");
      expect(await verifyPasswordAsync("CorrectHorseBatteryStaple!", hash)).toBe(true);
      expect(await verifyPasswordAsync("WrongPassword!", hash)).toBe(false);
      await expect(runDummyPasswordCheck("anything")).resolves.toBeUndefined();
    });
  });

  // H-4 & M-9: AuthError status classification
  describe("H-4 & M-9: Structured AuthError classification", () => {
    it("distinguishes 401 AUTH_REQUIRED and 403 EMAIL_NOT_VERIFIED", () => {
      const unauth = new AuthError("AUTH_REQUIRED", 401);
      const unverified = new AuthError("EMAIL_VERIFICATION_REQUIRED", 403);
      expect(isAuthError(unauth)).toBe(true);
      expect(isAuthRequiredError(unauth)).toBe(true);
      expect(isAuthError(unverified)).toBe(true);
      expect(unverified.status).toBe(403);
      expect(isAuthRequiredError(unverified)).toBe(false);
    });
  });

  // L-1: Magic-byte verification for uploaded product images
  describe("L-1: Magic-byte image signature verification", () => {
    it("detects valid PNG, JPEG, GIF, and WebP magic bytes", () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const gif = Buffer.from("GIF89a000000", "ascii");
      const webp = Buffer.from("RIFF1234WEBP", "ascii");

      expect(detectImageExtensionFromBytes(png)).toBe("png");
      expect(detectImageExtensionFromBytes(jpg)).toBe("jpg");
      expect(detectImageExtensionFromBytes(gif)).toBe("gif");
      expect(detectImageExtensionFromBytes(webp)).toBe("webp");
    });

    it("rejects HTML/SVG disguised with image MIME types", () => {
      const html = Buffer.from("<html><script>alert(1)</script></html>", "utf8");
      const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>", "utf8");
      expect(detectImageExtensionFromBytes(html)).toBeNull();
      expect(detectImageExtensionFromBytes(svg)).toBeNull();
    });
  });

  // Route, UI, Deploy, and CI static security invariants
  describe("Route, UI, Deploy & CI hardening invariants", () => {
    it("H-1: wallet-pay restricts relay to demo testnet orders with explicit opt-in and fails closed 503", () => {
      const src = readRepoFile("src/app/api/checkout/[slug]/wallet-pay/route.ts");
      expect(src).toContain("isDemoOrder &&");
      expect(src).toContain("isTestnetOrDevnet &&");
      expect(src).toContain('process.env.CARTLY_ALLOW_TESTNET_RELAY === "true"');
      expect(src).toContain("status: 503");
    });

    it("H-2: mint-spore verifies buyer download token or owning merchant and uses atomic PENDING lock", () => {
      const src = readRepoFile("src/app/api/orders/[orderId]/mint-spore/route.ts");
      expect(src).toContain("verifyBuyerDownloadToken");
      expect(src).toContain('sporeTxHash: "PENDING"');
      expect(src).not.toContain("err instanceof Error\n            ? err.message");
    });

    it("H-3: checkout recover never rotates downloadTokenHash or leaks order secrets", () => {
      const src = readRepoFile("src/app/api/checkout/[slug]/recover/route.ts");
      expect(src).not.toContain("generateBuyerDownloadToken");
      expect(src).not.toContain("downloadToken:");
      expect(src).not.toContain("invoiceString:");
    });

    it("M-6 & L-3: hosted-checkout forces application/octet-stream for decrypted Blobs and avoids wildcard postMessage", () => {
      const src = readRepoFile("src/components/checkout/hosted-checkout.tsx");
      expect(src).not.toContain('type: unlock.fileMimeType || "application/octet-stream"');
      expect(src).toContain("window.location.origin");
      expect(src).not.toMatch(/postMessage\([\s\S]{0,200}"\*"\s*\)/);
    });

    it("M-7: product PATCH never spreads raw Prisma model (no encryptedFek/encryptedBlobKey leak)", () => {
      const src = readRepoFile("src/app/api/products/[id]/route.ts");
      expect(src).not.toContain("...updated");
    });

    it("M-8 & L-5: Dockerfile runs non-root without --accept-data-loss, compose binds loopback, CI pins SHAs", () => {
      const dockerfile = readRepoFile("deploy/Dockerfile");
      expect(dockerfile).toContain("USER node");
      expect(dockerfile).not.toContain("--accept-data-loss");

      const compose = readRepoFile("deploy/docker-compose.vps.yml");
      expect(compose).toContain('127.0.0.1:${CARTLY_WEB_PORT:-34180}:3000');

      const ci = readRepoFile(".github/workflows/ci.yml");
      expect(ci).toContain("permissions:\n  contents: read");
      expect(ci).not.toContain("actions/checkout@v4");
      expect(ci).not.toContain("actions/setup-node@v4");
    });
  });
});
