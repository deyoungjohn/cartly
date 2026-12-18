import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { SupportedAsset } from "@/lib/assets";
import { db } from "@/lib/db";
import {
  getAvailableBalancesMinorUnits,
  getLivePayoutsSnapshot,
  parsePayoutCsvLines,
} from "@/lib/payouts/server";
import { isAuthError, requireAuthenticatedMerchant } from "@/lib/merchant-session";

export const runtime = "nodejs";

const CreatePayoutsSchema = z.object({
  csv: z.string().trim().min(5, "Enter at least one payout line").max(16000),
});

export async function GET() {
  try {
    const snapshot = await getLivePayoutsSnapshot();
    return NextResponse.json(snapshot);
  } catch (err) {
    console.error("GET /api/payouts failed:", err);
    return NextResponse.json(
      { error: "Failed to load payouts" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const merchant = await requireAuthenticatedMerchant();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = CreatePayoutsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payout batch" },
        { status: 400 }
      );
    }

    const { items, error } = parsePayoutCsvLines(parsed.data.csv);
    if (error || items.length === 0) {
      return NextResponse.json(
        { error: error ?? "No valid payout rows found" },
        { status: 400 }
      );
    }

    // Aggregate requested minor units per asset and enforce available balance
    const requestedByAsset: Partial<Record<SupportedAsset, bigint>> = {};
    for (const item of items) {
      requestedByAsset[item.asset] =
        (requestedByAsset[item.asset] ?? BigInt(0)) + BigInt(item.amount);
    }

    const availableByAsset = await getAvailableBalancesMinorUnits(merchant.id);
    for (const [asset, requested] of Object.entries(requestedByAsset) as Array<
      [SupportedAsset, bigint]
    >) {
      if (requested > availableByAsset[asset]) {
        return NextResponse.json(
          {
            error: `Insufficient available ${asset} balance for this payout batch.`,
          },
          { status: 400 }
        );
      }
    }

    await db.payout.createMany({
      data: items.map((item) => ({
        merchantId: merchant.id,
        recipient: item.recipient,
        asset: item.asset,
        amount: item.amount,
        amountDisplay: item.amountDisplay,
        kind: item.kind,
        status: "WAITING",
      })),
    });

    const snapshot = await getLivePayoutsSnapshot();
    return NextResponse.json({ created: items.length, snapshot }, { status: 201 });
  } catch (err) {
    if (isAuthError(err)) {
      return NextResponse.json(
        {
          error:
            err.status === 403
              ? err.message
              : "Sign in to your merchant workspace to queue or execute Fiber payouts.",
        },
        { status: err.status }
      );
    }
    console.error("POST /api/payouts failed:", err);
    return NextResponse.json(
      { error: "Failed to create payouts" },
      { status: 500 }
    );
  }
}
