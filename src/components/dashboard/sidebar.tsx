"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { NotificationBell } from "@/components/dashboard/notification-bell";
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

interface SearchEntry {
  id: string;
  category: "Pages" | "Settings & Cards" | "Products" | "Quick Actions";
  label: string;
  subtitle: string;
  keywords: string;
  icon: IconName;
  href?: string;
  action?: "wallet";
}

interface LiveProductSummary {
  id: string;
  slug: string;
  title: string;
  type: "DIGITAL" | "PHYSICAL";
  priceDisplay: string;
  asset: string;
  active: boolean;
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

const STATIC_SEARCH_ENTRIES: SearchEntry[] = [
  // Pages
  {
    id: "page-overview",
    category: "Pages",
    label: "Overview",
    subtitle: "Revenue metrics, daily rhythm heatmap & Fiber assets",
    keywords: "overview dashboard home revenue chart heatmap analytics",
    icon: "overview",
    href: "/app/overview",
  },
  {
    id: "page-products",
    category: "Pages",
    label: "Products",
    subtitle: "Manage digital & physical products, links & inventory",
    keywords: "products catalog inventory stock links digital physical",
    icon: "links",
    href: "/app/products",
  },
  {
    id: "page-new-product",
    category: "Pages",
    label: "Create New Product",
    subtitle: "Publish a zero-knowledge digital file or physical item",
    keywords: "new product create publish upload digital physical link",
    icon: "plus",
    href: "/app/products/new",
  },
  {
    id: "page-sales",
    category: "Pages",
    label: "Sales",
    subtitle: "Settled orders, receipts, shipping & CSV/PDF statements",
    keywords: "sales orders payments receipts shipping explorer statements",
    icon: "payments",
    href: "/app/sales",
  },
  {
    id: "page-payouts",
    category: "Pages",
    label: "Payouts",
    subtitle: "Execute outbound Fiber settlements & payout ledger",
    keywords: "payouts withdraw settlement fiber send_payment ledger",
    icon: "payouts",
    href: "/app/payouts",
  },
  {
    id: "page-settings",
    category: "Pages",
    label: "Settings",
    subtitle: "Store profile, payout wallet, E2EE vault & notifications",
    keywords: "settings profile preferences config",
    icon: "settings",
    href: "/app/settings",
  },
  {
    id: "page-notifications",
    category: "Pages",
    label: "Notifications",
    subtitle: "Full feed of sales, shipments, stock & wallet alerts",
    keywords: "notifications alerts bell feed inbox",
    icon: "bell",
    href: "/app/notifications",
  },
  {
    id: "page-faucet",
    category: "Pages",
    label: "CUSD Testnet Faucet",
    subtitle: "Claim Pudge testnet CartlyUSD (CUSD) stablecoin",
    keywords: "faucet cusd testnet stablecoin claim xudt",
    icon: "asset",
    href: "/faucet",
  },
  {
    id: "page-demo",
    category: "Pages",
    label: "Live Demo Store",
    subtitle: "Try instant Fiber checkout on sample products",
    keywords: "demo store sandbox try checkout",
    icon: "overview",
    href: "/demo",
  },
  {
    id: "page-docs",
    category: "Pages",
    label: "Documentation",
    subtitle: "Fiber checkout architecture, E2EE & self-hosted FNN",
    keywords: "docs documentation guide api help",
    icon: "payments",
    href: "/docs",
  },

  // Settings & Cards
  {
    id: "card-fiber-status",
    category: "Settings & Cards",
    label: "Fiber Settlement Status",
    subtitle: "Settings | Live merchant & demo node channel telemetry",
    keywords: "fiber node status channels rpc health online testnet pudge",
    icon: "activity",
    href: "/app/settings#fiber-status",
  },
  {
    id: "card-store-profile",
    category: "Settings & Cards",
    label: "Store Profile & Payout Wallet",
    subtitle: "Settings | Store name, payout address & BYO-FNN RPC URL",
    keywords: "store name payout wallet address ckt1 evm byo fnn rpc email sale alerts",
    icon: "wallet",
    href: "/app/settings#store-profile",
  },
  {
    id: "card-e2ee-vault",
    category: "Settings & Cards",
    label: "Zero-Knowledge E2EE Key Vault",
    subtitle: "Settings | Passphrase cloud backup & encrypted key export",
    keywords: "e2ee encryption vault passphrase backup restore keys fragment",
    icon: "digital",
    href: "/app/settings#e2ee-key-vault",
  },
  {
    id: "card-web-notifications",
    category: "Settings & Cards",
    label: "Web Notification Preferences",
    subtitle: "Settings | Toggle sales, shipping, stock & account alerts",
    keywords: "web notifications preferences toggles bell sales shipping stock",
    icon: "bell",
    href: "/app/settings#web-notifications",
  },
  {
    id: "card-email-log",
    category: "Settings & Cards",
    label: "Email Delivery Log",
    subtitle: "Settings | Sent buyer receipts, alerts & onboarding emails",
    keywords: "email log transactional resend delivery receipts welcome",
    icon: "bell",
    href: "/app/settings#email-delivery-log",
  },
  {
    id: "card-statements",
    category: "Settings & Cards",
    label: "Accounting Statements (CSV & PDF)",
    subtitle: "Sales | SHA-256 verified date-range export",
    keywords: "statements csv pdf export accounting tax report date range",
    icon: "payments",
    href: "/app/sales",
  },

  // Quick Actions
  {
    id: "action-wallet",
    category: "Quick Actions",
    label: "Connect or Switch Wallet",
    subtitle: "Open JoyID Passkey, CKB, EVM or email account modal",
    keywords: "connect wallet switch joyid metamask rabby okx sign in account",
    icon: "wallet",
    action: "wallet",
  },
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
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [products, setProducts] = useState<LiveProductSummary[]>([]);
  const productsLoadedRef = useRef(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const loadProductsForSearch = () => {
    if (productsLoadedRef.current) return;
    productsLoadedRef.current = true;
    void fetch("/api/products", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.products)) {
          setProducts(data.products as LiveProductSummary[]);
        }
      })
      .catch(() => {
        productsLoadedRef.current = false;
      });
  };

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const allEntries = useMemo<SearchEntry[]>(() => {
    const productEntries: SearchEntry[] = products.map((prod) => ({
      id: `product-${prod.id}`,
      category: "Products",
      label: prod.title,
      subtitle: `${prod.type === "DIGITAL" ? "Digital" : "Physical"} | ${prod.priceDisplay} ${prod.asset}${prod.active ? "" : " | Paused"}`,
      keywords: `${prod.title} ${prod.slug} ${prod.type} ${prod.asset} product`,
      icon: prod.type === "DIGITAL" ? "digital" : "shipping",
      href: "/app/products",
    }));
    return [...STATIC_SEARCH_ENTRIES, ...productEntries];
  }, [products]);

  const term = query.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!term) return [];
    return allEntries
      .filter((entry) => {
        const hay = `${entry.label} ${entry.subtitle} ${entry.keywords}`.toLowerCase();
        return term.split(/\s+/).every((part) => hay.includes(part));
      })
      .slice(0, 10);
  }, [allEntries, term]);

  useEffect(() => {
    setActiveIdx(0);
  }, [term]);

  const runEntry = (entry: SearchEntry) => {
    setQuery("");
    setSearchFocused(false);
    if (entry.action === "wallet") {
      onOpenWalletModal();
      return;
    }
    if (entry.href) {
      router.push(entry.href);
      onNavigate?.();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = searchResults[activeIdx] ?? searchResults[0];
    if (target) {
      runEntry(target);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!term || searchResults.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % searchResults.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + searchResults.length) % searchResults.length);
    } else if (e.key === "Escape") {
      setSearchFocused(false);
      setQuery("");
    }
  };

  const showResults = searchFocused && term.length > 0;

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
          aria-label="Search workspace"
          className="mx-auto grid size-10 place-items-center rounded-[12px] bg-surface-2 text-muted hover:text-fg"
        >
          <Icon name="search" className="size-[18px]" />
        </button>
      ) : (
        <div ref={searchBoxRef} className="relative">
          <form role="search" onSubmit={handleSubmit} className="relative">
            <FloatingLabelInput
              id="sidebar-nav-search"
              label="Search everything..."
              aria-label="Search pages, settings, products, and cards"
              value={query}
              onFocus={() => {
                setSearchFocused(true);
                loadProductsForSearch();
              }}
              onKeyDown={handleKeyDown}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchFocused(true);
                loadProductsForSearch();
              }}
              className="h-10 pr-8 text-[13px]"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setSearchFocused(false);
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-line/70 text-muted hover:text-fg"
              >
                <Icon name="close" className="size-3" />
              </button>
            ) : null}
          </form>

          {showResults ? (
            <div
              role="listbox"
              aria-label="Workspace search results"
              className="absolute left-0 top-[calc(100%+6px)] z-50 max-h-[min(380px,calc(100vh-200px))] w-[280px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[16px] border border-line bg-surface p-1.5 shadow-[0_22px_50px_-14px_rgba(0,0,0,0.55)]"
            >
              {searchResults.length === 0 ? (
                <p className="px-3 py-4 text-center text-[12.5px] text-muted">
                  No pages, settings, cards, or products match &ldquo;{query.trim()}&rdquo;.
                </p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {searchResults.map((entry, idx) => {
                    const prevCategory =
                      idx > 0 ? searchResults[idx - 1]?.category : null;
                    const showHeader = entry.category !== prevCategory;
                    const isActive = idx === activeIdx;
                    return (
                      <div key={entry.id}>
                        {showHeader ? (
                          <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted first:pt-1">
                            {entry.category}
                          </p>
                        ) : null}
                        <button
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => runEntry(entry)}
                          className={`flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors ${
                            isActive
                              ? "bg-surface-2 text-fg"
                              : "text-fg hover:bg-surface-2/70"
                          }`}
                        >
                          <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
                            <Icon name={entry.icon} className="size-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-semibold text-fg">
                              {entry.label}
                            </span>
                            <span className="block truncate text-[11px] text-muted">
                              {entry.subtitle}
                            </span>
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <SidebarNavList
          items={MAIN_NAV}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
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

interface DashboardSessionContextValue {
  session: MerchantSessionSummary;
  openWalletModal: () => void;
}

const DashboardSessionContext =
  createContext<DashboardSessionContextValue | null>(null);

export function useDashboardSession() {
  return useContext(DashboardSessionContext);
}

const MOBILE_DOCK_NAV: NavItem[] = [...MAIN_NAV, ...FOOTER_NAV];

function FloatingMobileDock() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary mobile navigation"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-[460px] lg:hidden"
    >
      <div className="grid grid-cols-5 items-center gap-1 rounded-[24px] border border-line/90 bg-surface/90 p-1.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.65)] backdrop-blur-xl">
        {MOBILE_DOCK_NAV.map((item) => {
          const active = isNavActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-[18px] px-1 py-2 text-[10.5px] font-semibold transition-all duration-150 ${
                active
                  ? "bg-accent text-accent-ink shadow-xs"
                  : "text-muted hover:bg-surface-2/70 hover:text-fg"
              }`}
            >
              <Icon name={item.icon} className="size-[18px] shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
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
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [session, setSession] = useState<MerchantSessionSummary>(initialSession);

  const openWalletModal = () => setWalletModalOpen(true);

  return (
    <DashboardSessionContext.Provider value={{ session, openWalletModal }}>
    <div className="flex min-h-dvh bg-bg text-fg">
      <aside className="sticky top-0 hidden h-dvh shrink-0 py-3 pl-3 sm:py-4 sm:pl-4 lg:block">
        <div
          className={`h-full rounded-card border border-line bg-surface p-3 shadow-card transition-[width] duration-200 ${
            collapsed ? "w-[72px]" : "w-60"
          }`}
        >
          <SidebarBody
            collapsed={collapsed}
            onToggle={() => setCollapsed((c) => !c)}
            session={session}
            onOpenWalletModal={openWalletModal}
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-4 p-3 pb-28 sm:p-4 sm:pb-28 lg:pb-4">
        <div className="sticky top-2 z-30 lg:hidden">
          <div className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface/95 px-3 py-2.5 shadow-card backdrop-blur-md">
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
            <div className="flex shrink-0 items-center gap-2">
              <div className="rounded-control border border-line bg-surface-2/50">
                <ThemeToggle collapsed />
              </div>
              <NotificationBell />
            </div>
          </div>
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
                  Add your payout wallet address before creating products so
                  Fiber settlements route directly to you.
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

          {children}
        </div>
      </div>

      <FloatingMobileDock />

      <WalletConnectModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        session={session}
        onSessionChange={setSession}
      />
    </div>
    </DashboardSessionContext.Provider>
  );
}
