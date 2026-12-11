"use client";

import Link from "next/link";
import { useState } from "react";
import { Chip } from "@/components/ui/primitives";
import type { PaymentRow } from "@/lib/dashboard/mock-data";

export function OrdersTable({
  initialRows,
  emptyTitle = "No sales yet",
  emptyDescription = "Create a digital or physical product link; settled Fiber sales appear here as soon as a customer completes payment.",
}: {
  initialRows: PaymentRow[];
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const [rows, setRows] = useState<PaymentRow[]>(initialRows);
  const [shippingId, setShippingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const markShipped = async (orderId: string) => {
    setShippingId(orderId);
    setActionError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/fulfill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setRows((prev) =>
          prev.map((r) =>
            r.id === orderId ? { ...r, fulfillmentStatus: "SHIPPED" } : r
          )
        );
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(
          res.status === 401
            ? (data.error ??
                "Demo workspace is read-only. Sign in with your merchant account to mark orders as shipped.")
            : (data.error ?? "Could not update shipment status. Please try again.")
        );
      }
    } catch {
      setActionError("Network error while updating shipment status.");
    } finally {
      setShippingId(null);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="flex min-h-[160px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-10 text-center">
        <p className="text-[14px] font-semibold text-fg">{emptyTitle}</p>
        <p className="mt-1 max-w-md text-[13px] text-muted">
          {emptyDescription}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-control border border-danger/25 bg-danger-bg px-3.5 py-2.5 text-[12.5px] font-medium text-danger"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="shrink-0 text-[11px] underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-line text-[12px] text-muted">
            <tr>
              <th className="py-2.5 pr-4 font-medium">Product</th>
              <th className="py-2.5 pr-4 font-medium">Type</th>
              <th className="py-2.5 pr-4 font-medium">Amount</th>
              <th className="py-2.5 pr-4 font-medium">Status</th>
              <th className="py-2.5 pr-4 font-medium">Fulfillment</th>
              <th className="py-2.5 pr-4 font-medium">Explorer</th>
              <th className="py-2.5 font-medium text-right">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="py-3 pr-4">
                  <p className="font-semibold text-fg">{row.productTitle}</p>
                </td>
                <td className="py-3 pr-4">
                  <Chip tone={row.productType === "DIGITAL" ? "teal" : "muted"}>
                    {row.productType}
                  </Chip>
                </td>
                <td className="py-3 pr-4 font-semibold tabular-nums text-fg">
                  {row.amountDisplay} {row.asset}
                </td>
                <td className="py-3 pr-4">
                  <Chip
                    tone={
                      row.status === "PAID"
                        ? "success"
                        : row.status === "PENDING"
                          ? "warn"
                          : "danger"
                    }
                  >
                    {row.status}
                  </Chip>
                </td>
                <td className="py-3 pr-4">
                  {row.productType === "PHYSICAL" &&
                  row.status === "PAID" &&
                  row.fulfillmentStatus === "AWAITING_SHIPMENT" ? (
                    <button
                      type="button"
                      disabled={shippingId === row.id}
                      onClick={() => void markShipped(row.id)}
                      className="inline-flex h-7 items-center rounded-control bg-accent px-2.5 text-[12px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                    >
                      {shippingId === row.id ? "Saving…" : "Mark shipped"}
                    </button>
                  ) : (
                    <span className="text-[12px] text-muted">
                      {row.fulfillmentStatus.replace(/_/g, " ")}
                    </span>
                  )}
                </td>
                <td className="py-3 pr-4">
                  {row.status === "PAID" ? (
                    <a
                      href={row.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent-text hover:underline"
                    >
                      Explorer ↗
                    </a>
                  ) : (
                    <span className="text-[12px] text-muted">—</span>
                  )}
                </td>
                <td className="py-3 text-right">
                  {row.status === "PAID" ? (
                    <Link
                      href={`/receipt/${row.id}`}
                      className="font-medium text-accent-text hover:underline"
                    >
                      Receipt
                    </Link>
                  ) : (
                    <span className="text-[12px] text-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
