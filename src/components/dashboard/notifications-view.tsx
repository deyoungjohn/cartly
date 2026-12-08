"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/dashboard/page-header";
import { AnimatedPagination } from "@/components/ui/animated-pagination";
import { Card, Chip } from "@/components/ui/primitives";
import type { DashboardNotification } from "@/app/api/notifications/route";

const PAGE_SIZE = 10;

function formatTimestamp(iso: string): string {
  return `${new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(new Date(iso))} UTC`;
}

function kindLabel(kind: DashboardNotification["kind"]): {
  label: string;
  tone: "success" | "teal" | "warn" | "muted";
} {
  switch (kind) {
    case "sale":
      return { label: "Sale", tone: "success" };
    case "shipment":
      return { label: "Shipment", tone: "teal" };
    case "stock":
      return { label: "Inventory", tone: "warn" };
    case "setup":
      return { label: "Account", tone: "muted" };
  }
}

export function NotificationsView() {
  const [items, setItems] = useState<DashboardNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/notifications?limit=all", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.notifications)) {
          setItems(data.notifications as DashboardNotification[]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return items.slice(start, start + PAGE_SIZE);
  }, [items, safePage]);

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Real-time web alerts for your store—available whether or not you set a notification email."
        action={
          <Link
            href="/app/settings#web-notifications"
            className="inline-flex h-9 items-center rounded-control border border-line bg-surface px-3.5 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2"
          >
            Notification settings
          </Link>
        }
      />

      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">
              All notifications
            </h2>
            <p className="text-[13px] text-muted">
              {loading
                ? "Loading…"
                : `${items.length} ${items.length === 1 ? "notification" : "notifications"}`}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="flex min-h-[160px] items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 text-[13px] text-muted">
            Loading notifications…
          </div>
        ) : items.length === 0 ? (
          <div className="flex min-h-[160px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-fg">
              No notifications yet
            </p>
            <p className="mt-1 max-w-md text-[13px] text-muted">
              Sales, shipping reminders, stock alerts, and account notices will
              appear here based on your web notification preferences in Settings.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-line text-[12px] text-muted">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Type</th>
                    <th className="py-2.5 pr-4 font-medium">Notification</th>
                    <th className="py-2.5 pr-4 font-medium">Time (UTC)</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {pageRows.map((item) => {
                    const badge = kindLabel(item.kind);
                    return (
                      <tr key={item.id}>
                        <td className="py-3 pr-4 align-top">
                          <Chip tone={badge.tone}>{badge.label}</Chip>
                        </td>
                        <td className="py-3 pr-4 align-top">
                          <p className="font-semibold text-fg">{item.title}</p>
                          <p className="mt-0.5 text-[12px] text-muted">
                            {item.description}
                          </p>
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4 align-top text-[12px] tabular-nums text-muted">
                          {formatTimestamp(item.createdAt)}
                        </td>
                        <td className="whitespace-nowrap py-3 text-right align-top">
                          <Link
                            href={item.href}
                            className="font-medium text-accent-text hover:underline"
                          >
                            Open
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <AnimatedPagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={items.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </>
        )}
      </Card>
    </>
  );
}
