import { describe, expect, it } from "vitest";
import {
  buildPayoutsSnapshotFromRecords,
  isFiberInvoice,
  isFiberNodePubkey,
  parsePayoutCsvLines,
  type PayoutRecord,
} from "@/lib/payouts/server";

describe("Fiber payouts CSV validation & DB aggregation", () => {
  it("validates Fiber invoices and node pubkeys cleanly", () => {
    const pubkey = `02${"a".repeat(64)}`;
    const invoice = `fibt1${"q".repeat(40)}`;

    expect(isFiberNodePubkey(pubkey)).toBe(true);
    expect(isFiberInvoice(invoice)).toBe(true);

    const parsed = parsePayoutCsvLines(`${invoice},CKB,12.5\n${pubkey},RUSD,25`);
    expect(parsed.error).toBeUndefined();
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].asset).toBe("CKB");
    expect(parsed.items[0].amountDisplay).toBe("12.50");
    expect(parsed.items[1].asset).toBe("RUSD");
    expect(parsed.items[1].amountDisplay).toBe("25.00");

    const invalid = parsePayoutCsvLines("not-a-valid-recipient,CKB,10");
    expect(invalid.error).toMatch(/recipient/i);
  });

  it("aggregates completed, waiting, and failed payouts by native asset", () => {
    const anchor = new Date("2026-12-10T18:00:00.000Z");
    const records: PayoutRecord[] = [
      {
        id: "pay_1",
        recipient: `fibt1${"q".repeat(40)}`,
        asset: "CKB",
        amountDisplay: "15.00",
        kind: "PAYOUT",
        status: "COMPLETED",
        paymentHash: `0x${"9".repeat(64)}`,
        feeDisplay: "0x0",
        errorMessage: null,
        executedAt: new Date("2026-12-10T12:00:00.000Z"),
        createdAt: new Date("2026-12-10T11:55:00.000Z"),
      },
      {
        id: "pay_2",
        recipient: `02${"b".repeat(64)}`,
        asset: "RUSD",
        amountDisplay: "8.50",
        kind: "REFUND",
        status: "WAITING",
        paymentHash: null,
        feeDisplay: null,
        errorMessage: null,
        executedAt: null,
        createdAt: new Date("2026-12-10T13:00:00.000Z"),
      },
    ];

    const snap = buildPayoutsSnapshotFromRecords(records, true, anchor);
    expect(snap.usingCustomFnn).toBe(true);
    expect(snap.pending).toBe(1);
    expect(snap.completed).toBe(1);
    expect(snap.failed).toBe(0);
    expect(snap.sentByAsset).toEqual({ CKB: 15, RUSD: 0 });
    expect(snap.periods["7d"].count).toBe(1);
    expect(snap.periods["7d"].sentByAsset).toEqual({ CKB: 15, RUSD: 0 });
  });
});
