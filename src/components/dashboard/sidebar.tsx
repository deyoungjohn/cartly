"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "@/components/ui/icons";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { CartlyLogo, ThemeToggle } from "@/components/ui/primitives";
import {
  WalletConnectModal,
  type MerchantSessionSummary,
} from "@/components/dashboard/wallet-connect-modal";

interface NavItem {
  label: string;
  href: string;
  icon: IconName;
  matchPrefix?: string;
  aliasPrefixes?: string[];
}

const MAIN_NAV: NavItem[] = [
  { label: "Overview", href: "/app/overview", icon: "overview", matchPrefix: "/app/overview" },
  { label: "Products", href: "/app/products", icon: "links", matchPrefix: "/app/products" },
  {
    label: "Sales",
    href: "/app/sales",
    icon: "payments",
    matchPrefix: "/app/sales",
    aliasPrefixes: ["/app/payments"],
  },
  { label: "Payouts", href: "/app/payouts", icon: "payouts", matchPrefix: "/app/payouts" },
];

const FOOTER_NAV: NavItem[] = [
  { label: "Settings", href: "/app/settings", icon: "settings", matchPrefix: "/app/settings" },
];

function isNavActive(pathname: string, item: NavItem): boolean {
  if (item.href === "/app/overview" && (pathname === "/app" || pathname === "/app/overview")) {
    return true;
  }
  if (pathname === item.href || (!!item.matchPrefix && pathname.startsWith(`${item.matchPrefix}/`))) {
    return true;
  }
  if (
    item.aliasPrefixes?.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  ) {
    return true;
  }
  return false;
}

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "CT";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function shortAddress(address: string | null): string {
  if (!address) return "No payout wallet yet";
  if (address.length <= 14) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function SidebarNavList({
  items,
  collapsed,
  onNavigate,
}: {
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1">
      {items.map((item) => {
        const active = isNavActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            className={`flex items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-[14px] font-medium transition-colors ${
              collapsed ? "justify-center px-0" : ""
            } ${
              active
                ? "bg-accent text-accent-ink shadow-sm"
                : "text-muted hover:bg-surface-2 hover:text-fg"
            }`}
          >
            <Icon name={item.icon} className="size-[17px] shrink-0" />
            {collapsed ? null : <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarBody({
  collapsed,
  onToggle,
  onNavigate,
  session,
  onOpenWalletModal,
}: {
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
  session: MerchantSessionSummary;
  onOpenWalletModal: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = term
    ? [...MAIN_NAV, ...FOOTER_NAV].filter((item) =>
        item.label.toLowerCase().includes(term)
      )
    : MAIN_NAV;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (matches.length > 0) {
      router.push(matches[0].href);
      setQuery("");
      onNavigate?.();
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      <div className={`flex items-center gap-2.5 ${collapsed ? "flex-col" : "px-1"}`}>
        <Link
          href="/app/overview"
          onClick={onNavigate}
          aria-label="Cartly Overview"
          className="flex min-w-0 flex-1 items-center gap-2.5"
        >
          <CartlyLogo className="size-8 shrink-0" />
          {collapsed ? null : (
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate font-heading text-[15px] font-semibold tracking-tight text-fg">
                Cartly
              </span>
              <span className="truncate text-xs text-muted">
                {session.merchant.name}
              </span>
            </span>
          )}
        </Link>
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-line text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Icon name="sidebar" className="size-4" />
          </button>
        ) : null}
      </div>

      {collapsed ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label="Search"
          className="mx-auto grid size-10 place-items-center rounded-[12px] bg-surface-2 text-muted hover:text-fg"
        >
          <Icon name="search" className="size-[18px]" />
        </button>
      ) : (
        <form role="search" onSubmit={handleSubmit} className="relative">
          <FloatingLabelInput
            id="sidebar-nav-search"
            label="Search pages..."
            aria-label="Search pages or sale ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-10 pr-8 text-[13px]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-line/70 text-muted hover:text-fg"
            >
              <Icon name="close" className="size-3" />
            </button>
          ) : null}
        </form>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {matches.length === 0 ? (
          <p className="px-3 py-2 text-[13px] text-muted">
            No page matches your search.
          </p>
        ) : (
          <SidebarNavList
            items={matches}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        )}
      </div>

      <div className="flex flex-col gap-1">
        <ThemeToggle collapsed={collapsed} />
        <SidebarNavList
          items={FOOTER_NAV}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
        <div className="mt-2">
          <button
            type="button"
            onClick={onOpenWalletModal}
            className={`flex w-full items-center gap-2.5 rounded-[14px] border border-line bg-surface-2/60 p-2 text-left transition-colors hover:border-accent/50 hover:bg-surface-2 ${
              collapsed ? "justify-center" : ""
            }`}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-accent-container font-heading text-xs font-bold text-accent-text">
              {getInitials(session.merchant.name)}
            </span>
            {collapsed ? null : (
              <>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate text-[13px] font-semibold text-fg">
                    {session.authenticated
                      ? session.merchant.name
                      : "Connect Wallet"}
                  </span>
                  <span className="truncate text-[11px] text-muted">
                    {shortAddress(session.merchant.walletAddress)}
                  </span>
                </span>
                <Icon
                  name="chevronsUpDown"
                  className="size-3.5 shrink-0 text-muted"
                />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DashboardShell({
  initialSession,
  children,
}: {
  initialSession: MerchantSessionSummary;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [session, setSession] = useState<MerchantSessionSummary>(initialSession);

  return (
    <div className="flex min-h-dvh bg-bg text-fg">
      <aside className="sticky top-0 hidden h-dvh shrink-0 py-3 pl-3 sm:py-4 sm:pl-4 md:block">
        <div
          className={`h-full rounded-card border border-line bg-surface p-3 shadow-card transition-[width] duration-200 ${
            collapsed ? "w-[72px]" : "w-60"
          }`}
        >
          <SidebarBody
            collapsed={collapsed}
            onToggle={() => setCollapsed((c) => !c)}
            session={session}
            onOpenWalletModal={() => setWalletModalOpen(true)}
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-4">
        <div className="sticky top-0 z-30 md:hidden">
          <div className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-3 py-2.5 shadow-card">
            <Link href="/app/overview" className="flex min-w-0 items-center gap-2.5">
              <CartlyLogo className="size-8 shrink-0" />
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate font-heading text-[15px] font-semibold text-fg">
                  Cartly
                </span>
                <span className="truncate text-xs text-muted">
                  {session.merchant.name}
                </span>
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label="Toggle menu"
              className="grid size-10 place-items-center rounded-control border border-line text-fg hover:bg-surface-2"
            >
              <Icon name={mobileOpen ? "close" : "menu"} className="size-[18px]" />
            </button>
          </div>
          {mobileOpen ? (
            <div className="mt-2 rounded-card border border-line bg-surface p-3 shadow-card">
              <SidebarBody
                collapsed={false}
                onNavigate={() => setMobileOpen(false)}
                session={session}
                onOpenWalletModal={() => {
                  setMobileOpen(false);
                  setWalletModalOpen(true);
                }}
              />
            </div>
          ) : null}
        </div>

        <div className="mx-auto flex w-full min-w-0 max-w-[1180px] flex-col gap-4 lg:px-4">
          {session.isDemo ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent-container/70 px-4 py-3 text-[13px]">
              <div className="flex items-center gap-2.5">
                <span className="size-2 shrink-0 rounded-full bg-accent" />
                <p className="text-fg">
                  Viewing the shared{" "}
                  <strong className="font-semibold">Nusantara Studio</strong>{" "}
                  demo workspace. Sign up with email or connect your wallet to
                  launch your own store.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-[12px] font-semibold text-accent-ink shadow-sm hover:bg-accent-hover"
              >
                <Icon name="wallet" className="size-3.5" />
                Sign In / Connect Wallet
              </button>
            </div>
          ) : !session.merchant.walletAddress ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn-bg/80 px-4 py-3 text-[13px]">
              <div className="flex items-center gap-2.5">
                <span className="size-2 shrink-0 rounded-full bg-warn" />
                <p className="text-fg">
                  <strong className="font-semibold">Action required:</strong>{" "}
                  Link a payout wallet address before creating your first
                  product.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-[12px] font-semibold text-accent-ink shadow-sm hover:bg-accent-hover"
              >
                <Icon name="wallet" className="size-3.5" />
                Link Payout Wallet
              </button>
            </div>
          ) : null}

          <main className="min-w-0">{children}</main>
        </div>
      </div>

      <WalletConnectModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        session={session}
        onSessionChange={setSession}
      />
    </div>
  );
}
