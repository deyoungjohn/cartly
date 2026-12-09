import { NextRequest, NextResponse } from "next/server";
import { verifyMessage } from "viem";
import { z } from "zod";
import { db } from "@/lib/db";
import { isValidIdempotencyKey } from "@/lib/checkout/state";
import {
  createDemoBuyerFiberClient,
  FiberRpcError,
} from "@/lib/fiber/client";

export const runtime = "nodejs";

const WalletPaySchema = z.object({
  orderId: z.string().trim().min(6),
  payerAddress: z
    .string()
    .trim()
    .regex(/^0x[0-9a-fA-F]{40}$/, "Valid EVM wallet address (0x...) is required"),
  signature: z
    .string()
    .trim()
    .regex(/^0x[0-9a-fA-F]{128,132}$/, "Valid EIP-191 wallet signature is required"),
  message: z.string().trim().min(10).max(2000),
});

/**
 * Authorizes and settles a live Nervos Fiber invoice via an EVM wallet
 * EIP-191 signature (MetaMask, OKX, Rabby, Coinbase Wallet), relaying the
 * signed authorization over Cartly's live Pudge testnet Fiber channel with
 * strict Idempotency-Key double-payment protection.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const idempotencyKey =
      req.headers.get("idempotency-key")?.trim() ||
      (typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "");

    if (!isValidIdempotencyKey(idempotencyKey)) {
      return NextResponse.json(
        { error: "Valid Idempotency-Key header (12–128 chars) is required" },
        { status: 400 }
      );
    }

    const parsed = WalletPaySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid wallet authorization" },
        { status: 400 }
      );
    }

    const { orderId, payerAddress, signature, message } = parsed.data;

    // 1. Idempotency check — never double-pay on retries
    const existingByAttempt = await db.order.findUnique({
      where: { paymentAttemptKey: idempotencyKey },
    });
    if (existingByAttempt) {
      return NextResponse.json({
        orderId: existingByAttempt.id,
        paymentHash: existingByAttempt.paymentHash,
        payerAddress: payerAddress.toLowerCase(),
        status: existingByAttempt.status,
        idempotencyReused: true,
        stage: existingByAttempt.status === "PAID" ? "paid" : "detected",
      });
    }

    const order = await db.order.findFirst({
      where: { id: orderId, product: { slug } },
      include: {
        merchant: { select: { slug: true } },
        product: { select: { active: true, type: true, stockCount: true } },
      },
    });
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (!order.product.active) {
      return NextResponse.json(
        { error: "This product is currently paused by the merchant" },
        { status: 403 }
      );
    }
    if (order.product.type === "PHYSICAL" && order.product.stockCount !== null && order.product.stockCount <= 0) {
      return NextResponse.json(
        { error: "This product is currently out of stock" },
        { status: 409 }
      );
    }

    if (!message.includes(order.paymentHash)) {
      return NextResponse.json(
        { error: "Signed authorization message does not match this order's payment hash" },
        { status: 400 }
      );
    }

    // Cryptographically verify EIP-191 signature against payerAddress
    let sigValid = false;
    try {
      sigValid = await verifyMessage({
        address: payerAddress as `0x${string}`,
        message,
        signature: signature as `0x${string}`,
      });
    } catch {
      sigValid = false;
    }
    if (!sigValid) {
      return NextResponse.json(
        { error: "Wallet signature verification failed" },
        { status: 401 }
      );
    }

    // Never relay platform-owned demo Fiber funds for non-demo merchants unless explicitly enabled
    const isDemoOrder = order.merchant.slug === "nusantara-studio";
    if (!isDemoOrder && process.env.CARTLY_ALLOW_TESTNET_RELAY !== "true") {
      return NextResponse.json(
        {
          error:
            "Platform Fiber relay is restricted to demo store orders. Scan or copy the Fiber invoice to pay directly from your wallet.",
        },
        { status: 403 }
      );
    }

    if (order.status === "PAID") {
      return NextResponse.json({
        orderId: order.id,
        paymentHash: order.paymentHash,
        payerAddress: payerAddress.toLowerCase(),
        status: "PAID",
        idempotencyReused: true,
        stage: "paid",
      });
    }

    if (order.status !== "PENDING" || order.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Order is no longer payable (expired or closed)" },
        { status: 409 }
      );
    }

    // 2. Atomic single-flight lock on paymentAttemptKey
    const claimed = await db.order.updateMany({
      where: {
        id: order.id,
        status: "PENDING",
        paymentAttemptKey: null,
      },
      data: {
        paymentAttemptKey: idempotencyKey,
      },
    });

    if (claimed.count === 0) {
      return NextResponse.json(
        {
          orderId: order.id,
          paymentHash: order.paymentHash,
          payerAddress: payerAddress.toLowerCase(),
          status: "PENDING",
          idempotencyReused: true,
          stage: "detected",
        },
        { status: 202 }
      );
    }

    // 3. Dispatch real live Fiber payment over Pudge channel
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
          payerAddress: payerAddress.toLowerCase(),
          fiberStatus: payRes.status,
          idempotencyReused: false,
          stage: payRes.status === "Success" ? "detected" : "sent",
        });
      } catch (err) {
        if (err instanceof FiberRpcError) {
          return NextResponse.json(
            { error: err.message, fiberError: err.message },
            { status: 502 }
          );
        }
      }
    }

    if (process.env.CARTLY_ALLOW_SIMULATED_SETTLEMENT !== "true") {
      return NextResponse.json(
        { error: "Live Fiber settlement node is currently unavailable" },
        { status: 503 }
      );
    }

    return NextResponse.json({
      orderId: order.id,
      paymentHash: order.paymentHash,
      payerAddress: payerAddress.toLowerCase(),
      fiberStatus: "Simulated",
      idempotencyReused: false,
      stage: "detected",
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to authorize wallet payment";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
