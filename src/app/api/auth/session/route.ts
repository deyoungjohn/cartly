import { NextResponse } from "next/server";
import { getActiveMerchant } from "@/lib/merchant-session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    return NextResponse.json({
      authenticated: !isDemo,
      isDemo,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        fiberNodePubkey: merchant.fiberNodePubkey,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load session" },
      { status: 500 }
    );
  }
}
