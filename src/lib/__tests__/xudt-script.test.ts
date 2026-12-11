import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ccc } from "@ckb-ccc/core";
import { decryptFiberKeyBytes } from "../../../scripts/issue-testnet-xudt";

describe("Pudge testnet CUSD xUDT stablecoin encoding & Fiber key decryption", () => {
  it("encodes 10,000.00 CUSD (8 decimals) as 16-byte little-endian uint128", () => {
    const decimals = BigInt(100_000_000);
    const amountBaseUnits = BigInt(10_000) * decimals;
    const bytes = ccc.numLeToBytes(amountBaseUnits, 16);

    expect(bytes.length).toBe(16);
    expect(ccc.numFromBytes(bytes)).toBe(amountBaseUnits);
  });

  it("constructs standard 36-byte xUDT args (32-byte lock hash + 4-byte zero flags)", () => {
    const mockLockHash = "0x" + "ab".repeat(32);
    const xudtArgs = `${mockLockHash}00000000`;

    expect(xudtArgs.length).toBe(2 + 72);
    expect(xudtArgs.endsWith("00000000")).toBe(true);
  });

  it("decrypts Fiber v0 encrypted ckb/key (scrypt + AES-256-GCM) to 32-byte hex private key", () => {
    const rawKey = randomBytes(32);
    const password = "test-fiber-password-123";
    const salt = randomBytes(16);
    const nonce = randomBytes(12);
    const derived = scryptSync(Buffer.from(password, "utf8"), salt, 32, {
      N: 32768,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    const cipher = createCipheriv("aes-256-gcm", derived, nonce);
    const encrypted = Buffer.concat([cipher.update(rawKey), cipher.final()]);
    const tag = cipher.getAuthTag();
    const fiberFile = Buffer.concat([
      Buffer.from([0]),
      salt,
      nonce,
      encrypted,
      tag,
    ]);

    const recovered = decryptFiberKeyBytes(fiberFile, password);
    expect(recovered).toBe(`0x${rawKey.toString("hex")}`);
  });
});

describe("Sapa USD (SUSD) & CartlyUSD (CUSD) integration", () => {
  it("resolves verified Pudge SUSD & CUSD xUDT scripts and 8-decimal formatting", async () => {
    const { PUDGE_SUSD_UDT_SCRIPT, PUDGE_CUSD_UDT_SCRIPT } = await import("@/lib/assets");
    const { getConfiguredUdtScript } = await import("@/lib/fiber/client");
    const { decimalPriceToMinorUnits } = await import("@/lib/slug");
    const { formatAssetUnits } = await import("@/lib/statements/csv");

    expect(getConfiguredUdtScript("SUSD")).toEqual(PUDGE_SUSD_UDT_SCRIPT);
    expect(getConfiguredUdtScript("CUSD")).toEqual(PUDGE_CUSD_UDT_SCRIPT);
    expect(getConfiguredUdtScript("CKB")).toBeUndefined();

    expect(decimalPriceToMinorUnits("2.50", "SUSD")).toBe("250000000");
    expect(decimalPriceToMinorUnits("10.00", "CUSD")).toBe("1000000000");
    expect(formatAssetUnits("500000000", "SUSD")).toBe("5.00 SUSD");
    expect(formatAssetUnits("1250000000", "CUSD")).toBe("12.50 CUSD");
  });
});
