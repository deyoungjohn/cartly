import { NextResponse } from "next/server";
import { getAppBaseUrl, requireAuthenticatedMerchant } from "@/lib/merchant-session";
import { assertSafeWebhookUrl, signWebhookPayload } from "@/lib/webhooks";

export const runtime = "nodejs";

export async function POST() {
  try {
    const merchant = await requireAuthenticatedMerchant();
    if (!merchant.webhookUrl) {
      return NextResponse.json(
        { error: "Save a Webhook URL first before sending a test event" },
        { status: 400 }
      );
    }

    let safeUrl: URL;
    try {
      safeUrl = await assertSafeWebhookUrl(merchant.webhookUrl);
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
      productType: "PHYSICAL",
      amountDisplay: "15.00",
      asset: "RUSD",
      paymentHash: `0x${"a".repeat(64)}`,
      paidAt: new Date().toISOString(),
      receiptUrl: `${getAppBaseUrl()}/app/sales`,
    };

    const rawBody = JSON.stringify(payload);
    const { header } = signWebhookPayload(merchant.webhookSecret, rawBody);

    const res = await fetch(safeUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Cartly-Signature": header,
        "X-Cartly-Event": "order.paid",
      },
      body: rawBody,
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });

    return NextResponse.json({
      ok: res.ok,
      statusCode: res.status,
      signatureHeader: header,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "AUTH_REQUIRED") {
      return NextResponse.json(
        { error: "Sign in to your merchant workspace to test webhooks." },
        { status: 401 }
      );
    }
    return NextResponse.json(
      { error: "Failed to deliver test webhook to target URL" },
      { status: 502 }
    );
  }
}
