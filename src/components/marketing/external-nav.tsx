"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { CartlyLogo } from "@/components/ui/primitives";
import { applyThemeWithRectangleTransition } from "@/lib/theme-transition";

interface NavMenuItem {
  label: string;
  note: string;
  href: string;
}

interface NavMenuGroup {
  label: string;
  items: NavMenuItem[];
  overview?: { label: string; href: string };
}

const MENUS: NavMenuGroup[] = [
  {
    label: "Product",
    items: [
      {
        label: "Digital Pay-to-Decrypt",
        note: "AES-256-GCM files unlocked atomically by Fiber HTLC preimages.",
        href: "/#how-it-works",
      },
      {
        label: "Physical Commerce",
        note: "Shipping capture, atomic stock decrement, and signed webhooks.",
        href: "/#features",
      },
      {
        label: "Instant Payment Links",
        note: "Shareable /pay/[slug] links for WhatsApp, Instagram, and X.",
        href: "/#features",
      },
      {
        label: "Live Demo Store",
        note: "Test a real Digital & Physical Fiber checkout end-to-end.",
        href: "/demo",
      },
    ],
    overview: {
      label: "Open Merchant Dashboard",
      href: "/app/overview",
    },
  },
];

function NavThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("dark");

  useEffect(() => {
    const current = document.documentElement.getAttribute("data-theme");
    if (current === "light" || current === "dark") {
      setTheme(current);
    }
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    applyThemeWithRectangleTransition(next, setTheme);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
      className="grid size-11 shrink-0 place-items-center rounded-full border border-line bg-surface/80 text-muted transition-colors hover:bg-surface-2 hover:text-fg"
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} className="size-4" />
    </button>
  );
}

/**
 * Floating Liquid Glass Navbar for external Cartly pages ONLY (/, /demo).
 * Never mount on internal (/app/*) or dynamically generated (/pay/[slug], /receipt/[orderId]) pages.
 */
export function ExternalNav({ extra }: { extra?: React.ReactNode } = {}) {
  const [open, setOpen] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (bar.current && !bar.current.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  return (
    <div className="sticky top-0 z-50 px-2 pt-2 sm:px-4 sm:pt-3">
      <header
        ref={bar}
        className={`relative mx-auto flex h-16 max-w-[1240px] items-center gap-6 rounded-full px-3 transition-[background,border-color] duration-300 sm:px-4 ${
          scrolled ? "glass !rounded-full" : "border border-transparent"
        }`}
      >
        <Link
          href="/"
          aria-label="Cartly home"
          className="flex shrink-0 items-center gap-2.5"
        >
          <CartlyLogo className="size-8" />
          <span className="font-heading text-[18px] font-bold tracking-tight text-fg">
            Cartly
          </span>
        </Link>

        <nav
          aria-label="Main"
          className="mx-auto hidden items-center gap-1 rounded-full p-1 lg:flex"
        >
          {MENUS.map((m) => (
            <div
              key={m.label}
              className="relative"
              onMouseEnter={() => setOpen(m.label)}
              onMouseLeave={() => setOpen((o) => (o === m.label ? null : o))}
            >
              <button
                type="button"
                aria-expanded={open === m.label}
                onClick={() => setOpen((o) => (o === m.label ? null : m.label))}
                className={`flex h-10 items-center gap-1 rounded-full px-4 text-[14px] font-medium transition-colors ${
                  open === m.label
                    ? "bg-accent text-accent-ink"
                    : "text-fg hover:bg-surface-2"
                }`}
              >
                {m.label}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`size-3.5 transition-transform ${
                    open === m.label ? "rotate-180" : ""
                  }`}
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              {open === m.label ? (
                <div className="absolute left-1/2 top-full w-[320px] -translate-x-1/2 pt-3">
                  <ul className="rounded-2xl border border-line bg-surface p-2 shadow-card">
                    {m.items.map((it) => (
                      <li key={it.label}>
                        <Link
                          href={it.href}
                          className="flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-2"
                          onClick={() => setOpen(null)}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-[14px] font-semibold text-fg">
                              {it.label}
                            </span>
                            <span className="block text-[13px] leading-5 text-muted">
                              {it.note}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                    {m.overview ? (
                      <li className="mt-1 border-t border-line pt-1">
                        <Link
                          href={m.overview.href}
                          onClick={() => setOpen(null)}
                          className="flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] font-semibold text-accent-text hover:bg-surface-2"
                        >
                          {m.overview.label}
                        </Link>
                      </li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
            </div>
          ))}

          <Link
            href="/#how-it-works"
            className="flex h-10 items-center rounded-full px-4 text-[14px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            How it works
          </Link>
          <Link
            href="/demo"
            className="flex h-10 items-center rounded-full px-4 text-[14px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            Live Demo
          </Link>
          <Link
            href="/faucet"
            className="flex h-10 items-center rounded-full px-4 text-[14px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            Faucet
          </Link>
          <Link
            href="/docs"
            className="flex h-10 items-center rounded-full px-4 text-[14px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            Docs
          </Link>
          <Link
            href="/#faq"
            className="flex h-10 items-center rounded-full px-4 text-[14px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            FAQ
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          {extra}
          <NavThemeToggle />
          <Link
            href="/app/overview"
            className="hidden h-11 items-center rounded-full bg-accent px-5 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover sm:inline-flex"
          >
            Open the app
          </Link>
          <button
            type="button"
            aria-label={mobile ? "Close menu" : "Open menu"}
            aria-expanded={mobile}
            onClick={() => setMobile((v) => !v)}
            className="grid size-11 place-items-center rounded-full border border-line bg-surface/80 text-fg lg:hidden"
          >
            <Icon name={mobile ? "close" : "menu"} className="size-[18px]" />
          </button>
        </div>

        {mobile ? (
          <div className="absolute inset-x-0 top-[72px] rounded-2xl border border-line bg-surface p-4 shadow-card lg:hidden">
            {MENUS.map((m) => (
              <div key={m.label} className="mb-3">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {m.label}
                </p>
                <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {m.items.map((it) => (
                    <li key={it.label}>
                      <Link
                        href={it.href}
                        onClick={() => setMobile(false)}
                        className="block rounded-lg px-2 py-2 text-[14px] font-medium text-fg hover:bg-surface-2"
                      >
                        {it.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="border-t border-line/70 pt-3">
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/#how-it-works"
                  onClick={() => setMobile(false)}
                  className="flex h-10 items-center justify-center whitespace-nowrap rounded-full border border-line bg-surface-2/40 px-3 text-[13.5px] font-semibold text-fg transition-colors hover:bg-surface-2"
                >
                  How it works
                </Link>
                <Link
                  href="/demo"
                  onClick={() => setMobile(false)}
                  className="flex h-10 items-center justify-center whitespace-nowrap rounded-full border border-line bg-surface-2/40 px-3 text-[13.5px] font-semibold text-fg transition-colors hover:bg-surface-2"
                >
                  Live Demo
                </Link>
                <Link
                  href="/faucet"
                  onClick={() => setMobile(false)}
                  className="flex h-10 items-center justify-center whitespace-nowrap rounded-full border border-line bg-surface-2/40 px-3 text-[13.5px] font-semibold text-fg transition-colors hover:bg-surface-2"
                >
                  Faucet
                </Link>
                <Link
                  href="/docs"
                  onClick={() => setMobile(false)}
                  className="flex h-10 items-center justify-center whitespace-nowrap rounded-full border border-line bg-surface-2/40 px-3 text-[13.5px] font-semibold text-fg transition-colors hover:bg-surface-2"
                >
                  Docs
                </Link>
              </div>
              <Link
                href="/app/overview"
                onClick={() => setMobile(false)}
                className="mt-2.5 flex h-11 w-full items-center justify-center whitespace-nowrap rounded-full bg-accent px-4 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
              >
                Open the app
              </Link>
            </div>
          </div>
        ) : null}
      </header>
    </div>
  );
}
