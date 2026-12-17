import { describe, expect, it } from "vitest";
import { computeLinkKeyCommitment, hasNonEmptyUrlHash, parseLinkKeyFromHash } from "@/lib/crypto/browser";
import {
  computeDemoLinkKeyCommitment,
  DEMO_DIGITAL_E2EE_LINK_KEY,
  DEMO_STABLECOIN_E2EE_LINK_KEY,
} from "@/lib/demo-seed";
import { buildOverviewSnapshotFromOrders } from "@/lib/dashboard/server-data";
import { buildPayoutsSnapshotFromRecords } from "@/lib/payouts/server";

describe("Review 2 regression fixes", () => {
  it("computes identical SHA-256 key commitments across browser and Node and rejects fake #fragment keys", async () => {
    const browserCommit = await computeLinkKeyCommitment(DEMO_DIGITAL_E2EE_LINK_KEY);
    const nodeCommit = computeDemoLinkKeyCommitment(DEMO_DIGITAL_E2EE_LINK_KEY);
    expect(browserCommit).toBe(nodeCommit);
    expect(browserCommit).toMatch(/^[a-f0-9]{64}$/);

    const fakeCommit = await computeLinkKeyCommitment("AAAAAAAAAAAAAAAAAAAAAA");
    expect(fakeCommit).not.toBe(nodeCommit);

    // Degenerate dummy fragment #AAAAAAAAAAAAAAAAAAAAAA is rejected even before commitment check
    expect(hasNonEmptyUrlHash("#AAAAAAAAAAAAAAAAAAAAAA")).toBe(true);
    expect(parseLinkKeyFromHash("#AAAAAAAAAAAAAAAAAAAAAA")).toBeNull();
    expect(parseLinkKeyFromHash(`#${DEMO_DIGITAL_E2EE_LINK_KEY}`)).toBe(DEMO_DIGITAL_E2EE_LINK_KEY);

    const stableCommit = await computeLinkKeyCommitment(DEMO_STABLECOIN_E2EE_LINK_KEY);
    expect(stableCommit).toBe(computeDemoLinkKeyCommitment(DEMO_STABLECOIN_E2EE_LINK_KEY));
    expect(stableCommit).not.toBe(nodeCommit);
  });

  it("includes all order statuses in allOrders while keeping latestPayments PAID-only, and spaces heatmap month labels", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const snap = buildOverviewSnapshotFromOrders(
      [
        {
          id: "ord_paid",
          product: { title: "Work of Art" },
          productType: "DIGITAL",
          asset: "SUSD",
          amountDisplay: "59.00",
          status: "PAID",
          fulfillmentStatus: "DELIVERED_CRYPTOGRAPHICALLY",
          paymentHash: "0x1111",
          buyerName: "Alice Buyer",
          buyerEmail: "alice@example.com",
          createdAt: new Date("2026-12-16T10:00:00Z"),
          paidAt: new Date("2026-12-16T10:01:00Z"),
        },
        {
          id: "ord_pending",
          product: { title: "Work of Art" },
          productType: "DIGITAL",
          asset: "CUSD",
          amountDisplay: "49.99",
          status: "PENDING",
          fulfillmentStatus: "AWAITING_PAYMENT",
          paymentHash: "0x2222",
          buyerName: "Bob Pending",
          buyerEmail: "bob@example.com",
          createdAt: new Date("2026-12-17T11:00:00Z"),
          paidAt: null,
        },
        {
          id: "ord_expired",
          product: { title: "Trade Like a Pro" },
          productType: "DIGITAL",
          asset: "CKB",
          amountDisplay: "999.99",
          status: "EXPIRED",
          fulfillmentStatus: "AWAITING_PAYMENT",
          paymentHash: "0x3333",
          buyerName: null,
          buyerEmail: null,
          createdAt: new Date("2026-12-15T09:00:00Z"),
          paidAt: null,
        },
      ],
      now
    );

    expect(snap.latestPayments).toHaveLength(1);
    expect(snap.latestPayments[0].id).toBe("ord_paid");
    expect(snap.latestPayments[0].buyerName).toBe("Alice Buyer");

    expect(snap.allOrders).toHaveLength(3);
    expect(snap.allOrders?.map((o) => o.status)).toEqual([
      "PAID",
      "PENDING",
      "EXPIRED",
    ]);

    // Verify no adjacent heatmap month labels collide (< 3 columns apart)
    for (let i = 1; i < snap.heatmap.months.length; i++) {
      const gap = snap.heatmap.months[i].column - snap.heatmap.months[i - 1].column;
      expect(gap).toBeGreaterThanOrEqual(3);
    }
  });

  it("separates CKB, SUSD, CUSD, and RUSD in payout series instead of lumping stablecoins into rusd", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const snap = buildPayoutsSnapshotFromRecords(
      [
        {
          id: "pay_1",
          recipient: "ckt1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
          asset: "CKB",
          amountDisplay: "100.00",
          kind: "PAYOUT",
          status: "COMPLETED",
          paymentHash: "0xaaa",
          feeDisplay: "0.001",
          errorMessage: null,
          executedAt: new Date("2026-12-17T08:00:00Z"),
          createdAt: new Date("2026-12-17T08:00:00Z"),
        },
        {
          id: "pay_2",
          recipient: "ckt1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
          asset: "CUSD",
          amountDisplay: "39.99",
          kind: "PAYOUT",
          status: "COMPLETED",
          paymentHash: "0xbbb",
          feeDisplay: "0.001",
          errorMessage: null,
          executedAt: new Date("2026-12-17T09:00:00Z"),
          createdAt: new Date("2026-12-17T09:00:00Z"),
        },
      ],
      false,
      now
    );

    const lastBucket = snap.periods["30d"].series[snap.periods["30d"].series.length - 1];
    expect(lastBucket.ckb).toBeCloseTo(100, 4);
    expect(lastBucket.cusd).toBeCloseTo(39.99, 4);
    expect(lastBucket.rusd).toBe(0);
    expect(lastBucket.susd).toBe(0);
  });
});
