import { describe, expect, it } from "vitest";
import {
  formatShortWallet,
  isValidWalletAddress,
  normalizeWalletAddress,
  signMerchantSessionToken,
  verifyMerchantSessionToken,
} from "@/lib/merchant-session";

describe("merchant-session helpers", () => {
  it("signs and verifies expiring versioned session tokens and rejects tampering or expiry", () => {
    const nowSec = 1_765_000_000;
    const token = signMerchantSessionToken("cm123merchant456", 3, 3600, nowSec);
    expect(verifyMerchantSessionToken(token, nowSec + 100)).toEqual({
      merchantId: "cm123merchant456",
      sessionVersion: 3,
    });

    // Expired token
    expect(verifyMerchantSessionToken(token, nowSec + 3601)).toBeNull();

    // Tampered merchantId or version
    const parts = token.split(".");
    expect(
      verifyMerchantSessionToken(`cm999attacker.${parts[1]}.${parts[2]}.${parts[3]}`, nowSec)
    ).toBeNull();
    expect(
      verifyMerchantSessionToken(`${parts[0]}.99.${parts[2]}.${parts[3]}`, nowSec)
    ).toBeNull();
    expect(verifyMerchantSessionToken("malformed-token", nowSec)).toBeNull();
  });

  it("validates EVM, CKB testnet/mainnet, and Fiber compressed pubkeys", () => {
    expect(
      isValidWalletAddress("0xAbCdEf0123456789012345678901234567890aBc")
    ).toBe(true);
    expect(
      isValidWalletAddress(
        "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqf9v2v2"
      )
    ).toBe(true);
    expect(isValidWalletAddress("02" + "a".repeat(64))).toBe(true);
    expect(isValidWalletAddress("not-a-wallet")).toBe(false);
  });

  it("normalizes EVM addresses to lowercase and formats short labels", () => {
    const evm = "0xAbCdEf0123456789012345678901234567890aBc";
    expect(normalizeWalletAddress(evm)).toBe(evm.toLowerCase());
    expect(formatShortWallet(evm.toLowerCase())).toBe("0xabcd…0abc");
    expect(formatShortWallet(null)).toBe("Demo Workspace");
  });
});
