import { describe, expect, it } from "vitest";
import {
  buildCheckoutTrack,
  isValidIdempotencyKey,
  reconcileCheckoutStage,
} from "@/lib/checkout/state";

describe("Checkout state machine & crash recovery", () => {
  it("progresses cleanly from awaiting_payment -> sent -> detected -> unlocking -> paid", () => {
    const waiting = buildCheckoutTrack("awaiting_payment", "DIGITAL");
    expect(waiting.steps[0]).toMatchObject({ label: "Waiting", state: "cur" });
    expect(waiting.currentIndex).toBe(0);

    const sent = buildCheckoutTrack("sent", "DIGITAL");
    expect(sent.steps[0]).toMatchObject({ label: "Sent", state: "done" });
    expect(sent.steps[1]).toMatchObject({ label: "Detected", state: "cur" });
    expect(sent.currentIndex).toBe(1);

    const detected = buildCheckoutTrack("detected", "DIGITAL");
    expect(detected.steps[1]).toMatchObject({ state: "done" });
    expect(detected.steps[2]).toMatchObject({ label: "Unlocking", state: "cur" });

    const paid = buildCheckoutTrack("paid", "PHYSICAL");
    expect(paid.steps[2].label).toBe("Settling");
    expect(paid.steps.every((s) => s.state === "done")).toBe(true);
    expect(paid.currentIndex).toBe(3);
  });

  it("reconciles local state with authoritative server state after browser crash", () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();

    // Paid while browser was closed -> immediately recovers to paid
    expect(
      reconcileCheckoutStage("sent", { status: "PAID", expiresAt: future })
    ).toBe("paid");

    // Payment detected on Fiber while tab reopened
    expect(
      reconcileCheckoutStage("awaiting_payment", {
        status: "PENDING",
        paymentDetected: true,
        expiresAt: future,
      })
    ).toBe("detected");

    // Invoice expired while user was away before paying
    expect(
      reconcileCheckoutStage("awaiting_payment", {
        status: "PENDING",
        expiresAt: past,
      })
    ).toBe("expired");
  });

  it("validates Idempotency-Key format strictly", () => {
    expect(isValidIdempotencyKey("paykey_1234567890abcdef")).toBe(true);
    expect(isValidIdempotencyKey("short")).toBe(false);
    expect(isValidIdempotencyKey("has spaces invalid key")).toBe(false);
    expect(isValidIdempotencyKey(null)).toBe(false);
  });
});

describe("idempotency key validation", () => {
  it("accepts underscore-prefixed client keys (ordkey_... / paykey_...)", async () => {
    const { isValidIdempotencyKey } = await import("@/lib/checkout/state");
    expect(isValidIdempotencyKey("ordkey_dig_1796506663_001")).toBe(true);
    expect(isValidIdempotencyKey("paykey_abc123def456")).toBe(true);
    expect(isValidIdempotencyKey("short")).toBe(false);
    expect(isValidIdempotencyKey("has spaces in key 12345")).toBe(false);
  });
});
