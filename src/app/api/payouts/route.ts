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
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const CreatePayoutsSchema = z.object({
  csv: z.string().trim().min(5, "Enter at least one payout line").max(16000),
});

class InsufficientBalanceError extends Error {
  readonly asset: SupportedAsset;
  constructor(asset: SupportedAsset) {
    super(`Insufficient available ${asset} balance for this payout batch.`);
    this.name = "InsufficientBalanceError";
    this.asset = asset;
  }
}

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
    const rl = checkRateLimit({
      namespace: "payouts:create",
      key: merchant.id,
      limit: 20,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many payout batch requests. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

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

    // Aggregate requested minor units per asset
    const requestedByAsset: Partial<Record<SupportedAsset, bigint>> = {};
    for (const item of items) {
      requestedByAsset[item.asset] =
        (requestedByAsset[item.asset] ?? BigInt(0)) + BigInt(item.amount);
    }

    // Serialize balance check + payout creation per merchant via PostgreSQL advisory lock
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payout:${merchant.id}`}))`;

      const availableByAsset = await getAvailableBalancesMinorUnits(
        merchant.id,
        undefined,
        tx
      );
      for (const [asset, requested] of Object.entries(requestedByAsset) as Array<
        [SupportedAsset, bigint]
      >) {
        if (requested > availableByAsset[asset]) {
          throw new InsufficientBalanceError(asset);
        }
      }

      await tx.payout.createMany({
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
    });

    const snapshot = await getLivePayoutsSnapshot();
    return NextResponse.json({ created: items.length, snapshot }, { status: 201 });
  } catch (err) {
    if (err instanceof InsufficientBalanceError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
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
