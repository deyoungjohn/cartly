import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import {
  buildWalletAuthMessage,
  createSignedWalletNonce,
  verifyEvmWalletSignature,
  verifySignedWalletNonce,
} from "@/lib/auth/wallet-challenge";
import {
  assertSafeWebhookUrl,
  isPrivateOrReservedIp,
} from "@/lib/webhooks";

describe("CRITICAL-1: Wallet Challenge Nonce & EIP-191 Verification", () => {
  const account = privateKeyToAccount(
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
  );
  const otherAccount = privateKeyToAccount(
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
  );

  it("validates fresh signed nonces and rejects tampered or expired nonces", () => {
    const now = 1_765_000_000_000;
    const challenge = createSignedWalletNonce(now);

    expect(verifySignedWalletNonce(challenge.cookieToken, now + 10_000)).toBe(
      challenge.nonce
    );
    // Expired (>300s)
    expect(
      verifySignedWalletNonce(challenge.cookieToken, now + 301_000)
    ).toBeNull();
    // Tampered
    const tamperedSuffix = challenge.cookieToken.endsWith("00") ? "ff" : "00";
    expect(
      verifySignedWalletNonce(
        `${challenge.cookieToken.slice(0, -2)}${tamperedSuffix}`,
        now
      )
    ).toBeNull();
  });

  it("accepts a valid EIP-191 challenge signature and rejects wrong signer or wrong nonce", async () => {
    const challenge = createSignedWalletNonce();
    const message = buildWalletAuthMessage({
      address: account.address,
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
    });
    const signature = await account.signMessage({ message });

    // Valid signature from matching wallet & nonce
    expect(
      await verifyEvmWalletSignature({
        address: account.address,
        message,
        signature,
        expectedNonce: challenge.nonce,
      })
    ).toBe(true);

    // Wrong claimed address (account takeover attempt)
    expect(
      await verifyEvmWalletSignature({
        address: otherAccount.address,
        message,
        signature,
        expectedNonce: challenge.nonce,
      })
    ).toBe(false);

    // Replayed / mismatched nonce
    expect(
      await verifyEvmWalletSignature({
        address: account.address,
        message,
        signature,
        expectedNonce: "0".repeat(32),
      })
    ).toBe(false);
  });
});

describe("CRITICAL-3: Webhook SSRF Protection", () => {
  it("classifies private, loopback, link-local, CGNAT, and IPv6 ULA addresses as unsafe", () => {
    const unsafeIps = [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.5",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
    ];
    for (const ip of unsafeIps) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }

    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isPrivateOrReservedIp("1.1.1.1")).toBe(false);
  });

  it("rejects non-HTTPS, credentials, localhost, and DNS resolving to private IPs", async () => {
    const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];
    const privateDns = async () => [{ address: "169.254.169.254", family: 4 }];

    await expect(
      assertSafeWebhookUrl("http://hooks.example.com/cartly", publicDns)
    ).rejects.toThrow(/HTTPS/i);

    await expect(
      assertSafeWebhookUrl("https://user:pass@hooks.example.com/cartly", publicDns)
    ).rejects.toThrow(/credentials/i);

    await expect(
      assertSafeWebhookUrl("https://localhost/webhook", publicDns)
    ).rejects.toThrow(/disallowed/i);

    await expect(
      assertSafeWebhookUrl("https://127.0.0.1/webhook", publicDns)
    ).rejects.toThrow(/disallowed/i);

    await expect(
      assertSafeWebhookUrl("https://rebind.attacker.example/hook", privateDns)
    ).rejects.toThrow(/disallowed/i);

    const ok = await assertSafeWebhookUrl(
      "https://hooks.merchant.example/cartly",
      publicDns
    );
    expect(ok.hostname).toBe("hooks.merchant.example");
  });
});
