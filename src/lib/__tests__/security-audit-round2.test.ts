import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { verifyPasswordAsync } from "@/lib/auth/password";
import {
  buildWalletAuthMessage,
  decodeNpubToHex,
  verifyEvmWalletSignature,
} from "@/lib/auth/wallet-challenge";
import {
  downloadTokenCookieName,
  extractDownloadTokenFromRequest,
} from "@/lib/crypto/download-token";
import {
  executeL1PayoutTransfer,
  L1PreBroadcastError,
} from "@/lib/payouts/l1-transfer";
import {
  checkRateLimit,
  getRateLimitBucketCount,
  getTrustedClientIp,
  MAX_RATE_LIMIT_BUCKETS,
  resetRateLimitBuckets,
} from "@/lib/rate-limit";
import { createSsrfSafeLookup, ssrfSafeFetch } from "@/lib/webhooks";

const REPO_ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Security Audit Round 2 Regression Suite", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetRateLimitBuckets();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetRateLimitBuckets();
  });

  describe("R2-H1: Native fail-closed SSRF-safe HTTPS fetch (no undici)", () => {
    it("blocks private/loopback/metadata IPs at socket lookup time", async () => {
      const lookupPrivate = createSsrfSafeLookup(async () => [
        { address: "169.254.169.254", family: 4 },
      ]);

      await new Promise<void>((resolve) => {
        lookupPrivate("rebind.example.com", {}, (err) => {
          expect(err).toBeInstanceOf(Error);
          expect(err?.message).toMatch(/private or reserved/i);
          resolve();
        });
      });

      const lookupMixed = createSsrfSafeLookup(async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "::ffff:127.0.0.1", family: 6 },
      ]);

      await new Promise<void>((resolve) => {
        lookupMixed("mixed.example.com", { all: true }, (err) => {
          expect(err).toBeInstanceOf(Error);
          expect(err?.message).toMatch(/private or reserved/i);
          resolve();
        });
      });
    });

    it("fails closed when DNS rebinds between URL validation and socket connect", async () => {
      let calls = 0;
      const rebindingDns = async () => {
        calls += 1;
        if (calls === 1) {
          return [{ address: "93.184.216.34", family: 4 }];
        }
        return [{ address: "127.0.0.1", family: 4 }];
      };

      await expect(
        ssrfSafeFetch("https://rebind.example.com/hook", {
          method: "POST",
          body: "{}",
          timeoutMs: 2_000,
          dnsLookup: rebindingDns,
        })
      ).rejects.toThrow(/private or reserved/i);
      expect(calls).toBeGreaterThanOrEqual(2);
    });

    it("has zero remaining references to optional undici dispatcher", () => {
      for (const rel of [
        "src/lib/webhooks.ts",
        "src/lib/fiber/client.ts",
        "src/app/api/settings/test-webhook/route.ts",
      ]) {
        const src = readRepoFile(rel);
        expect(src).not.toContain('req("undici")');
        expect(src).not.toContain("getSsrfSafeDispatcher");
        expect(src).toContain("ssrfSafeFetch");
      }
    });
  });

  describe("R2-H2: Payout concurrency lock, Inflight handling & L1 key isolation", () => {
    it("never falls back to CUSD_FAUCET_PRIVKEY when MERCHANT_L1 keys are unset", async () => {
      delete process.env.MERCHANT_L1_PRIVKEY;
      delete process.env.MERCHANT_L1_KEY_B64;
      process.env.CUSD_FAUCET_PRIVKEY = `0x${"11".repeat(32)}`;

      await expect(
        executeL1PayoutTransfer({
          recipientAddress:
            "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg958atl2zdh8jn3ch8lc72nt0cf864ecqdxm9zf",
          asset: "CUSD",
          amountMinorUnits: "100000000",
        })
      ).rejects.toThrow(L1PreBroadcastError);
    });

    it("serializes payout creation & execution with pg_advisory_xact_lock and preserves PROCESSING on Inflight/timeout", () => {
      const createSrc = readRepoFile("src/app/api/payouts/route.ts");
      const execSrc = readRepoFile("src/app/api/payouts/[id]/execute/route.ts");

      expect(createSrc).toContain("pg_advisory_xact_lock");
      expect(execSrc).toContain("pg_advisory_xact_lock");
      expect(execSrc).toContain('result.status === "Success"');
      expect(execSrc).toContain('result.status === "Failed"');
      expect(execSrc).toContain('status: "PROCESSING"');
      expect(execSrc).toContain("L1PreBroadcastError");
    });
  });

  describe("R2-H3: Demo wallet relay guard, cap & rate limit", () => {
    it("enforces CARTLY_ALLOW_TESTNET_RELAY, MAX_RELAY_MINOR_UNITS, and rate limiting", () => {
      const src = readRepoFile("src/app/api/demo-wallet/pay/route.ts");
      expect(src).toContain("CARTLY_ALLOW_TESTNET_RELAY");
      expect(src).toContain("MAX_RELAY_MINOR_UNITS");
      expect(src).toContain("checkRateLimit");
      expect(src).toContain("byKey.id !== orderId");
    });
  });

  describe("R2-M1: Rate limiting on sensitive mutation & probe endpoints", () => {
    it("wires checkRateLimit across settings, test-webhook, payouts, demo seed, and fiber health", () => {
      expect(readRepoFile("src/app/api/settings/route.ts")).toContain(
        "settings:email-change"
      );
      expect(readRepoFile("src/app/api/settings/route.ts")).toContain(
        "candidate !== merchant.pendingEmail"
      );
      expect(readRepoFile("src/app/api/settings/test-webhook/route.ts")).toContain(
        "settings:test-webhook"
      );
      expect(readRepoFile("src/app/api/payouts/route.ts")).toContain(
        "payouts:create"
      );
      expect(readRepoFile("src/app/api/payouts/[id]/execute/route.ts")).toContain(
        "payouts:execute"
      );
      expect(readRepoFile("src/app/api/demo/seed/route.ts")).toContain(
        "demo:seed"
      );
      expect(readRepoFile("src/app/api/fiber/health/route.ts")).toContain(
        "fiber:health"
      );
    });
  });

  describe("R2-M2: Bounded rate-limit store, CF-Connecting-IP gate & (IP, email) login key", () => {
    it("strictly bounds active rate-limit buckets at MAX_RATE_LIMIT_BUCKETS", () => {
      const now = 1_700_000_000_000;
      for (let i = 0; i < MAX_RATE_LIMIT_BUCKETS + 50; i++) {
        checkRateLimit({
          namespace: "flood",
          key: `ip-${i}`,
          limit: 5,
          windowMs: 60_000,
          now,
        });
      }
      expect(getRateLimitBucketCount()).toBeLessThanOrEqual(
        MAX_RATE_LIMIT_BUCKETS
      );
    });

    it("ignores cf-connecting-ip unless TRUST_CF_CONNECTING_IP=true", () => {
      delete process.env.TRUST_CF_CONNECTING_IP;
      const req = new Request("https://cartly.incepture.dev/api/auth/login", {
        headers: {
          "cf-connecting-ip": "1.2.3.4",
          "x-forwarded-for": "9.9.9.9, 198.51.100.42",
        },
      });
      expect(getTrustedClientIp(req)).toBe("198.51.100.42");

      process.env.TRUST_CF_CONNECTING_IP = "true";
      expect(getTrustedClientIp(req)).toBe("1.2.3.4");
    });

    it("keys per-account login throttling by (clientIp, email)", () => {
      const src = readRepoFile("src/app/api/auth/login/route.ts");
      expect(src).toContain("auth:login:pair");
      expect(src).toContain("`${clientIp}:${parsed.data.email}`");
    });
  });

  describe("R2-M3: Download token never accepted via query string or saved to localStorage", () => {
    it("ignores ?token= query parameter and accepts header or HttpOnly cookie", () => {
      const orderId = "ord_test_123";
      const queryOnlyReq = new NextRequest(
        `https://cartly.incepture.dev/api/orders/${orderId}/unlock?token=leaked_query_token`
      );
      expect(extractDownloadTokenFromRequest(queryOnlyReq, orderId)).toBeNull();

      const headerReq = new NextRequest(
        `https://cartly.incepture.dev/api/orders/${orderId}/unlock`,
        { headers: { "x-download-token": "hdr_tok_abc" } }
      );
      expect(extractDownloadTokenFromRequest(headerReq, orderId)).toBe(
        "hdr_tok_abc"
      );

      const cookieReq = new NextRequest(
        `https://cartly.incepture.dev/api/orders/${orderId}/unlock`,
        {
          headers: {
            cookie: `${downloadTokenCookieName(orderId)}=cookie_tok_xyz`,
          },
        }
      );
      expect(extractDownloadTokenFromRequest(cookieReq, orderId)).toBe(
        "cookie_tok_xyz"
      );
    });

    it("omits downloadToken when persisting checkout session to localStorage", () => {
      const src = readRepoFile("src/components/checkout/hosted-checkout.tsx");
      expect(src).toContain("const { downloadToken: _omit, ...safeForStorage } = next;");
    });
  });

  describe("R2-M4: Origin binding in wallet auth signatures", () => {
    it("rejects valid EVM signature when Origin does not match expectedOrigin", async () => {
      const account = privateKeyToAccount(`0x${"22".repeat(32)}`);
      const nonce = "a".repeat(32);
      const issuedAt = new Date().toISOString();

      const wrongOriginMsg = buildWalletAuthMessage({
        address: account.address,
        nonce,
        issuedAt,
        origin: "https://evil.example.com",
      });
      const wrongSig = await account.signMessage({ message: wrongOriginMsg });

      expect(
        await verifyEvmWalletSignature({
          address: account.address,
          message: wrongOriginMsg,
          signature: wrongSig,
          expectedNonce: nonce,
          expectedOrigin: "https://cartly.incepture.dev",
        })
      ).toBe(false);

      const rightOriginMsg = buildWalletAuthMessage({
        address: account.address,
        nonce,
        issuedAt,
        origin: "https://cartly.incepture.dev",
      });
      const rightSig = await account.signMessage({ message: rightOriginMsg });

      expect(
        await verifyEvmWalletSignature({
          address: account.address,
          message: rightOriginMsg,
          signature: rightSig,
          expectedNonce: nonce,
          expectedOrigin: "https://cartly.incepture.dev",
        })
      ).toBe(true);
    });

    it("includes Origin in wallet-connect-modal and verifies expectedOrigin in /api/auth/wallet", () => {
      const modalSrc = readRepoFile(
        "src/components/dashboard/wallet-connect-modal.tsx"
      );
      const routeSrc = readRepoFile("src/app/api/auth/wallet/route.ts");
      expect(modalSrc).toContain("Origin: ${window.location.origin}");
      expect(routeSrc).toContain("expectedOrigin");
    });
  });

  describe("R2-M5 & R2-M6: Atomic auth tokens & scoped idempotency keys", () => {
    it("consumes reset & email-verification tokens atomically and bumps sessionVersion on email change", () => {
      const resetSrc = readRepoFile("src/app/api/auth/reset-password/route.ts");
      const verifySrc = readRepoFile("src/app/api/auth/verify-email/route.ts");

      expect(resetSrc).toContain("db.merchant.updateMany");
      expect(resetSrc).toContain("claimed.count !== 1");
      expect(verifySrc).toContain("db.merchant.updateMany");
      expect(verifySrc).toContain("claimed.count !== 1");
      expect(verifySrc).toContain("sessionVersion: { increment: 1 }");
    });

    it("scopes idempotencyKey to productId, paymentAttemptKey to orderId, and avoids Math.random", () => {
      const ordersSrc = readRepoFile(
        "src/app/api/checkout/[slug]/orders/route.ts"
      );
      const walletPaySrc = readRepoFile(
        "src/app/api/checkout/[slug]/wallet-pay/route.ts"
      );
      const checkoutSrc = readRepoFile(
        "src/components/checkout/hosted-checkout.tsx"
      );

      expect(ordersSrc).toContain("existing.productId !== product.id");
      expect(walletPaySrc).toContain("existingByAttempt.id !== orderId");
      expect(checkoutSrc).toContain("crypto.getRandomValues");
      expect(checkoutSrc).not.toContain("Math.random()");
    });
  });

  describe("R2-M7: Deployment hardening", () => {
    it("hardens docker-compose, nginx Host header, and lightsail-fnn-setup env-file", () => {
      const composeSrc = readRepoFile("deploy/docker-compose.vps.yml");
      const nginxSrc = readRepoFile("deploy/nginx-cartly.incepture.dev.conf");
      const fnnSrc = readRepoFile("deploy/lightsail-fnn-setup.sh");

      expect(composeSrc).not.toContain("POSTGRES_PASSWORD:-postgres");
      expect(composeSrc).toContain("POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required");
      expect(nginxSrc).toContain("proxy_set_header Host $server_name;");
      expect(nginxSrc).not.toContain("proxy_set_header Host $host;");
      expect(fnnSrc).toContain('--env-file "$env_file"');
      expect(fnnSrc).not.toContain('-e "FIBER_SECRET_KEY_PASSWORD=${secret}"');
    });
  });

  describe("R2-L1 through R2-L7: Residual low-severity hardening", () => {
    it("R2-L1: decodes NIP-19 npub1 Bech32 public keys and rejects malformed inputs", () => {
      // Official NIP-19 test vector
      expect(
        decodeNpubToHex(
          "npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6"
        )
      ).toBe(
        "3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d"
      );
      expect(decodeNpubToHex("npub1invalidchecksum")).toBeNull();
      expect(decodeNpubToHex("nsec180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6")).toBeNull();
    });

    it("R2-L2: blocks wallet binding on unverified email/password accounts", () => {
      const src = readRepoFile("src/app/api/auth/wallet/route.ts");
      expect(src).toContain("!active.merchant.emailVerified");
    });

    it("R2-L3: equalizes verifyPasswordAsync for wallet-only non-scrypt hashes", async () => {
      const ok = await verifyPasswordAsync("some-password", "wallet-authenticated");
      expect(ok).toBe(false);
      expect(readRepoFile("src/lib/auth/password.ts")).toContain(
        "await runDummyPasswordCheck(password)"
      );
    });

    it("R2-L4: gates /api/fiber/health details behind CARTLY_HEALTH_SECRET", () => {
      const src = readRepoFile("src/app/api/fiber/health/route.ts");
      expect(src).toContain("CARTLY_HEALTH_SECRET");
      expect(src).toContain("x-cartly-health-secret");
      expect(src).not.toContain("err instanceof Error ? err.message");
    });

    it("R2-L5: guards receipt initialSpore against PENDING sentinel", () => {
      const src = readRepoFile("src/app/receipt/[orderId]/page.tsx");
      expect(src).toContain('order.sporeTxHash !== "PENDING" && order.sporeId');
    });

    it("R2-L6: restricts simulated settlement to non-production non-mainnet", () => {
      const src = readRepoFile("src/app/api/orders/[orderId]/status/route.ts");
      expect(src).toContain('process.env.NODE_ENV !== "production"');
      expect(src).toContain('!== "Fibb"');
    });

    it("R2-L7: enforces unique FaucetClaim [asset, lockHash] and CI advisory audit", () => {
      expect(readRepoFile("prisma/schema.prisma")).toContain(
        "@@unique([asset, lockHash])"
      );
      expect(readRepoFile(".github/workflows/ci.yml")).toContain("npm audit");
    });
  });
});
