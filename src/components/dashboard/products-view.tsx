"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/dashboard/page-header";
import { Icon } from "@/components/ui/icons";
import { Card, Chip } from "@/components/ui/primitives";
import {
  appendLinkKeyToUrl,
  getMerchantLinkKey,
} from "@/lib/crypto/browser";

export interface ProductListItem {
  id: string;
  slug: string;
  type: "DIGITAL" | "PHYSICAL";
  title: string;
  description: string;
  priceDisplay: string;
  asset: "RUSD" | "CKB";
  active: boolean;
  e2eeClientEncrypted?: boolean;
  fileName: string | null;
  fileSizeBytes: number | null;
  fileSha256: string | null;
  stockCount: number | null;
  orderCount: number;
  paymentLink: string;
  createdAt: string;
}

export function ProductsView() {
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadProducts = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/products");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load products");
      setProducts(data.products ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Database unavailable — start PostgreSQL to load products."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProducts();
  }, []);

  const copyLink = async (item: ProductListItem) => {
    try {
      const fullLink = item.e2eeClientEncrypted
        ? appendLinkKeyToUrl(item.paymentLink, getMerchantLinkKey(item.slug))
        : item.paymentLink;
      await navigator.clipboard.writeText(fullLink);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const toggleActive = async (item: ProductListItem) => {
    const res = await fetch(`/api/products/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !item.active }),
    });
    if (res.ok) {
      setProducts((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, active: !p.active } : p))
      );
    }
  };

  return (
    <>
      <PageHeader
        title="Products & payment links"
        description="Every product gets an instant hosted /pay/[slug] link for WhatsApp, Instagram, or storefront checkout."
        action={
          <Link
            href="/app/products/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-control bg-accent px-3.5 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            <Icon name="plus" className="size-4" />
            New product
          </Link>
        }
      />

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">All products</h2>
            <p className="text-[13px] text-muted">
              {products.length} {products.length === 1 ? "product" : "products"}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="flex min-h-[180px] items-center justify-center text-[13px] text-muted">
            Loading products…
          </div>
        ) : error ? (
          <div className="rounded-[14px] border border-dashed border-line bg-surface-2/25 p-8 text-center">
            <p className="text-[14px] font-semibold text-fg">Could not load products</p>
            <p className="mt-1 text-[13px] text-muted">{error}</p>
          </div>
        ) : products.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-12 text-center">
            <p className="text-[14px] font-semibold text-fg">No products yet</p>
            <p className="mt-1 max-w-md text-[13px] text-muted">
              Create your first Digital or Physical product to generate an
              instant Fiber payment link.
            </p>
            <Link
              href="/app/products/new"
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
            >
              <Icon name="plus" className="size-4" />
              Create product
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-line text-[12px] text-muted">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Product</th>
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium">Price</th>
                  <th className="py-2.5 pr-4 font-medium">Fulfillment</th>
                  <th className="py-2.5 pr-4 font-medium">Hosted Link</th>
                  <th className="py-2.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3.5 pr-4">
                      <p className="font-semibold text-fg">{item.title}</p>
                      <p className="font-mono text-[12px] text-muted">
                        /pay/{item.slug}
                      </p>
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Chip tone={item.type === "DIGITAL" ? "teal" : "muted"}>
                          {item.type}
                        </Chip>
                        {item.e2eeClientEncrypted ? (
                          <Chip tone="success">E2EE</Chip>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 font-semibold tabular-nums text-fg">
                      {item.priceDisplay} {item.asset}
                    </td>
                    <td className="py-3.5 pr-4 text-muted">
                      {item.type === "DIGITAL" ? (
                        <span className="font-mono text-[12px]">
                          {item.fileName ?? "Encrypted"} ·{" "}
                          {item.fileSha256?.slice(0, 8)}…
                        </span>
                      ) : (
                        <span>{item.stockCount ?? 0} in stock · Shipping</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4">
                      <button
                        type="button"
                        onClick={() => copyLink(item)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-surface-2/60 px-2.5 text-[12px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-text"
                      >
                        <Icon name="links" className="size-3.5" />
                        {copiedId === item.id ? "Copied!" : "Copy link"}
                      </button>
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center gap-2.5">
                        <span className={`text-[12px] font-medium ${item.active ? "text-success" : "text-muted"}`}>
                          {item.active ? "Active" : "Paused"}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.active}
                          aria-label={item.active ? `Pause ${item.title}` : `Activate ${item.title}`}
                          onClick={() => toggleActive(item)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                            item.active ? "bg-accent" : "bg-line"
                          }`}
                        >
                          <span
                            className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                              item.active ? "translate-x-6" : "translate-x-1"
                            }`}
                          />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
