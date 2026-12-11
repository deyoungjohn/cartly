import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  downloadTokenCookieName,
  generateBuyerDownloadToken,
} from "@/lib/crypto/download-token";

export const runtime = "nodejs";

const recoverSchema = z.object({
  email: z.string().trim().email("Enter the email address used at checkout"),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = recoverSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Valid email is required" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const product = await db.product.findUnique({
      where: { slug },
      select: { id: true, slug: true, type: true },
    });
    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const now = new Date();

    // 1. Look for the most recent active, unexpired PENDING checkout for this buyer
    const pendingOrder = await db.order.findFirst({
      where: {
        productId: product.id,
        buyerEmail: { equals: email, mode: "insensitive" },
        status: "PENDING",
        checkoutStage: { not: "completed" },
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: "desc" },
    });

    if (pendingOrder) {
      // For an unpaid DIGITAL order recovered onto a new device, rotate the
      // buyer download token so the recovered device can decrypt upon payment.
      let rotatedToken: string | undefined;
      if (product.type === "DIGITAL") {
        const fresh = generateBuyerDownloadToken();
        rotatedToken = fresh.token;
        await db.order.update({
          where: { id: pendingOrder.id },
          data: {
            downloadTokenHash: fresh.tokenHash,
            checkoutHeartbeatAt: now,
          },
        });
      } else {
        await db.order.update({
          where: { id: pendingOrder.id },
          data: { checkoutHeartbeatAt: now },
        });
      }

      const res = NextResponse.json({
        found: true,
        status: "PENDING",
        orderId: pendingOrder.id,
        orderIdempotencyKey: pendingOrder.idempotencyKey,
        invoiceString: pendingOrder.invoiceString,
        paymentHash: pendingOrder.paymentHash,
        expiresAt: pendingOrder.expiresAt.toISOString(),
        checkoutStage: pendingOrder.checkoutStage,
        checkoutHeartbeatAt:
          pendingOrder.checkoutHeartbeatAt?.toISOString() ?? now.toISOString(),
        downloadToken: rotatedToken,
      });

      if (rotatedToken) {
        res.cookies.set(downloadTokenCookieName(pendingOrder.id), rotatedToken, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: `/api/orders/${pendingOrder.id}`,
          maxAge: 60 * 60 * 24 * 7,
        });
      }

      return res;
    }

    // 2. Otherwise check if the buyer already completed payment in the last 24h
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const paidOrder = await db.order.findFirst({
      where: {
        productId: product.id,
        buyerEmail: { equals: email, mode: "insensitive" },
        status: "PAID",
        paidAt: { gte: since },
      },
      orderBy: { paidAt: "desc" },
      select: {
        id: true,
        paidAt: true,
        paymentHash: true,
      },
    });

    if (paidOrder) {
      return NextResponse.json({
        found: true,
        status: "PAID",
        orderId: paidOrder.id,
        paidAt: paidOrder.paidAt?.toISOString() ?? null,
        paymentHash: paidOrder.paymentHash,
        receiptUrl: `/receipt/${paidOrder.id}`,
      });
    }

    return NextResponse.json({
      found: false,
      message:
        "No active or recently settled checkout was found for that email on this product.",
    });
  } catch (err) {
    console.error("POST /api/checkout/[slug]/recover failed:", err);
    return NextResponse.json(
      { error: "Failed to look up checkout session" },
      { status: 500 }
    );
  }
}
