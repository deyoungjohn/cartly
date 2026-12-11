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
        email: merchant.email,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        fiberNodePubkey: merchant.fiberNodePubkey,
        emailVerified: merchant.emailVerified,
      },
    });
  } catch (err) {
    console.error("GET /api/auth/session failed:", err);
    return NextResponse.json(
      { error: "Failed to load session" },
      { status: 500 }
    );
  }
}
