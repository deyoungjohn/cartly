import { describe, expect, it } from "vitest";
import {
  getRegistrationWalletAddress,
  isWalletRegisteredMerchant,
} from "@/lib/merchant-session";

describe("Unified merchant wallet roles (authWalletAddress vs walletAddress)", () => {
  it("returns authWalletAddress as the immutable registration wallet even after payout walletAddress changes", () => {
    const merchant = {
      passwordHash: "wallet-authenticated",
      authWalletAddress: "0x1111111111111111111111111111111111111111",
      walletAddress: "0x2222222222222222222222222222222222222222",
    };

    expect(isWalletRegisteredMerchant(merchant)).toBe(true);
    expect(getRegistrationWalletAddress(merchant)).toBe(
      "0x1111111111111111111111111111111111111111"
    );
  });

  it("falls back to legacy walletAddress when authWalletAddress has not been backfilled yet", () => {
    const legacyWalletMerchant = {
      passwordHash: "wallet-authenticated",
      authWalletAddress: null,
      walletAddress: "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg",
    };

    expect(isWalletRegisteredMerchant(legacyWalletMerchant)).toBe(true);
    expect(getRegistrationWalletAddress(legacyWalletMerchant)).toBe(
      "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg"
    );
  });

  it("does not treat email-registered merchants with a payout wallet as wallet-registered", () => {
    const emailMerchant = {
      passwordHash: "scrypt$abc$def",
      authWalletAddress: null,
      walletAddress: "0x3333333333333333333333333333333333333333",
    };

    expect(isWalletRegisteredMerchant(emailMerchant)).toBe(false);
    expect(getRegistrationWalletAddress(emailMerchant)).toBeNull();
  });
});
