import { describe, expect, it } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "@/lib/webhooks";

describe("HMAC-SHA256 webhook signatures", () => {
  const secret = "f".repeat(64);
  const body = JSON.stringify({ event: "order.paid", orderId: "ord_123" });

  it("signs and verifies valid X-Cartly-Signature headers", () => {
    const now = 1_796_500_000;
    const { header } = signWebhookPayload(secret, body, now);
    expect(header).toMatch(/^t=1796500000,v1=[a-f0-9]{64}$/);
    expect(verifyWebhookSignature(secret, body, header, 300, now + 30)).toBe(
      true
    );
  });

  it("rejects tampered payloads, wrong secrets, and expired timestamps", () => {
    const now = 1_796_500_000;
    const { header } = signWebhookPayload(secret, body, now);
    expect(verifyWebhookSignature(secret, `${body} `, header, 300, now)).toBe(
      false
    );
    expect(
      verifyWebhookSignature("0".repeat(64), body, header, 300, now)
    ).toBe(false);
    expect(
      verifyWebhookSignature(secret, body, header, 300, now + 900)
    ).toBe(false);
  });
});
