import { NextResponse } from "next/server";
import { seedDemoStore } from "@/lib/demo-seed";

export const runtime = "nodejs";

export async function POST() {
  try {
    const { merchant, digital, stablecoinDigital } = await seedDemoStore();
    return NextResponse.json({
      ok: true,
      merchant: merchant.name,
      products: [
        { id: digital.id, slug: digital.slug, type: digital.type, title: digital.title },
        { id: stablecoinDigital.id, slug: stablecoinDigital.slug, type: stablecoinDigital.type, title: stablecoinDigital.title },
      ],
    });
  } catch (err) {
    console.error("POST /api/demo/seed failed:", err);
    return NextResponse.json({ error: "Failed to seed demo store" }, { status: 500 });
  }
}
