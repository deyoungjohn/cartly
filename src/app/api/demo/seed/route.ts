import { NextResponse } from "next/server";
import { seedDemoStore } from "@/lib/demo-seed";

export const runtime = "nodejs";

export async function POST() {
  try {
    const { merchant, digital, physical } = await seedDemoStore();
    return NextResponse.json({
      ok: true,
      merchant: merchant.name,
      products: [
        { id: digital.id, slug: digital.slug, type: digital.type, title: digital.title },
        { id: physical.id, slug: physical.slug, type: physical.type, title: physical.title },
      ],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to seed demo store";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
