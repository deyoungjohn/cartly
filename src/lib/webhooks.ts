import { createHmac, timingSafeEqual } from "node:crypto";
import dns from "node:dns";
import { lookup } from "node:dns/promises";
import net from "node:net";
import { createRequire } from "node:module";
import { db } from "@/lib/db";

export interface OrderPaidWebhookPayload {
  event: "order.paid";
  orderId: string;
  productId: string;
  productType: "DIGITAL";
  amount: string;
  amountDisplay: string;
  asset: "CKB" | "SUSD" | "CUSD" | "RUSD";
  paymentHash: string;
  paidAt: string;
  receiptUrl: string;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim().replace(/^\[|\]$/g, "");
  if (net.isIPv4(trimmed)) {
    const [a, b, c] = trimmed.split(".").map(Number);
    return (
      a === 0 || // 0.0.0.0/8
      a === 10 || // 10.0.0.0/8 (RFC 1918)
      a === 127 || // 127.0.0.0/8 (loopback)
      (a === 169 && b === 254) || // 169.254.0.0/16 (link-local / cloud metadata)
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 (RFC 1918)
      (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 (IETF protocol assignments)
      (a === 192 && b === 0 && c === 2) || // 192.0.2.0/24 (TEST-NET-1)
      (a === 192 && b === 88 && c === 99) || // 192.88.99.0/24 (6to4 relay anycast)
      (a === 192 && b === 168) || // 192.168.0.0/16 (RFC 1918)
      (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 (benchmarking)
      (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 (TEST-NET-2)
      (a === 203 && b === 0 && c === 113) || // 203.0.113.0/24 (TEST-NET-3)
      (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 (CGNAT)
      a >= 224 // multicast & reserved
    );
  }

  if (net.isIPv6(trimmed)) {
    const lower = trimmed.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("::ffff:")) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
      return true;
    }
    if (
      lower.startsWith("64:ff9b:") || // 64:ff9b::/96 NAT64 well-known prefix
      lower.startsWith("100::") || // 100::/64 discard-only
      lower.startsWith("2001:db8:") || // 2001:db8::/32 documentation
      lower.startsWith("2001:0db8:") ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") || // fc00::/7 ULA
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb") || // fe80::/10 link-local
      lower.startsWith("ff") // multicast
    ) {
      return true;
    }
    return false;
  }

  // Unrecognized IP format is treated as unsafe
  return true;
}

export type DnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family: number }>>;

const defaultDnsLookup: DnsLookupFn = (hostname) =>
  lookup(hostname, { all: true });

let cachedSsrfSafeAgent: unknown = null;

/**
 * Returns an undici Agent whose TCP connect lookup validates every resolved IP
 * at connection time against `isPrivateOrReservedIp`, closing DNS-rebinding
 * TOCTOU windows between URL validation and socket connect.
 */
export function getSsrfSafeDispatcher(): unknown {
  if (!cachedSsrfSafeAgent) {
    try {
      const req = createRequire(import.meta.url);
      const undici = req("undici") as {
        Agent: new (opts: {
          connect: {
            lookup: (
              hostname: string,
              options: dns.LookupOptions,
              callback: (
                err: NodeJS.ErrnoException | null,
                address: string | dns.LookupAddress[],
                family?: number
              ) => void
            ) => void;
          };
        }) => unknown;
      };
      cachedSsrfSafeAgent = new undici.Agent({
        connect: {
          lookup: (hostname, options, callback) => {
            dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
              if (err) {
                callback(err, []);
                return;
              }
              const list = Array.isArray(addresses) ? addresses : [];
              if (
                list.length === 0 ||
                list.some((entry) => isPrivateOrReservedIp(entry.address))
              ) {
                callback(
                  new Error(
                    "Blocked outbound connection to a private or reserved network address"
                  ),
                  []
                );
                return;
              }
              if (options && typeof options === "object" && options.all) {
                callback(null, list);
              } else {
                callback(null, list[0].address, list[0].family);
              }
            });
          },
        },
      });
    } catch {
      return undefined;
    }
  }
  return cachedSsrfSafeAgent;
}

/**
 * Validates an outbound webhook URL against SSRF:
 * - Requires HTTPS
 * - Disallows embedded credentials
 * - Blocks localhost/internal hostnames and private/reserved IPv4 & IPv6 ranges
 * - Resolves DNS and ensures every resolved IP is public
 */
export async function assertSafeWebhookUrl(
  rawUrl: string,
  dnsLookup: DnsLookupFn = defaultDnsLookup
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid webhook URL");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Webhook URL must use HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Webhook URL must not contain credentials");
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Webhook URL points to a disallowed internal hostname");
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(
        "Webhook URL resolves to a disallowed internal network address"
      );
    }
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dnsLookup(hostname);
  } catch {
    throw new Error("Could not resolve webhook hostname");
  }

  if (
    records.length === 0 ||
    records.some((r) => isPrivateOrReservedIp(r.address))
  ) {
    throw new Error(
      "Webhook URL resolves to a disallowed internal network address"
    );
  }

  return parsed;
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
    const safeUrl = await assertSafeWebhookUrl(params.targetUrl);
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
      // @ts-expect-error Node fetch supports undici dispatcher
      dispatcher: getSsrfSafeDispatcher(),
    });
    statusCode = res.status;
    if (res.ok) {
      deliveredAt = new Date();
    } else {
      lastError = `HTTP ${res.status}`;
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
