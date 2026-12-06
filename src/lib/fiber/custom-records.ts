import { createHash } from "node:crypto";

export const CARTLY_CUSTOM_RECORD_KEYS = {
  ORDER_ID: "0x3e9",
  PRODUCT_TYPE: "0x3ea",
  COMMITMENT: "0x3eb",
} as const;

export type CartlyProductType = "DIGITAL" | "PHYSICAL";

export interface ShippingAddressPayload {
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
  phone?: string;
}

export interface CartlyCustomRecordInput {
  orderId: string;
  productType: CartlyProductType;
  /** fileSha256 for DIGITAL, or hashShippingAddress(...) for PHYSICAL */
  commitment: string;
}

function utf8ToHex(value: string): string {
  return `0x${Buffer.from(value, "utf8").toString("hex")}`;
}

function hexToUtf8(hex: string): string {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  return Buffer.from(clean, "hex").toString("utf8");
}

/**
 * Produces a deterministic SHA-256 hex digest of a physical shipping address
 * so PII never enters the Fiber payment onion while still anchoring proof.
 */
export function hashShippingAddress(address: ShippingAddressPayload): string {
  const canonical = JSON.stringify({
    city: address.city.trim().toLowerCase(),
    country: address.country.trim().toUpperCase(),
    line1: address.line1.trim().toLowerCase(),
    line2: (address.line2 ?? "").trim().toLowerCase(),
    phone: (address.phone ?? "").trim(),
    postalCode: address.postalCode.trim().toUpperCase(),
    state: (address.state ?? "").trim().toLowerCase(),
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Encodes Cartly order metadata into Fiber custom_records (user key range 0–65535).
 */
export function encodeCartlyCustomRecords(
  input: CartlyCustomRecordInput
): Record<string, string> {
  if (!input.orderId.trim()) {
    throw new Error("orderId is required for Fiber custom_records");
  }
  if (!/^[a-f0-9]{64}$/i.test(input.commitment)) {
    throw new Error("commitment must be a 64-character SHA-256 hex digest");
  }

  return {
    [CARTLY_CUSTOM_RECORD_KEYS.ORDER_ID]: utf8ToHex(input.orderId),
    [CARTLY_CUSTOM_RECORD_KEYS.PRODUCT_TYPE]: utf8ToHex(input.productType),
    [CARTLY_CUSTOM_RECORD_KEYS.COMMITMENT]: utf8ToHex(
      input.commitment.toLowerCase()
    ),
  };
}

/**
 * Decodes Cartly order metadata from a Fiber custom_records map.
 */
export function decodeCartlyCustomRecords(
  records: Record<string, string> | null | undefined
): CartlyCustomRecordInput | null {
  if (!records) return null;
  const orderIdHex = records[CARTLY_CUSTOM_RECORD_KEYS.ORDER_ID] ?? records["1001"];
  const productTypeHex = records[CARTLY_CUSTOM_RECORD_KEYS.PRODUCT_TYPE] ?? records["1002"];
  const commitmentHex = records[CARTLY_CUSTOM_RECORD_KEYS.COMMITMENT] ?? records["1003"];

  if (!orderIdHex || !productTypeHex || !commitmentHex) {
    return null;
  }

  const productType = hexToUtf8(productTypeHex);
  if (productType !== "DIGITAL" && productType !== "PHYSICAL") {
    return null;
  }

  return {
    orderId: hexToUtf8(orderIdHex),
    productType,
    commitment: hexToUtf8(commitmentHex),
  };
}
