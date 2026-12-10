import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  getLivePayoutsSnapshot,
  parsePayoutCsvLines,
} from "@/lib/payouts/server";
import { requireAuthenticatedMerchant } from "@/lib/merchant-session";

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
    if (err instanceof Error && err.message === "UNAUTHORIZED_MERCHANT") {
      return NextResponse.json(
        {
          error:
            "Sign in to your merchant workspace to queue or execute Fiber payouts.",
        },
        { status: 401 }
      );
    }
    console.error("POST /api/payouts failed:", err);
    return NextResponse.json(
      { error: "Failed to create payouts" },
      { status: 500 }
    );
  }
}
