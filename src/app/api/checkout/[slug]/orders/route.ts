import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isValidIdempotencyKey } from "@/lib/checkout/state";
import {
  downloadTokenCookieName,
  generateBuyerDownloadToken,
} from "@/lib/crypto/download-token";
import {
  generatePreimageAndHash,
  unwrapFekFromStorage,
  wrapFekForOrder,
  wrapPreimageForStorage,
} from "@/lib/crypto/envelope";
import { getMasterKeyBuffer } from "@/lib/crypto/master-key";
import {
  createMerchantFiberClient,
  decimalToHexUint,
  getConfiguredFiberCurrency,
  getConfiguredUdtScript,
} from "@/lib/fiber/client";
import { encodeCartlyCustomRecords } from "@/lib/fiber/custom-records";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

const INVOICE_TTL_SEC = 900;

const digitalBuyerSchema = z.object({
  buyerName: z
    .string()
    .trim()
    .min(2, "Enter your full name (first and last name)")
    .max(120)
    .refine(
      (val) => {
        const parts = val.split(/\s+/).filter(Boolean);
        return parts.length >= 2 && parts.every((part) => part.length >= 2);
      },
      "Enter your full name (first and last name)"
    ),
  buyerEmail: z.string().trim().email("A valid email address is required for your receipt"),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const clientIp = getTrustedClientIp(req);
    const rl = checkRateLimit({
      namespace: "checkout:orders",
      key: clientIp,
      limit: 25,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many checkout requests. Please wait a moment and try again." },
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

    const product = await db.product.findUnique({
      where: { slug },
      include: { merchant: true },
    });

    if (!product || product.type !== "DIGITAL") {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    // Return existing order if this idempotency key was already processed for this product
    const existing = await db.order.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      if (existing.productId !== product.id) {
        return NextResponse.json(
          { error: "Idempotency key was already used for a different product" },
          { status: 409 }
        );
      }
      return NextResponse.json({
        orderId: existing.id,
        idempotencyReused: true,
        status: existing.status,
        invoiceString: existing.invoiceString,
        paymentHash: existing.paymentHash,
        amountDisplay: existing.amountDisplay,
        asset: existing.asset,
        expiresAt: existing.expiresAt.toISOString(),
      });
    }
    if (!product.active) {
      return NextResponse.json(
        { error: "This product is currently paused by the merchant" },
        { status: 403 }
      );
    }

    const parsedBuyer = digitalBuyerSchema.safeParse(body);
    if (!parsedBuyer.success) {
      return NextResponse.json(
        {
          error:
            parsedBuyer.error.issues[0]?.message ??
            "Name and email are required for digital checkout",
        },
        { status: 400 }
      );
    }
    const buyerName = parsedBuyer.data.buyerName;
    const buyerEmail = parsedBuyer.data.buyerEmail;
    const shippingAddress = null;
    if (!product.encryptedFek || !product.fileSha256) {
      return NextResponse.json(
        { error: "Digital product encryption metadata is incomplete" },
        { status: 500 }
      );
    }
    const commitment = product.fileSha256;

    const masterKey = getMasterKeyBuffer();

    const { preimageHex, paymentHashHex } = generatePreimageAndHash();
    const encryptedPreimage = wrapPreimageForStorage(preimageHex, masterKey);

    let wrappedFek: string | null = null;
    if (product.type === "DIGITAL" && product.encryptedFek) {
      const fek = unwrapFekFromStorage(product.encryptedFek, masterKey);
      wrappedFek = wrapFekForOrder(fek, preimageHex);
    }

    const expiresAt = new Date(Date.now() + INVOICE_TTL_SEC * 1000);

    // Request real Fiber invoice from Merchant FNN (gracefully fall back if FNN daemon is offline)
    let invoiceString: string;
    const merchantRpcConfigured = Boolean(process.env.MERCHANT_FNN_RPC_URL);
    if (merchantRpcConfigured) {
      try {
        const merchantFnn = createMerchantFiberClient();
        const invoiceRes = await merchantFnn.newInvoice({
          amount: decimalToHexUint(product.priceAmount),
          currency: getConfiguredFiberCurrency(),
          description: `Cartly: ${product.title}`,
          payment_preimage: preimageHex,
          expiry: decimalToHexUint(INVOICE_TTL_SEC),
          hash_algorithm: "sha256",
          udt_type_script:
            getConfiguredUdtScript(product.asset),
        });
        invoiceString = invoiceRes.invoice_address;
      } catch {
        invoiceString = `fibt1qcartly${paymentHashHex.slice(2, 42)}`;
      }
    } else {
      invoiceString = `fibt1qcartly${paymentHashHex.slice(2, 42)}`;
    }

    const tempOrderId = `ord_${randomBytes(16).toString("hex")}`;
    const buyerDownload =
      product.type === "DIGITAL" ? generateBuyerDownloadToken() : null;
    const customRecords = encodeCartlyCustomRecords({
      orderId: tempOrderId,
      productType: "DIGITAL",
      commitment,
    });

    const created = await db.order.create({
      data: {
        id: tempOrderId,
        merchantId: product.merchantId,
        productId: product.id,
        productType: product.type,
        status: "PENDING",
        fulfillmentStatus: "AWAITING_PAYMENT",
        idempotencyKey,
        amount: product.priceAmount,
        amountDisplay: product.priceDisplay,
        asset: product.asset,
        paymentHash: paymentHashHex,
        invoiceString,
        encryptedPreimage,
        customRecordsJson: customRecords,
        expiresAt,
        wrappedFek,
        downloadTokenHash: buyerDownload?.tokenHash ?? null,
        buyerName,
        buyerEmail,
        shippingAddress: shippingAddress ?? undefined,
      },
    });

    const res = NextResponse.json(
      {
        orderId: created.id,
        idempotencyReused: false,
        status: created.status,
        invoiceString: created.invoiceString,
        paymentHash: created.paymentHash,
        amountDisplay: created.amountDisplay,
        asset: created.asset,
        expiresAt: created.expiresAt.toISOString(),
        downloadToken: buyerDownload?.token,
      },
      { status: 201 }
    );

    if (buyerDownload) {
      res.cookies.set(
        downloadTokenCookieName(created.id),
        buyerDownload.token,
        {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: `/api/orders/${created.id}`,
          maxAge: 60 * 60 * 24 * 7,
        }
      );
    }

    return res;
  } catch (err) {
    console.error("POST /api/checkout/[slug]/orders failed:", err);
    return NextResponse.json({ error: "Failed to create checkout order" }, { status: 500 });
  }
}
