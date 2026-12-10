import { describe, expect, it } from "vitest";
import { ccc } from "@ckb-ccc/core";

describe("Pudge testnet xUDT stablecoin encoding", () => {
  it("encodes 10,000.00 tokens (8 decimals) as 16-byte little-endian uint128", () => {
    const decimals = BigInt(100_000_000);
    const amountBaseUnits = BigInt(10_000) * decimals; // 1_000_000_000_000
    const bytes = ccc.numLeToBytes(amountBaseUnits, 16);

    expect(bytes.length).toBe(16);
    expect(ccc.numFromBytes(bytes)).toBe(amountBaseUnits);
  });

  it("constructs standard 36-byte xUDT args (32-byte lock hash + 4-byte zero flags)", () => {
    const mockLockHash =
      "0x" + "ab".repeat(32);
    const xudtArgs = `${mockLockHash}00000000`;

    expect(xudtArgs.length).toBe(2 + 72); // 0x + 36 bytes (72 hex chars)
    expect(xudtArgs.endsWith("00000000")).toBe(true);
  });
});
