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

describe("replayable checkout session restoration", () => {
  it("does not restore completed, expired, or failed sessions on a fresh visit", async () => {
    const { shouldRestorePersistedSession } = await import(
      "@/lib/checkout/state"
    );
    const future = new Date(Date.now() + 300_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    const base = {
      orderId: "ord_test_1234",
      productSlug: "sea-fintech-ui-kit",
      orderIdempotencyKey: "ordkey_1234567890",
      paymentIdempotencyKey: "paykey_1234567890",
      invoiceString: "fibt1qtest",
      paymentHash: "0x" + "11".repeat(32),
      expiresAt: future,
      updatedAt: new Date().toISOString(),
    };

    expect(shouldRestorePersistedSession({ ...base, stage: "paid" })).toBe(false);
    expect(shouldRestorePersistedSession({ ...base, stage: "expired" })).toBe(false);
    expect(shouldRestorePersistedSession({ ...base, stage: "failed" })).toBe(false);
    expect(
      shouldRestorePersistedSession({
        ...base,
        stage: "awaiting_payment",
        expiresAt: past,
      })
    ).toBe(false);

    // Active in-flight checkouts still recover cleanly on reload/crash
    expect(
      shouldRestorePersistedSession({ ...base, stage: "awaiting_payment" })
    ).toBe(true);
    expect(shouldRestorePersistedSession({ ...base, stage: "sent" })).toBe(true);
    expect(shouldRestorePersistedSession({ ...base, stage: "detected" })).toBe(true);
    expect(shouldRestorePersistedSession({ ...base, stage: "unlocking" })).toBe(true);
  });
});

describe("server-side checkout heartbeat stage mapping", () => {
  it("validates heartbeat stages and maps client paid <-> server completed", async () => {
    const {
      fromServerHeartbeatStage,
      isValidHeartbeatStage,
      toServerHeartbeatStage,
    } = await import("@/lib/checkout/state");

    expect(isValidHeartbeatStage("awaiting_payment")).toBe(true);
    expect(isValidHeartbeatStage("sent")).toBe(true);
    expect(isValidHeartbeatStage("detected")).toBe(true);
    expect(isValidHeartbeatStage("unlocking")).toBe(true);
    expect(isValidHeartbeatStage("completed")).toBe(true);
    expect(isValidHeartbeatStage("expired")).toBe(true);
    expect(isValidHeartbeatStage("failed")).toBe(true);
    expect(isValidHeartbeatStage("shipping")).toBe(false);
    expect(isValidHeartbeatStage("unknown")).toBe(false);

    expect(toServerHeartbeatStage("shipping")).toBeNull();
    expect(toServerHeartbeatStage("awaiting_payment")).toBe("awaiting_payment");
    expect(toServerHeartbeatStage("paid")).toBe("completed");

    expect(fromServerHeartbeatStage("completed")).toBe("paid");
    expect(fromServerHeartbeatStage("detected")).toBe("detected");
    expect(fromServerHeartbeatStage(null)).toBe("awaiting_payment");
  });
});
