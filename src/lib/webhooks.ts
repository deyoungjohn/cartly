import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

export interface OrderPaidWebhookPayload {
  event: "order.paid";
  orderId: string;
  productId: string;
  productType: "DIGITAL" | "PHYSICAL";
  amount: string;
  amountDisplay: string;
  asset: "RUSD" | "CKB";
  paymentHash: string;
  paidAt: string;
  receiptUrl: string;
  shippingAddress?: unknown;
}

export function signWebhookPayload(
  secret: string,
  rawBody: string,
  timestampSec = Math.floor(Date.now() / 1000)
): { header: string; signature: string; timestamp: number } {
  const signature = createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`, "utf8")
    .digest("hex");
  return {
    timestamp: timestampSec,
    signature,
    header: `t=${timestampSec},v1=${signature}`,
  };
}

export function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  signatureHeader: string,
  toleranceSec = 300,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((pair) => {
      const idx = pair.indexOf("=");
      return idx === -1 ? [pair, ""] : [pair.slice(0, idx), pair.slice(idx + 1)];
    })
  );

  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(ts) || !v1 || !/^[a-f0-9]{64}$/i.test(v1)) {
    return false;
  }
  if (Math.abs(nowSec - ts) > toleranceSec) {
    return false;
  }

  const expected = signWebhookPayload(secret, rawBody, ts).signature;
  return timingSafeEqual(
    Buffer.from(v1, "hex"),
    Buffer.from(expected, "hex")
  );
}

/**
 * Dispatches an HMAC-SHA256 signed order.paid webhook and persists the delivery
 * attempt in WebhookDelivery. Never throws into the settlement hot path.
 */
export async function dispatchOrderPaidWebhook(params: {
  orderId: string;
  targetUrl: string | null | undefined;
  secret: string;
  payload: OrderPaidWebhookPayload;
}): Promise<void> {
  if (!params.targetUrl) return;

  const rawBody = JSON.stringify(params.payload);
  const { header } = signWebhookPayload(params.secret, rawBody);

  let statusCode: number | null = null;
  let lastError: string | null = null;
  let deliveredAt: Date | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const res = await fetch(params.targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Cartly-Signature": header,
          "X-Cartly-Event": "order.paid",
        },
        body: rawBody,
        signal: controller.signal,
      });
      statusCode = res.status;
      if (res.ok) {
        deliveredAt = new Date();
      } else {
        lastError = `HTTP ${res.status}`;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : "Webhook delivery failed";
  }

  try {
    await db.webhookDelivery.create({
      data: {
        orderId: params.orderId,
        event: "order.paid",
        targetUrl: params.targetUrl,
        payloadJson: params.payload as unknown as object,
        statusCode,
        attempts: 1,
        lastError,
        deliveredAt,
      },
    });
  } catch {
    // Non-fatal logging failure
  }
}
