export type CheckoutStage =
  | "shipping"
  | "awaiting_payment"
  | "sent"
  | "detected"
  | "unlocking"
  | "paid"
  | "expired"
  | "failed";

export const CHECKOUT_HEARTBEAT_STAGES = [
  "awaiting_payment",
  "sent",
  "detected",
  "unlocking",
  "completed",
  "expired",
  "failed",
] as const;

export type CheckoutHeartbeatStage =
  (typeof CHECKOUT_HEARTBEAT_STAGES)[number];

export function isValidHeartbeatStage(
  value: unknown
): value is CheckoutHeartbeatStage {
  return (
    typeof value === "string" &&
    (CHECKOUT_HEARTBEAT_STAGES as readonly string[]).includes(value)
  );
}

export function toServerHeartbeatStage(
  stage: CheckoutStage
): CheckoutHeartbeatStage | null {
  if (stage === "shipping") return null;
  if (stage === "paid") return "completed";
  return stage;
}

export function fromServerHeartbeatStage(
  stage: string | null | undefined
): CheckoutStage {
  switch (stage) {
    case "sent":
      return "sent";
    case "detected":
      return "detected";
    case "unlocking":
      return "unlocking";
    case "completed":
      return "paid";
    case "expired":
      return "expired";
    case "failed":
      return "failed";
    default:
      return "awaiting_payment";
  }
}

export type TrackStepState = "todo" | "cur" | "done" | "warn" | "bad";

export interface TrackStep {
  key: "sent" | "detected" | "settling" | "paid";
  label: string;
  state: TrackStepState;
}

export interface PersistedCheckoutSession {
  orderId: string;
  productSlug: string;
  orderIdempotencyKey: string;
  paymentIdempotencyKey: string;
  explorerUrl?: string;
  invoiceString: string;
  paymentHash: string;
  expiresAt: string;
  stage: CheckoutStage;
  e2eeLinkKey?: string;
  downloadToken?: string;
  updatedAt: string;
}

export interface ServerOrderState {
  status: "PENDING" | "PAID" | "EXPIRED" | "FAILED";
  paymentDetected?: boolean;
  expiresAt: string;
}

/**
 * Computes the 4-step Fiber status track matching Solverr's smooth progression:
 * Waiting/Sent -> Detected -> Unlocking/Settling -> Paid.
 */
export function buildCheckoutTrack(
  stage: CheckoutStage,
  productType: "DIGITAL" | "PHYSICAL"
): { steps: TrackStep[]; currentIndex: number } {
  const settlingLabel = productType === "DIGITAL" ? "Unlocking" : "Settling";
  const states: TrackStepState[] = ["todo", "todo", "todo", "todo"];

  switch (stage) {
    case "shipping":
      break;
    case "awaiting_payment":
      states[0] = "cur";
      break;
    case "sent":
      states[0] = "done";
      states[1] = "cur";
      break;
    case "detected":
      states[0] = "done";
      states[1] = "done";
      states[2] = "cur";
      break;
    case "unlocking":
      states[0] = "done";
      states[1] = "done";
      states[2] = "cur";
      break;
    case "paid":
      states[0] = "done";
      states[1] = "done";
      states[2] = "done";
      states[3] = "done";
      break;
    case "expired":
      states[0] = "warn";
      break;
    case "failed":
      states[0] = "done";
      states[1] = "bad";
      break;
  }

  const steps: TrackStep[] = [
    {
      key: "sent",
      label: states[0] === "done" ? "Sent" : "Waiting",
      state: states[0],
    },
    { key: "detected", label: "Detected", state: states[1] },
    { key: "settling", label: settlingLabel, state: states[2] },
    { key: "paid", label: "Paid", state: states[3] },
  ];

  const currentIndex = states.reduce(
    (last, st, idx) => (st !== "todo" ? idx : last),
    -1
  );

  return { steps, currentIndex };
}

/**
 * Reconciles locally persisted browser checkout state with authoritative server
 * state after a page reload, browser close, or system crash.
 */
export function reconcileCheckoutStage(
  localStage: CheckoutStage,
  server: ServerOrderState,
  nowMs = Date.now()
): CheckoutStage {
  if (server.status === "PAID") return "paid";
  if (server.status === "FAILED") return "failed";
  if (server.status === "EXPIRED") return "expired";

  // Server still PENDING
  const expiredByClock = Date.parse(server.expiresAt) <= nowMs;
  if (expiredByClock && localStage !== "sent" && localStage !== "detected") {
    return "expired";
  }

  if (server.paymentDetected) {
    return "detected";
  }

  if (localStage === "sent" || localStage === "detected" || localStage === "unlocking") {
    return localStage;
  }

  return "awaiting_payment";
}

export function isValidIdempotencyKey(key: string | null | undefined): boolean {
  if (!key) return false;
  return /^[a-zA-Z0-9._:_-]{12,128}$/.test(key.trim());
}

export function checkoutStorageKey(productSlug: string): string {
  return `cartly:checkout:v1:${productSlug}`;
}

/**
 * Determines whether a persisted browser checkout session should be restored
 * on mount (crash recovery for in-flight payments) or discarded so revisiting
 * a product link starts a fresh, replayable checkout.
 */
export function shouldRestorePersistedSession(
  saved: PersistedCheckoutSession | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!saved?.orderId) return false;
  if (
    saved.stage === "paid" ||
    saved.stage === "expired" ||
    saved.stage === "failed" ||
    saved.stage === "shipping"
  ) {
    return false;
  }
  if (saved.stage === "awaiting_payment") {
    const exp = Date.parse(saved.expiresAt);
    if (!Number.isFinite(exp) || exp <= nowMs) {
      return false;
    }
  }
  return true;
}
