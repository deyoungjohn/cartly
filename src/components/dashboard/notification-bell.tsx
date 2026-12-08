"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import type { DashboardNotification } from "@/app/api/notifications/route";

const SEEN_STORAGE_KEY = "cartly:notifications:seenAt";

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

function kindMeta(kind: DashboardNotification["kind"]): {
  icon: "check" | "shipping" | "alert" | "wallet";
  pillClass: string;
} {
  switch (kind) {
    case "sale":
      return {
        icon: "check",
        pillClass: "bg-success-bg text-success",
      };
    case "shipment":
      return {
        icon: "shipping",
        pillClass: "bg-accent-container text-accent-text",
      };
    case "stock":
      return {
        icon: "alert",
        pillClass: "bg-warn-bg text-warn",
      };
    case "setup":
      return {
        icon: "wallet",
        pillClass: "bg-accent-container text-accent-text",
      };
  }
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<DashboardNotification[]>([]);
  const [seenAt, setSeenAt] = useState<number>(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(SEEN_STORAGE_KEY) ?? "0");
      if (Number.isFinite(saved) && saved > 0) setSeenAt(saved);
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.notifications)) {
          setItems(data.notifications as DashboardNotification[]);
        }
      } catch {
        // non-fatal
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const unreadCount = useMemo(
    () => items.filter((n) => Date.parse(n.createdAt) > seenAt).length,
    [items, seenAt],
  );

  const markAllRead = () => {
    const now = Date.now();
    setSeenAt(now);
    try {
      localStorage.setItem(SEEN_STORAGE_KEY, String(now));
    } catch {
      // ignore
    }
  };

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unreadCount > 0) {
      markAllRead();
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative grid size-9 place-items-center rounded-control border border-line bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <Icon name="bell" className="size-4" />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-accent-ink shadow-xs">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_24px_48px_-16px_rgba(0,0,0,0.32)]"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="text-[13px] font-semibold text-fg">
              Notifications
            </span>
            {items.length > 0 ? (
              <button
                type="button"
                onClick={markAllRead}
                className="text-[11px] font-medium text-accent-text hover:underline"
              >
                Mark all read
              </button>
            ) : null}
          </div>

          <div className="max-h-[320px] overflow-y-auto divide-y divide-line">
            {loading ? (
              <p className="px-4 py-6 text-center text-[12px] text-muted">
                Loading notifications…
              </p>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-[13px] font-medium text-fg">
                  You&apos;re all caught up
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  New sales, shipping reminders, and stock alerts appear here.
                </p>
              </div>
            ) : (
              items.slice(0, 6).map((item) => {
                const meta = kindMeta(item.kind);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60"
                  >
                    <span
                      className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg ${meta.pillClass}`}
                    >
                      <Icon name={meta.icon} className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-fg">
                          {item.title}
                        </span>
                        <span className="shrink-0 text-[11px] tabular-nums text-muted">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[12px] leading-snug text-muted">
                        {item.description}
                      </span>
                    </span>
                  </Link>
                );
              })
            )}
          </div>

          <div className="border-t border-line bg-surface-2/40 p-2.5">
            <Link
              href="/app/notifications"
              onClick={() => setOpen(false)}
              className="flex h-9 w-full items-center justify-center rounded-xl bg-accent px-3 text-[12px] font-semibold text-accent-ink shadow-xs transition-colors hover:bg-accent-hover"
            >
              View all notifications
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
