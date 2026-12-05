import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getEncryptedBlob } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await context.params;
    const order = await db.order.findUnique({
      where: { id: orderId },
      include: { product: true },
    });

    if (!order || order.productType !== "DIGITAL") {
      return NextResponse.json(
        { error: "Digital order not found" },
        { status: 404 }
      );
    }

    if (order.status !== "PAID") {
      return NextResponse.json(
        { error: "Encrypted payload is locked until Fiber payment settles" },
        { status: 402 }
      );
    }

    if (!order.product.encryptedBlobKey) {
      return NextResponse.json(
        { error: "Encrypted blob missing" },
        { status: 500 }
      );
    }

    const bytes = await getEncryptedBlob(order.product.encryptedBlobKey);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch encrypted blob";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
