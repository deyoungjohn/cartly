import { describe, expect, it } from "vitest";
import {
  buildDynamicDateLabels,
  formatAssetTotals,
} from "@/lib/dashboard/mock-data";
import {
  buildOverviewSnapshotFromOrders,
  type DashboardOrderRecord,
} from "@/lib/dashboard/server-data";

describe("dashboard metrics & asset-native revenue formatting", () => {
  it("never prefixes CKB revenue with a USD dollar sign", () => {
    expect(formatAssetTotals({ CKB: 20, RUSD: 0 })).toBe("20 CKB");
    expect(formatAssetTotals({ CKB: 20.5, RUSD: 0 })).toBe("20.50 CKB");
    expect(formatAssetTotals({ CKB: 0, RUSD: 15 })).toBe("15 RUSD");
    expect(formatAssetTotals({ CKB: 20, RUSD: 15.25 })).toBe(
      "15.25 RUSD · 20 CKB"
    );
    expect(formatAssetTotals({ CKB: 0, RUSD: 0 })).toBe("0 CKB");
  });

  it("generates dynamic date labels ending on the current UTC date", () => {
    const anchor = new Date("2026-12-10T15:00:00.000Z");
    const labels7d = buildDynamicDateLabels("7d", anchor);
    expect(labels7d).toHaveLength(7);
    expect(labels7d[0]).toBe("Dec 4");
    expect(labels7d[6]).toBe("Dec 10");

    const labels30d = buildDynamicDateLabels("30d", anchor);
    expect(labels30d).toHaveLength(6);
    expect(labels30d[5]).toBe("Dec 10");
  });

  it("populates live chart series, heatmap, and Fiber asset breakdown from real orders", () => {
    const anchor = new Date("2026-12-10T18:00:00.000Z");
    const orders: DashboardOrderRecord[] = [
      {
        id: "ord_1",
        product: { title: "SEA Fintech UI Kit" },
        productType: "DIGITAL",
        asset: "CKB",
        amountDisplay: "20",
        status: "PAID",
        fulfillmentStatus: "DELIVERED_CRYPTOGRAPHICALLY",
        paymentHash: "0x" + "1".repeat(64),
        createdAt: new Date("2026-12-10T12:00:00.000Z"),
        paidAt: new Date("2026-12-10T12:01:00.000Z"),
      },
      {
        id: "ord_2",
        product: { title: "Fiber Commerce Playbook" },
        productType: "DIGITAL",
        asset: "RUSD",
        amountDisplay: "12.50",
        status: "PAID",
        fulfillmentStatus: "DELIVERED_CRYPTOGRAPHICALLY",
        paymentHash: "0x" + "2".repeat(64),
        createdAt: new Date("2026-12-09T10:00:00.000Z"),
        paidAt: new Date("2026-12-09T10:02:00.000Z"),
      },
      {
        id: "ord_3",
        product: { title: "SEA Fintech UI Kit" },
        productType: "DIGITAL",
        asset: "CKB",
        amountDisplay: "20",
        status: "EXPIRED",
        fulfillmentStatus: "AWAITING_PAYMENT",
        paymentHash: "0x" + "3".repeat(64),
        createdAt: new Date("2026-12-10T09:00:00.000Z"),
        paidAt: null,
      },
    ];

    const snapshot = buildOverviewSnapshotFromOrders(orders, anchor, undefined, 3);

    // Asset-native revenue totals (never conflated into fake USD)
    expect(snapshot.periods["7d"].revenueByAsset).toEqual({
      CKB: 20,
      RUSD: 12.5,
    });
    expect(snapshot.kpis.revenueByAsset).toEqual({ CKB: 20, RUSD: 12.5 });
    expect(snapshot.kpis.paidPayments).toBe(2);
    expect(snapshot.kpis.digitalUnlocks).toBe(2);
    expect(snapshot.kpis.activeProducts).toBe(3);

    // Live 30-day asset breakdown is populated
    expect(snapshot.assets).toHaveLength(2);
    expect(snapshot.assets.map((a) => a.asset).sort()).toEqual(["CKB", "RUSD"]);

    // Live heatmap counts real settled sales
    expect(snapshot.heatmap.total).toBe(2);
    const activeCells = snapshot.heatmap.weeks
      .flat()
      .filter((day) => day && day.level > 0);
    expect(activeCells).toHaveLength(2);

    // Live 7d series captures created & paid counts on Dec 9 and Dec 10
    const dec10 = snapshot.periods["7d"].series.find((p) => p.label === "Dec 10");
    expect(dec10).toBeDefined();
    expect(dec10?.created).toBe(2);
    expect(dec10?.paid).toBe(1);
    expect(dec10?.ckb).toBe(20);
  });
});
