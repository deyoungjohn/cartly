import { NextRequest, NextResponse } from "next/server";
import { seedDemoStore } from "@/lib/demo-seed";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const clientIp = getTrustedClientIp(req);
    const rl = checkRateLimit({
      namespace: "demo:seed",
      key: clientIp,
      limit: 5,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many demo seed requests. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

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
