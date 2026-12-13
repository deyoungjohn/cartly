import { NextResponse } from "next/server";
import {
  getMimeForImageKey,
  isValidProductImageKey,
} from "@/lib/product-images";
import { getProductImage } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  context: { params: Promise<{ key: string }> }
) {
  const { key } = await context.params;
  if (!key || !isValidProductImageKey(key)) {
    return NextResponse.json({ error: "Invalid image key" }, { status: 400 });
  }

  try {
    const bytes = await getProductImage(key);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": getMimeForImageKey(key),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Image not found" }, { status: 404 });
  }
}
