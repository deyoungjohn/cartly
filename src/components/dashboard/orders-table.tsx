"use client";

import Link from "next/link";
import { Chip } from "@/components/ui/primitives";
import type { PaymentRow } from "@/lib/dashboard/mock-data";

function formatOrderTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date)} UTC`;
}

export function OrdersTable({
  initialRows,
  emptyTitle = "No sales yet",
  emptyDescription = "Create an encrypted digital product link; Fiber checkouts and settled sales appear here automatically.",
}: {
  initialRows: PaymentRow[];
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (initialRows.length === 0) {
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
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="border-b border-line text-[12px] text-muted">
          <tr>
            <th className="py-2.5 pr-4 font-medium">Product</th>
            <th className="py-2.5 pr-4 font-medium">Date (UTC)</th>
            <th className="py-2.5 pr-4 font-medium">Buyer</th>
            <th className="py-2.5 pr-4 font-medium">Amount</th>
            <th className="py-2.5 pr-4 font-medium">Status</th>
            <th className="py-2.5 pr-4 font-medium">Explorer</th>
            <th className="py-2.5 font-medium text-right">Receipt</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {initialRows.map((row) => (
            <tr key={row.id}>
              <td className="py-3 pr-4">
                <p className="font-semibold text-fg">{row.productTitle}</p>
              </td>
              <td className="whitespace-nowrap py-3 pr-4 text-[12px] tabular-nums text-muted">
                {formatOrderTimestamp(row.createdAt)}
              </td>
              <td className="py-3 pr-4">
                {row.buyerName || row.buyerEmail ? (
                  <div className="min-w-0">
                    {row.buyerName ? (
                      <p className="truncate font-medium text-fg">
                        {row.buyerName}
                      </p>
                    ) : null}
                    {row.buyerEmail ? (
                      <p className="truncate text-[11.5px] text-muted">
                        {row.buyerEmail}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <span className="text-[12px] text-muted">—</span>
                )}
              </td>
              <td className="whitespace-nowrap py-3 pr-4 font-semibold tabular-nums text-fg">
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
                {row.status === "PAID" ? (
                  <a
                    href={row.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="View on-chain Fiber channel funding transaction on Nervos Pudge Explorer (off-chain Fiber payments routed over the same channel share this funding tx)"
                    className="inline-flex items-center gap-1 font-medium text-accent-text hover:underline"
                  >
                    Explorer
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
  );
}
