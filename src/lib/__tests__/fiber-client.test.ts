import { describe, expect, it, vi } from "vitest";
import {
  CARTLY_CUSTOM_RECORD_KEYS,
  decodeCartlyCustomRecords,
  encodeCartlyCustomRecords,
  hashShippingAddress,
} from "@/lib/fiber/custom-records";
import {
  decimalToHexUint,
  FiberRpcClient,
  FiberRpcError,
} from "@/lib/fiber/client";

describe("Fiber custom_records & shipping commitment", () => {
  it("encodes and decodes DIGITAL order metadata cleanly", () => {
    const commitment = "c".repeat(64);
    const encoded = encodeCartlyCustomRecords({
      orderId: "ord_12345",
      productType: "DIGITAL",
      commitment,
    });

    expect(encoded[CARTLY_CUSTOM_RECORD_KEYS.ORDER_ID]).toMatch(/^0x[a-f0-9]+$/);
    const decoded = decodeCartlyCustomRecords(encoded);
    expect(decoded).toEqual({
      orderId: "ord_12345",
      productType: "DIGITAL",
      commitment,
    });
  });

  it("produces deterministic shipping commitment hashes across casing/whitespace", () => {
    const hashA = hashShippingAddress({
      line1: " 123 Jalan Sudirman ",
      city: "Jakarta",
      postalCode: "12190",
      country: "id",
    });
    const hashB = hashShippingAddress({
      line1: "123 jalan sudirman",
      city: "jakarta ",
      postalCode: " 12190 ",
      country: "ID",
    });

    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("FiberRpcClient", () => {
  it("formats decimal amounts to hex uint strings", () => {
    expect(decimalToHexUint(0)).toBe("0x0");
    expect(decimalToHexUint("100000000")).toBe("0x5f5e100");
  });

  it("sends JSON-RPC 2.0 payloads and returns typed results", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        jsonrpc: "2.0",
        id: 1,
        result: {
          invoice_address: "fibt1qtestinvoice",
          invoice: {
            currency: "Fibt",
            data: { timestamp: "0x1", payment_hash: "0x" + "a".repeat(64), attrs: [] },
          },
        },
      }),
    });

    const client = new FiberRpcClient({
      rpcUrl: "http://127.0.0.1:8227",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const res = await client.newInvoice({
      amount: decimalToHexUint(100_000_000),
      currency: "Fibt",
      payment_preimage: "0x" + "b".repeat(64),
    });

    expect(res.invoice_address).toBe("fibt1qtestinvoice");
    expect(mockFetch).toHaveBeenCalledOnce();
    const [, init] = mockFetch.mock.calls[0];
    const body = JSON.parse(init.body as string);
    expect(body.method).toBe("new_invoice");
    expect(body.params[0].currency).toBe("Fibt");
  });

  it("throws FiberRpcError when FNN returns a JSON-RPC error object", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        jsonrpc: "2.0",
        id: 1,
        error: { code: -32602, message: "Invalid payment_hash" },
      }),
    });

    const client = new FiberRpcClient({
      rpcUrl: "http://127.0.0.1:8227",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await expect(client.getInvoice("0xdeadbeef")).rejects.toThrow(FiberRpcError);
  });
});
