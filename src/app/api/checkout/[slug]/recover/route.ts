import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { escapeHtml, sendTransactionalEmail } from "@/lib/email";
import { getAppBaseUrl } from "@/lib/merchant-session";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

const recoverSchema = z.object({
  email: z.string().trim().email("Enter the email address used at checkout"),
});

const GENERIC_RECOVERY_MESSAGE =
  "If a recent checkout or receipt matches that email address, we've sent your receipt link to your inbox.";

/**
 * Privacy-preserving checkout recovery:
 * - Rate-limited per IP and per email
 * - Never rotates download tokens or returns orderId/downloadToken/invoiceString
 *   to unauthenticated callers
 * - Always returns a uniform response to prevent buyer email enumeration
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const clientIp = getTrustedClientIp(req);
    const ipLimit = checkRateLimit({
      namespace: "checkout:recover:ip",
      key: clientIp,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many recovery requests. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSec) } }
      );
    }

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
    const emailLimit = checkRateLimit({
      namespace: "checkout:recover:email",
      key: `${slug}:${email}`,
      limit: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!emailLimit.allowed) {
      return NextResponse.json({
        found: false,
        sent: true,
        message: GENERIC_RECOVERY_MESSAGE,
      });
    }

    const product = await db.product.findUnique({
      where: { slug },
      select: { id: true, slug: true, title: true, merchantId: true },
    });
    if (!product) {
      return NextResponse.json({
        found: false,
        sent: true,
        message: GENERIC_RECOVERY_MESSAGE,
      });
    }

    const now = new Date();
    const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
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
        amountDisplay: true,
        asset: true,
      },
    });

    if (paidOrder) {
      const receiptLink = `${getAppBaseUrl()}/receipt/${paidOrder.id}`;
      await sendTransactionalEmail({
        merchantId: product.merchantId,
        orderId: paidOrder.id,
        toEmail: email,
        subject: `Your Cartly receipt for ${product.title}`,
        template: "buyer_receipt",
        html: `<p>Here is the receipt link you requested for <strong>${escapeHtml(product.title)}</strong> (${escapeHtml(paidOrder.amountDisplay)} ${escapeHtml(paidOrder.asset)}):</p><p><a href="${escapeHtml(receiptLink)}">${escapeHtml(receiptLink)}</a></p>`,
      });
    }

    return NextResponse.json({
      found: false,
      sent: true,
      message: GENERIC_RECOVERY_MESSAGE,
    });
  } catch (err) {
    console.error("POST /api/checkout/[slug]/recover failed:", err);
    return NextResponse.json(
      { error: "Failed to process recovery request" },
      { status: 500 }
    );
  }
}
