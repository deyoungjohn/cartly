import { describe, expect, it } from "vitest";
import {
  formatShortWallet,
  isValidWalletAddress,
  normalizeWalletAddress,
  signMerchantSessionToken,
  verifyMerchantSessionToken,
} from "@/lib/merchant-session";

describe("merchant-session helpers", () => {
  it("signs and verifies merchant session tokens and rejects tampering", () => {
    const token = signMerchantSessionToken("cm123merchant456");
    expect(verifyMerchantSessionToken(token)).toBe("cm123merchant456");

    // Tampered merchantId
    const [, sig] = token.split(".");
    expect(verifyMerchantSessionToken(`cm999attacker.${sig}`)).toBeNull();
    expect(verifyMerchantSessionToken("malformed-token")).toBeNull();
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
    expect(
      isValidWalletAddress(
        "02" + "a".repeat(64)
      )
    ).toBe(true);
    expect(isValidWalletAddress("not-a-wallet")).toBe(false);
  });

  it("normalizes EVM addresses to lowercase and formats short labels", () => {
    const evm = "0xAbCdEf0123456789012345678901234567890aBc";
    expect(normalizeWalletAddress(evm)).toBe(evm.toLowerCase());
    expect(formatShortWallet(evm.toLowerCase())).toBe("0xabcd…0abc");
    expect(formatShortWallet(null)).toBe("Demo Workspace");
  });
});
