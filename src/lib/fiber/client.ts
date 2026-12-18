import {
  PUDGE_CUSD_UDT_SCRIPT,
  PUDGE_SUSD_UDT_SCRIPT,
  type SupportedAsset,
} from "@/lib/assets";
import { assertSafeWebhookUrl, ssrfSafeFetch } from "@/lib/webhooks";
import type {
  FiberCurrency,
  GetInvoiceResult,
  InvoiceObject,
  JsonRpcResponse,
  ListChannelsResult,
  NewInvoiceParams,
  NewInvoiceResult,
  NodeInfoResult,
  SendPaymentParams,
  SendPaymentResult,
  UdtTypeScript,
} from "./types";

export class FiberRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(`Fiber RPC error (${code}): ${message}`);
    this.name = "FiberRpcError";
    this.code = code;
    this.data = data;
  }
}

export interface FiberRpcClientOptions {
  rpcUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /**
   * When true (for merchant-supplied customFnnRpcUrl), enforce HTTPS +
   * public-IP SSRF validation and DNS-rebinding-safe socket connect on every
   * outbound JSON-RPC call.
   */
  enforcePublicHttps?: boolean;
}

export function decimalToHexUint(amount: string | bigint | number): string {
  const value = typeof amount === "bigint" ? amount : BigInt(amount);
  if (value < BigInt(0)) {
    throw new Error("Fiber uint amount cannot be negative");
  }
  return `0x${value.toString(16)}`;
}

export function getConfiguredFiberCurrency(): FiberCurrency {
  const raw = process.env.FIBER_CURRENCY ?? "Fibt";
  if (raw === "Fibb" || raw === "Fibt" || raw === "Fibd") {
    return raw;
  }
  throw new Error(`Unsupported FIBER_CURRENCY: ${raw}`);
}

export function getConfiguredRusdUdtScript(): UdtTypeScript | undefined {
  const raw = process.env.FIBER_RUSD_UDT_TYPE_SCRIPT_JSON?.trim();
  if (!raw) return undefined;
  return JSON.parse(raw) as UdtTypeScript;
}

export function getConfiguredSusdUdtScript(): UdtTypeScript {
  const raw = process.env.FIBER_SUSD_UDT_TYPE_SCRIPT_JSON?.trim();
  if (raw) return JSON.parse(raw) as UdtTypeScript;
  return PUDGE_SUSD_UDT_SCRIPT;
}

export function getConfiguredCusdUdtScript(): UdtTypeScript {
  const raw = process.env.FIBER_CUSD_UDT_TYPE_SCRIPT_JSON?.trim();
  if (raw) return JSON.parse(raw) as UdtTypeScript;
  return PUDGE_CUSD_UDT_SCRIPT;
}

export function getConfiguredUdtScript(
  asset: SupportedAsset
): UdtTypeScript | undefined {
  switch (asset) {
    case "SUSD":
      return getConfiguredSusdUdtScript();
    case "CUSD":
      return getConfiguredCusdUdtScript();
    case "RUSD":
      return getConfiguredRusdUdtScript();
    case "CKB":
    default:
      return undefined;
  }
}

/**
 * Strictly server-side JSON-RPC 2.0 client for Nervos Fiber Network Node (FNN).
 */
export class FiberRpcClient {
  private readonly rpcUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly enforcePublicHttps: boolean;
  private nextId = 1;

  constructor(options: FiberRpcClientOptions) {
    if (!options.rpcUrl) {
      throw new Error("FiberRpcClient requires rpcUrl");
    }
    this.rpcUrl = options.rpcUrl;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.enforcePublicHttps = options.enforcePublicHttps ?? false;
  }

  private async call<TResult>(
    method: string,
    params: unknown[] = []
  ): Promise<TResult> {
    if (this.enforcePublicHttps) {
      await assertSafeWebhookUrl(this.rpcUrl);
    }

    const id = this.nextId++;
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response =
        this.enforcePublicHttps && this.fetchImpl === fetch
          ? await ssrfSafeFetch(this.rpcUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body,
              timeoutMs: this.timeoutMs,
              signal: controller.signal,
            })
          : await this.fetchImpl(this.rpcUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body,
              redirect: "error",
              signal: controller.signal,
            });

      if (!response.ok) {
        throw new Error(
          `Fiber RPC HTTP ${response.status} calling ${method}: ${await response.text()}`
        );
      }

      const payload = (await response.json()) as JsonRpcResponse<TResult>;
      if (payload.error) {
        throw new FiberRpcError(
          payload.error.code,
          payload.error.message,
          payload.error.data
        );
      }
      if (payload.result === undefined) {
        throw new Error(`Fiber RPC ${method} returned empty result`);
      }
      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async nodeInfo(): Promise<NodeInfoResult> {
    return this.call<NodeInfoResult>("node_info", []);
  }

  async listChannels(params?: {
    peer_id?: string;
    include_closed?: boolean;
  }): Promise<ListChannelsResult> {
    return this.call<ListChannelsResult>("list_channels", [params ?? {}]);
  }

  async newInvoice(params: NewInvoiceParams): Promise<NewInvoiceResult> {
    return this.call<NewInvoiceResult>("new_invoice", [params]);
  }

  async getInvoice(paymentHash: string): Promise<GetInvoiceResult> {
    return this.call<GetInvoiceResult>("get_invoice", [
      { payment_hash: paymentHash },
    ]);
  }

  async parseInvoice(invoice: string): Promise<{ invoice: InvoiceObject }> {
    return this.call<{ invoice: InvoiceObject }>("parse_invoice", [
      { invoice },
    ]);
  }

  async sendPayment(params: SendPaymentParams): Promise<SendPaymentResult> {
    return this.call<SendPaymentResult>("send_payment", [params]);
  }
}

export function createMerchantFiberClient(): FiberRpcClient {
  const rpcUrl = process.env.MERCHANT_FNN_RPC_URL;
  if (!rpcUrl) {
    throw new Error("MERCHANT_FNN_RPC_URL is not configured");
  }
  return new FiberRpcClient({ rpcUrl });
}

/**
 * Returns a FiberRpcClient targeting the merchant's own self-hosted HTTPS FNN
 * RPC endpoint when configured (Bring-Your-Own-FNN), falling back to Cartly's
 * managed Pudge testnet node.
 */
export function createFiberClientForMerchant(
  customFnnRpcUrl?: string | null
): FiberRpcClient {
  const trimmed = customFnnRpcUrl?.trim();
  if (trimmed) {
    return new FiberRpcClient({ rpcUrl: trimmed, enforcePublicHttps: true });
  }
  return createMerchantFiberClient();
}

export function createDemoBuyerFiberClient(): FiberRpcClient {
  const rpcUrl = process.env.DEMO_BUYER_FNN_RPC_URL;
  if (!rpcUrl) {
    throw new Error("DEMO_BUYER_FNN_RPC_URL is not configured");
  }
  return new FiberRpcClient({ rpcUrl });
}
