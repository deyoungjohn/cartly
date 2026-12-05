import { NextResponse } from "next/server";
import { getAppBaseUrl, getOrCreateDefaultMerchant } from "@/lib/merchant-session";
import { signWebhookPayload } from "@/lib/webhooks";

export const runtime = "nodejs";

export async function POST() {
  try {
    const merchant = await getOrCreateDefaultMerchant();
    if (!merchant.webhookUrl) {
      return NextResponse.json(
        { error: "Save a Webhook URL first before sending a test event" },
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
      receiptUrl: `${getAppBaseUrl()}/app/payments`,
    };

    const rawBody = JSON.stringify(payload);
    const { header } = signWebhookPayload(merchant.webhookSecret, rawBody);

    const res = await fetch(merchant.webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Cartly-Signature": header,
        "X-Cartly-Event": "order.paid",
      },
      body: rawBody,
    });

    return NextResponse.json({
      ok: res.ok,
      statusCode: res.status,
      signatureHeader: header,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to send test webhook";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
