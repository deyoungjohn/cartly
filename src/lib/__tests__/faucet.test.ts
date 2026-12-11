import { describe, expect, it } from "vitest";
import {
  CUSD_DRIP_BASE_UNITS,
  CUSD_DRIP_TOKENS,
  FAUCET_ADDRESS_COOLDOWN_MS,
  FAUCET_IP_MAX_CLAIMS,
  hashClientIp,
  isValidPudgeTestnetAddress,
  maskTestnetAddress,
} from "@/lib/faucet/cusd";

describe("CUSD Testnet Faucet helpers", () => {
  it("configures a 250 CUSD drip with 8 decimals", () => {
    expect(CUSD_DRIP_TOKENS).toBe(250);
    expect(CUSD_DRIP_BASE_UNITS).toBe(25_000_000_000n);
    expect(FAUCET_ADDRESS_COOLDOWN_MS).toBe(12 * 60 * 60 * 1000);
    expect(FAUCET_IP_MAX_CLAIMS).toBe(5);
  });

  it("validates Pudge testnet ckt1... addresses and rejects mainnet/invalid addresses", () => {
    expect(
      isValidPudgeTestnetAddress(
        "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg4j8z6x92v0p8s4n2d8v6l4h3y9s3x7y5c4g8j8",
      ),
    ).toBe(true);
    expect(
      isValidPudgeTestnetAddress(
        "ckb1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg4j8z6x92v0p8s4n2d8v6l4h3y9s3x7y5c4g8j8",
      ),
    ).toBe(false);
    expect(isValidPudgeTestnetAddress("ckt1short")).toBe(false);
    expect(isValidPudgeTestnetAddress("")).toBe(false);
    expect(
      isValidPudgeTestnetAddress(
        "ckt1INVALIDUPPERCASE1234567890123456789012345678901234567890",
      ),
    ).toBe(false);
  });

  it("masks testnet addresses cleanly for public recent-claims display", () => {
    const addr =
      "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg4j8z6x92v0p8s4n2d8v6l4h3y9s3x7y5c4g8j8";
    expect(maskTestnetAddress(addr)).toBe("ckt1qzda0c…c4g8j8");
    expect(maskTestnetAddress("ckt1short")).toBe("ckt1short");
  });

  it("hashes client IPs deterministically without storing raw IPs", () => {
    const h1 = hashClientIp("203.0.113.42");
    const h2 = hashClientIp("203.0.113.42");
    const h3 = hashClientIp("198.51.100.7");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toContain("203.0.113.42");
    expect(h1.length).toBeGreaterThanOrEqual(32);
  });
});
