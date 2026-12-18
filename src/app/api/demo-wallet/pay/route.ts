import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isValidIdempotencyKey } from "@/lib/checkout/state";
import { createDemoBuyerFiberClient, FiberRpcError } from "@/lib/fiber/client";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

/** Maximum single-order relay value in minor units (1,000 tokens at 8 decimals). */
const MAX_RELAY_MINOR_UNITS = BigInt("100000000000");

/**
 * Idempotent Demo Wallet payment trigger.
 * Prevents double payments on network retries by claiming `paymentAttemptKey`
 * atomically in PostgreSQL before dispatching `send_payment` to Demo Buyer FNN.
 */
export async function POST(req: NextRequest) {
  try {
    const clientIp = getTrustedClientIp(req);
    const rl = checkRateLimit({
      namespace: "demo-wallet:pay",
      key: clientIp,
      limit: 20,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many demo payment attempts. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const fiberCurrency = (process.env.FIBER_CURRENCY ?? "Fibt").trim();
    const isTestnetOrDevnet = fiberCurrency === "Fibt" || fiberCurrency === "Fibd";
    if (!isTestnetOrDevnet || process.env.CARTLY_ALLOW_TESTNET_RELAY !== "true") {
      return NextResponse.json(
        {
          error:
            "Demo Fiber relay is disabled in this environment. Pay the Fiber invoice directly from your Fiber wallet.",
        },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      orderId?: string;
      idempotencyKey?: string;
    };

    const orderId = body.orderId?.trim();
    const idempotencyKey =
      req.headers.get("idempotency-key")?.trim() ||
      body.idempotencyKey?.trim() ||
      "";

    if (!orderId) {
      return NextResponse.json(
        { error: "orderId is required" },
        { status: 400 }
      );
    }

    if (!isValidIdempotencyKey(idempotencyKey)) {
      return NextResponse.json(
        {
          error:
            "Valid Idempotency-Key header (12–128 chars) is required to prevent double payments",
        },
        { status: 400 }
      );
    }

    // 1. Check if this exact payment attempt key was already processed (scoped to orderId)
    const byKey = await db.order.findUnique({
      where: { paymentAttemptKey: idempotencyKey },
    });
    if (byKey) {
      if (byKey.id !== orderId) {
        return NextResponse.json(
          { error: "Idempotency key was already used for a different order" },
          { status: 409 }
        );
      }
      return NextResponse.json({
        orderId: byKey.id,
        paymentHash: byKey.paymentHash,
        status: byKey.status,
        idempotencyReused: true,
        stage: byKey.status === "PAID" ? "paid" : "detected",
      });
    }

    // 2. Load target order
    const order = await db.order.findUnique({
      where: { id: orderId },
      include: {
        merchant: { select: { slug: true } },
        product: { select: { active: true, type: true } },
      },
    });
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (order.merchant.slug !== "nusantara-studio") {
      return NextResponse.json(
        { error: "Demo wallet is restricted to demo store orders" },
        { status: 403 }
      );
    }
    if (BigInt(order.amount) > MAX_RELAY_MINOR_UNITS) {
      return NextResponse.json(
        {
          error:
            "This order exceeds the testnet demo relay limit. Pay the Fiber invoice directly from your Fiber wallet.",
        },
        { status: 403 }
      );
    }
    if (!order.product.active) {
      return NextResponse.json(
        { error: "This product is currently paused by the merchant" },
        { status: 403 }
      );
    }
    if (order.product.type !== "DIGITAL") {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }
    if (order.status === "PAID") {
      return NextResponse.json({
        orderId: order.id,
        paymentHash: order.paymentHash,
        status: "PAID",
        idempotencyReused: true,
        stage: "paid",
      });
    }
    if (order.status !== "PENDING") {
      return NextResponse.json(
        { error: `Order is already ${order.status.toLowerCase()}.` },
        { status: 409 }
      );
    }
    if (order.expiresAt.getTime() <= Date.now()) {
      await db.order.update({
        where: { id: order.id },
        data: { status: "EXPIRED" },
      });
      return NextResponse.json(
        { error: "Invoice has expired; please refresh checkout" },
        { status: 409 }
      );
    }

    // 3. Atomic idempotency claim so concurrent retries never double-send on Fiber
    const claim = await db.order.updateMany({
      where: {
        id: order.id,
        status: "PENDING",
        paymentAttemptKey: null,
      },
      data: {
        paymentAttemptKey: idempotencyKey,
      },
    });

    if (claim.count === 0) {
      return NextResponse.json(
        {
          orderId: order.id,
          paymentHash: order.paymentHash,
          status: "PENDING",
          idempotencyReused: true,
          stage: "detected",
          message: "Payment already in flight for this order",
        },
        { status: 202 }
      );
    }

    // 4. Execute Fiber send_payment via Demo Buyer FNN (gracefully fall back if FNN daemon is offline)
    if (process.env.DEMO_BUYER_FNN_RPC_URL) {
      try {
        const buyerFnn = createDemoBuyerFiberClient();
        const customRecords =
          order.customRecordsJson && typeof order.customRecordsJson === "object"
            ? (order.customRecordsJson as Record<string, string>)
            : undefined;

        const payRes = await buyerFnn.sendPayment({
          invoice: order.invoiceString,
          custom_records: customRecords,
        });

        return NextResponse.json({
          orderId: order.id,
          paymentHash: payRes.payment_hash,
          fiberStatus: payRes.status,
          idempotencyReused: false,
          stage: payRes.status === "Success" ? "detected" : "sent",
        });
      } catch (err) {
        if (err instanceof FiberRpcError) {
          console.error("POST /api/demo-wallet/pay FiberRpcError:", err.message);
          await db.order.update({
            where: { id: order.id },
            data: { paymentAttemptKey: null },
          });
          return NextResponse.json(
            {
              error:
                "Demo Fiber node could not complete this payment. Please try again shortly.",
            },
            { status: 502 }
          );
        }
        // Only fall through to simulated settlement when FNN daemon is unreachable in non-production
      }
    }

    const allowSimulated =
      process.env.NODE_ENV !== "production" &&
      isTestnetOrDevnet &&
      process.env.CARTLY_ALLOW_SIMULATED_SETTLEMENT === "true";

    if (!allowSimulated) {
      await db.order.update({
        where: { id: order.id },
        data: { paymentAttemptKey: null },
      });
      return NextResponse.json(
        { error: "Demo Fiber settlement node is currently unavailable" },
        { status: 503 }
      );
    }

    return NextResponse.json({
      orderId: order.id,
      paymentHash: order.paymentHash,
      fiberStatus: "Simulated",
      idempotencyReused: false,
      stage: "detected",
    });
  } catch (err) {
    console.error("POST /api/demo-wallet/pay failed:", err);
    return NextResponse.json({ error: "Failed to dispatch Fiber payment" }, { status: 500 });
  }
}
