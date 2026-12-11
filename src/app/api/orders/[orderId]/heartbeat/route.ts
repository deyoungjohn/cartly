import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isValidHeartbeatStage } from "@/lib/checkout/state";
import {
  extractDownloadTokenFromRequest,
  verifyBuyerDownloadToken,
} from "@/lib/crypto/download-token";

export const runtime = "nodejs";

function safeKeyEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      stage?: unknown;
      idempotencyKey?: unknown;
    };

    if (!isValidHeartbeatStage(body.stage)) {
      return NextResponse.json(
        { error: "Invalid checkout heartbeat stage" },
        { status: 400 }
      );
    }

    const order = await db.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        idempotencyKey: true,
        downloadTokenHash: true,
        checkoutStage: true,
      },
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const suppliedKey =
      typeof body.idempotencyKey === "string"
        ? body.idempotencyKey.trim()
        : req.headers.get("idempotency-key")?.trim() ?? "";

    const keyAuthorized =
      suppliedKey.length > 0 && Boolean(order.idempotencyKey) && safeKeyEqual(suppliedKey, order.idempotencyKey!);
    const tokenAuthorized = verifyBuyerDownloadToken(
      extractDownloadTokenFromRequest(req, order.id),
      order.downloadTokenHash
    );

    if (!keyAuthorized && !tokenAuthorized) {
      return NextResponse.json(
        { error: "Unauthorized checkout heartbeat" },
        { status: 403 }
      );
    }

    const nextStage =
      order.status === "PAID" || order.checkoutStage === "completed"
        ? "completed"
        : body.stage;

    const now = new Date();
    await db.order.update({
      where: { id: order.id },
      data: {
        checkoutStage: nextStage,
        checkoutHeartbeatAt: now,
      },
    });

    return NextResponse.json({
      ok: true,
      orderId: order.id,
      checkoutStage: nextStage,
      checkoutHeartbeatAt: now.toISOString(),
    });
  } catch (err) {
    console.error("POST /api/orders/[orderId]/heartbeat failed:", err);
    return NextResponse.json(
      { error: "Failed to persist checkout heartbeat" },
      { status: 500 }
    );
  }
}
