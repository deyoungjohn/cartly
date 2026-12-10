import { NextRequest, NextResponse } from "next/server";
import {
  extractDownloadTokenFromRequest,
  verifyBuyerDownloadToken,
} from "@/lib/crypto/download-token";
import { db } from "@/lib/db";
import { getActiveMerchant } from "@/lib/merchant-session";
import { getEncryptedBlob } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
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

    const suppliedToken = extractDownloadTokenFromRequest(req, order.id);
    let authorized = verifyBuyerDownloadToken(
      suppliedToken,
      order.downloadTokenHash
    );

    if (!authorized) {
      try {
        const { merchant, isDemo } = await getActiveMerchant();
        authorized = !isDemo && merchant.id === order.merchantId;
      } catch {
        authorized = false;
      }
    }

    if (!authorized) {
      return NextResponse.json(
        { error: "Valid buyer download token is required" },
        { status: 403 }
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
    console.error("GET /api/orders/[orderId]/blob failed:", err);
    return NextResponse.json(
      { error: "Failed to fetch encrypted blob" },
      { status: 500 }
    );
  }
}
