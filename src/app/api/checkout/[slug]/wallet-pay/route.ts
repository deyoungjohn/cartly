import { NextRequest, NextResponse } from "next/server";
import { verifyMessage } from "viem";
import { z } from "zod";
import {
  CccSignatureSchema,
  verifyCccWalletSignature,
} from "@/lib/auth/wallet-challenge";
import { db } from "@/lib/db";
import { isValidIdempotencyKey } from "@/lib/checkout/state";
import {
  createDemoBuyerFiberClient,
  FiberRpcError,
} from "@/lib/fiber/client";
import { isValidWalletAddress, normalizeWalletAddress } from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

/** Maximum single-order relay value in minor units (1,000 tokens at 8 decimals). */
const MAX_RELAY_MINOR_UNITS = BigInt("100000000000");

const WalletPaySchema = z
  .object({
    orderId: z.string().trim().min(6),
    payerAddress: z
      .string()
      .trim()
      .refine(isValidWalletAddress, {
        message: "Valid CKB (ckt1.../ckb1...) or EVM (0x...) wallet address is required",
      }),
    signature: z
      .string()
      .trim()
      .regex(/^0x[0-9a-fA-F]{128,132}$/, "Valid EIP-191 wallet signature is required")
      .optional(),
    cccSignature: CccSignatureSchema.optional(),
    message: z.string().trim().min(10).max(2000),
  })
  .refine((d) => Boolean(d.signature || d.cccSignature), {
    message: "Wallet signature is required",
  });

/**
 * Authorizes and settles a live Nervos Fiber invoice via a JoyID / CKB wallet
 * signature (CCC) or EVM wallet EIP-191 signature (MetaMask, OKX, Rabby, Coinbase),
 * relaying the signed authorization over Cartly's live Pudge testnet Fiber channel
 * with strict Idempotency-Key double-payment protection.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const clientIp = getTrustedClientIp(req);
    const rl = checkRateLimit({
      namespace: "checkout:wallet-pay",
      key: clientIp,
      limit: 20,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many payment attempts. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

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

    const { orderId, signature, cccSignature, message } = parsed.data;
    const normalizedPayer = normalizeWalletAddress(parsed.data.payerAddress);

    // 1. Idempotency check — never double-pay on retries (scoped to orderId)
    const existingByAttempt = await db.order.findUnique({
      where: { paymentAttemptKey: idempotencyKey },
    });
    if (existingByAttempt) {
      if (existingByAttempt.id !== orderId) {
        return NextResponse.json(
          { error: "Idempotency key was already used for a different order" },
          { status: 409 }
        );
      }
      return NextResponse.json({
        orderId: existingByAttempt.id,
        paymentHash: existingByAttempt.paymentHash,
        payerAddress: normalizedPayer,
        status: existingByAttempt.status,
        idempotencyReused: true,
        stage: existingByAttempt.status === "PAID" ? "paid" : "detected",
      });
    }

    const order = await db.order.findFirst({
      where: { id: orderId, product: { slug } },
      include: {
        merchant: { select: { slug: true } },
        product: { select: { active: true, type: true } },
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
    if (order.product.type !== "DIGITAL") {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    if (!message.includes(order.paymentHash)) {
      return NextResponse.json(
        { error: "Signed authorization message does not match this order's payment hash" },
        { status: 400 }
      );
    }

    // Cryptographically verify CCC (JoyID / CKB / EVM) or EIP-191 signature
    let sigValid = false;
    if (cccSignature) {
      sigValid = await verifyCccWalletSignature({
        address: normalizedPayer,
        message,
        cccSignature,
      });
    } else if (signature && /^0x[0-9a-fA-F]{40}$/.test(normalizedPayer)) {
      try {
        sigValid = await verifyMessage({
          address: normalizedPayer as `0x${string}`,
          message,
          signature: signature as `0x${string}`,
        });
      } catch {
        sigValid = false;
      }
    }

    if (!sigValid) {
      return NextResponse.json(
        { error: "Wallet signature verification failed" },
        { status: 401 }
      );
    }

    // Strictly restrict platform-funded relay to the official demo store on testnet/devnet
    // with explicit operator opt-in (`CARTLY_ALLOW_TESTNET_RELAY=true`).
    const fiberCurrency = (process.env.FIBER_CURRENCY ?? "Fibt").trim();
    const isTestnetOrDevnet = fiberCurrency === "Fibt" || fiberCurrency === "Fibd";
    const isDemoOrder = order.merchant.slug === "nusantara-studio";
    const allowRelay =
      isDemoOrder &&
      isTestnetOrDevnet &&
      process.env.CARTLY_ALLOW_TESTNET_RELAY === "true";

    if (!allowRelay) {
      return NextResponse.json(
        {
          error:
            "Platform Fiber relay is restricted to demo store orders on testnet. Scan or copy the Fiber invoice to pay directly from your Fiber wallet.",
        },
        { status: 403 }
      );
    }

    if (BigInt(order.amount) > MAX_RELAY_MINOR_UNITS) {
      return NextResponse.json(
        {
          error:
            "This order exceeds the testnet relay limit. Pay the Fiber invoice directly from your Fiber wallet.",
        },
        { status: 403 }
      );
    }

    if (order.status === "PAID") {
      return NextResponse.json({
        orderId: order.id,
        paymentHash: order.paymentHash,
        payerAddress: normalizedPayer,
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

    // Fail closed if the relay FNN node is not configured (never claim paymentAttemptKey)
    if (!process.env.DEMO_BUYER_FNN_RPC_URL) {
      return NextResponse.json(
        {
          error:
            "Testnet Fiber relay node is currently unavailable. Scan or copy the Fiber invoice to pay directly from your wallet.",
        },
        { status: 503 }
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
          payerAddress: normalizedPayer,
          status: "PENDING",
          idempotencyReused: true,
          stage: "detected",
        },
        { status: 202 }
      );
    }

    // 3. Dispatch real live Fiber payment over Pudge channel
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
        payerAddress: normalizedPayer,
        fiberStatus: payRes.status,
        idempotencyReused: false,
        stage: payRes.status === "Success" ? "detected" : "sent",
      });
    } catch (err) {
      // Release lock on transient Fiber failure so buyer can retry safely
      await db.order.update({
        where: { id: order.id },
        data: { paymentAttemptKey: null },
      });
      if (err instanceof FiberRpcError) {
        console.error("wallet-pay FiberRpcError:", err.message);
        const rawMsg = err.message || "";
        const friendly =
          /no path found|insufficient|liquidity|balance|amount|udt/i.test(rawMsg)
            ? "The testnet Fiber relay channel does not have enough liquidity for this asset or amount. Try a smaller test amount or pay the Fiber invoice directly from your wallet."
            : "Fiber settlement node rejected the payment. Please try again.";
        return NextResponse.json({ error: friendly }, { status: 502 });
      }
      throw err;
    }
  } catch (err) {
    console.error("POST /api/checkout/[slug]/wallet-pay failed:", err);
    return NextResponse.json(
      { error: "Failed to process wallet payment" },
      { status: 500 }
    );
  }
}
