"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DOC_GROUPS, DOC_PAGES, type DocPage } from "@/components/docs/docs-content";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Icon } from "@/components/ui/icons";
import { CartlyLogo } from "@/components/ui/primitives";
import { applyThemeWithRectangleTransition } from "@/lib/theme-transition";

const GITHUB_REPO_URL = "https://github.com/deyoungjohn/cartly";

function GitHubIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

export function DocsShell() {
  const [activeSlug, setActiveSlug] = useState<string>(DOC_PAGES[0].slug);
  const [activeHeading, setActiveHeading] = useState<string>(
    DOC_PAGES[0].headings[0]?.id ?? ""
  );
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const activeIndex = Math.max(
    0,
    DOC_PAGES.findIndex((p) => p.slug === activeSlug)
  );
  const activePage: DocPage = DOC_PAGES[activeIndex] ?? DOC_PAGES[0];
  const prevPage = activeIndex > 0 ? DOC_PAGES[activeIndex - 1] : null;
  const nextPage =
    activeIndex < DOC_PAGES.length - 1 ? DOC_PAGES[activeIndex + 1] : null;

  // Sync theme state on mount
  useEffect(() => {
    const current = document.documentElement.getAttribute("data-theme");
    if (current === "light" || current === "dark") {
      setTheme(current);
    }
  }, []);

  // Read initial hash (#slug) and listen for hashchange
  useEffect(() => {
    const syncFromHash = () => {
      const raw = window.location.hash.replace(/^#/, "").trim();
      if (!raw) return;
      const matchedPage = DOC_PAGES.find((p) => p.slug === raw);
      if (matchedPage) {
        setActiveSlug(matchedPage.slug);
        setActiveHeading(matchedPage.headings[0]?.id ?? "");
      }
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  // Global Ctrl+K / Cmd+K search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Track active H2 heading within current page
  useEffect(() => {
    setActiveHeading(activePage.headings[0]?.id ?? "");
    const elements = activePage.headings
      .map((h) => document.getElementById(h.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveHeading(visible[0].target.id);
        }
      },
      { rootMargin: "-96px 0px -60% 0px", threshold: 0.05 }
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [activePage]);

  const navigateToPage = (slug: string, headingId?: string) => {
    setActiveSlug(slug);
    setSearchOpen(false);
    setMobileNavOpen(false);
    setSearchQuery("");
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${slug}`);
      if (headingId) {
        setTimeout(() => {
          document
            .getElementById(headingId)
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 40);
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return DOC_PAGES;
    return DOC_PAGES.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.lead.toLowerCase().includes(q) ||
        p.group.toLowerCase().includes(q) ||
        p.keywords.toLowerCase().includes(q) ||
        p.headings.some((h) => h.label.toLowerCase().includes(q))
    );
  }, [searchQuery]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    applyThemeWithRectangleTransition(next, setTheme);
  };

  return (
    <div className="min-h-screen bg-bg text-fg">
      {/* Dedicated GitBook-Style Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-line bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Brand + Docs pill */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle documentation menu"
              className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-fg lg:hidden"
            >
              <Icon name={mobileNavOpen ? "close" : "menu"} className="size-4" />
            </button>
            <Link href="/" className="flex items-center gap-2.5">
              <CartlyLogo className="size-7" />
              <span className="font-heading text-[17px] font-semibold tracking-tight text-fg">
                Cartly
              </span>
            </Link>
            <button
              type="button"
              onClick={() => navigateToPage("introduction")}
              className="rounded-full bg-accent-container px-2.5 py-0.5 text-[12px] font-semibold text-accent-text"
            >
              Docs
            </button>
          </div>

          {/* Center: Search Trigger (Ctrl K) */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden h-10 w-full max-w-[360px] items-center justify-between rounded-full border border-line bg-surface px-4 text-[13px] text-muted transition-colors hover:border-accent/50 hover:text-fg md:flex"
          >
            <span className="flex items-center gap-2.5">
              <Icon name="search" className="size-4" />
              <span>Search the docs</span>
            </span>
            <kbd className="rounded-md border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">
              Ctrl K
            </kbd>
          </button>

          {/* Right: GitHub + Theme Toggle + Open the app */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search the docs"
              className="grid size-10 place-items-center rounded-full border border-line bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-fg md:hidden"
            >
              <Icon name="search" className="size-4" />
            </button>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden h-10 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2 sm:inline-flex"
            >
              <GitHubIcon className="size-4" />
              <span>GitHub</span>
            </a>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="size-4" />
            </button>
            <Link
              href="/app/overview"
              className="inline-flex h-10 items-center rounded-full bg-accent px-4 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
            >
              Open the app
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs lg:hidden">
          <div className="h-full w-[290px] max-w-[85vw] overflow-y-auto border-r border-line bg-surface p-5">
            <div className="flex items-center justify-between pb-4">
              <span className="font-heading text-[15px] font-semibold text-fg">
                Documentation
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close documentation menu"
                className="grid size-8 place-items-center rounded-lg border border-line text-muted hover:text-fg"
              >
                <Icon name="close" className="size-4" />
              </button>
            </div>
            <nav aria-label="Mobile documentation navigation" className="space-y-6">
              {DOC_GROUPS.map((group) => (
                <div key={group}>
                  <p className="px-2.5 text-[12px] font-semibold text-fg">
                    {group}
                  </p>
                  <ul className="mt-1.5 space-y-0.5">
                    {DOC_PAGES.filter((p) => p.group === group).map((page) => {
                      const active = page.slug === activePage.slug;
                      return (
                        <li key={page.slug}>
                          <button
                            type="button"
                            onClick={() => navigateToPage(page.slug)}
                            className={`w-full rounded-xl px-3 py-2 text-left text-[13.5px] transition-colors ${
                              active
                                ? "bg-accent-container font-semibold text-accent-text"
                                : "font-medium text-muted hover:bg-surface-2 hover:text-fg"
                            }`}
                          >
                            {page.title}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </div>
      ) : null}

      {/* 3-Column GitBook Main Shell */}
      <div className="mx-auto grid max-w-[1400px] gap-10 px-4 py-8 sm:px-6 lg:grid-cols-[248px_minmax(0,1fr)] xl:grid-cols-[248px_minmax(0,1fr)_212px]">
        {/* Left Sticky Sidebar */}
        <aside className="hidden lg:block">
          <nav
            aria-label="Documentation navigation"
            className="sticky top-24 max-h-[calc(100vh-7.5rem)] space-y-6 overflow-y-auto rounded-[18px] border border-line bg-surface p-3.5"
          >
            {DOC_GROUPS.map((group) => (
              <div key={group}>
                <p className="px-3 text-[12px] font-semibold text-fg">
                  {group}
                </p>
                <ul className="mt-1.5 space-y-0.5">
                  {DOC_PAGES.filter((p) => p.group === group).map((page) => {
                    const active = page.slug === activePage.slug;
                    return (
                      <li key={page.slug}>
                        <button
                          type="button"
                          onClick={() => navigateToPage(page.slug)}
                          className={`w-full rounded-xl px-3 py-2 text-left text-[13.5px] transition-colors ${
                            active
                              ? "bg-accent-container font-semibold text-accent-text"
                              : "font-medium text-muted hover:bg-surface-2 hover:text-fg"
                          }`}
                        >
                          {page.title}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        {/* Center Editorial Article */}
        <main className="min-w-0 max-w-3xl pb-16">
          <p className="text-[13px] font-semibold text-accent-text">
            {activePage.group}
          </p>
          <h1 className="mt-1.5 font-heading text-3xl font-semibold tracking-tight text-fg sm:text-[40px] sm:leading-[1.12]">
            {activePage.title}
          </h1>
          <p className="mt-4 text-[16px] leading-[1.7] text-muted">
            {activePage.lead}
          </p>

          <div className="mt-6">{activePage.render(navigateToPage)}</div>

          {/* Previous / Next Page Navigation */}
          <div className="mt-12 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
            {prevPage ? (
              <button
                type="button"
                onClick={() => navigateToPage(prevPage.slug)}
                className="rounded-[14px] border border-line bg-surface p-4 text-left transition-colors hover:border-accent/50"
              >
                <span className="block text-[11.5px] font-medium text-muted">
                  Previous
                </span>
                <span className="mt-1 block text-[14.5px] font-semibold text-fg">
                  {prevPage.title}
                </span>
              </button>
            ) : (
              <div />
            )}

            {nextPage ? (
              <button
                type="button"
                onClick={() => navigateToPage(nextPage.slug)}
                className="rounded-[14px] border border-line bg-surface p-4 text-right transition-colors hover:border-accent/50"
              >
                <span className="block text-[11.5px] font-medium text-muted">
                  Next
                </span>
                <span className="mt-1 block text-[14.5px] font-semibold text-fg">
                  {nextPage.title}
                </span>
              </button>
            ) : null}
          </div>
        </main>

        {/* Right Sticky "On this page" Rail */}
        <aside className="hidden xl:block">
          <div className="sticky top-24">
            <p className="text-[12.5px] font-semibold text-fg">On this page</p>
            <ul className="mt-3 space-y-1 border-l border-line">
              {activePage.headings.map((h) => {
                const isActive = activeHeading === h.id;
                return (
                  <li key={h.id}>
                    <a
                      href={`#${h.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        setActiveHeading(h.id);
                        document
                          .getElementById(h.id)
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className={`-ml-px block border-l-2 py-1 pl-3.5 text-[13px] transition-colors ${
                        isActive
                          ? "border-accent font-semibold text-accent-text"
                          : "border-transparent text-muted hover:text-fg"
                      }`}
                    >
                      {h.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
      </div>

      {/* Command Palette Search Modal (Ctrl K) */}
      {searchOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search documentation"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-20 backdrop-blur-xs"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-[18px] border border-line bg-surface shadow-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-line p-4">
              <FloatingLabelInput
                id="docs-search-modal-input"
                label="Search documentation..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
            </div>
            <div className="max-h-[360px] overflow-y-auto p-2">
              {searchResults.length === 0 ? (
                <p className="px-3 py-6 text-center text-[13px] text-muted">
                  No documentation pages match &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                <ul className="space-y-1">
                  {searchResults.map((page) => (
                    <li key={page.slug}>
                      <button
                        type="button"
                        onClick={() => navigateToPage(page.slug)}
                        className="w-full rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-surface-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-semibold text-fg">
                            {page.title}
                          </span>
                          <span className="text-[11px] font-medium text-muted">
                            {page.group}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[12px] text-muted">
                          {page.lead}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
