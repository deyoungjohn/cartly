import { NextResponse } from "next/server";
import {
  getAppBaseUrl,
  isAuthError,
  requireAuthenticatedMerchant,
} from "@/lib/merchant-session";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  assertSafeWebhookUrl,
  signWebhookPayload,
  ssrfSafeFetch,
} from "@/lib/webhooks";

export const runtime = "nodejs";

export async function POST() {
  try {
    const merchant = await requireAuthenticatedMerchant();
    const rl = checkRateLimit({
      namespace: "settings:test-webhook",
      key: merchant.id,
      limit: 10,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many webhook test requests. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    if (!merchant.webhookUrl) {
      return NextResponse.json(
        { error: "Save a Webhook URL first before sending a test event" },
        { status: 400 }
      );
    }

    try {
      await assertSafeWebhookUrl(merchant.webhookUrl);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Webhook URL is not allowed",
        },
        { status: 400 }
      );
    }

    const payload = {
      event: "order.paid",
      test: true,
      orderId: `ord_test_${Date.now().toString(36)}`,
      productType: "DIGITAL",
      amountDisplay: "5.00",
      asset: "CUSD",
      paymentHash: `0x${"a".repeat(64)}`,
      paidAt: new Date().toISOString(),
      receiptUrl: `${getAppBaseUrl()}/app/sales`,
    };

    const rawBody = JSON.stringify(payload);
    const { header } = signWebhookPayload(merchant.webhookSecret, rawBody);

    const res = await ssrfSafeFetch(merchant.webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Cartly-Signature": header,
        "X-Cartly-Event": "order.paid",
      },
      body: rawBody,
      timeoutMs: 8_000,
    });

    return NextResponse.json({
      ok: res.ok,
      statusCode: res.status,
      signatureHeader: header,
    });
  } catch (err) {
    if (isAuthError(err)) {
      return NextResponse.json(
        {
          error:
            err.status === 403
              ? err.message
              : "Sign in to your merchant workspace to test webhooks.",
        },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { error: "Failed to deliver test webhook to target URL" },
      { status: 502 }
    );
  }
}
