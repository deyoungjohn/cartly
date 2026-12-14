"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/ui/icons";
import { CartlyLogo } from "@/components/ui/primitives";
import { MotionTabs } from "@/components/ui/motion-tabs";
import { ExternalNav } from "@/components/marketing/external-nav";
import { FaqAccordion } from "@/components/marketing/faq-accordion";

interface ShowcaseCardItem {
  eyebrow: string;
  headline: string;
  body: string;
  mono?: boolean;
  highlight?: boolean;
}

interface ShowcaseTabConfig {
  id: "overview" | "links" | "digital" | "physical" | "payouts" | "receipts";
  label: string;
  subtitle: string;
  ctaHref: string;
  ctaLabel: string;
  cards: [ShowcaseCardItem, ShowcaseCardItem, ShowcaseCardItem];
}

const SHOWCASE_TABS: readonly ShowcaseTabConfig[] = [
  {
    id: "overview",
    label: "Dashboard Overview",
    subtitle: "Live PostgreSQL telemetry · Asset-native CKB & RUSD accounting",
    ctaHref: "/app/overview",
    ctaLabel: "Open Overview",
    cards: [
      {
        eyebrow: "Asset-Native Revenue",
        headline: "CKB + RUSD Split",
        body: "Tracks CKB and RUSD balances natively without mixing units or fabricating fiat conversions.",
        highlight: true,
      },
      {
        eyebrow: "52-Week Activity Heatmap",
        headline: "Live Daily Rhythm",
        body: "Real-time settlement cadence, 7d/30d/12m revenue bars, and proportional rail donuts.",
      },
      {
        eyebrow: "Instant Notifications",
        headline: "Sales, Stock & Shipments",
        body: "In-app bell alerts and optional Resend sale notifications whenever Fiber invoices settle.",
      },
    ],
  },
  {
    id: "links",
    label: "Payment Links",
    subtitle: "Product-name URLs ready for WhatsApp, Instagram, and X",
    ctaHref: "/app/products/new",
    ctaLabel: "Create a Link",
    cards: [
      {
        eyebrow: "Human-Readable Slugs",
        headline: "/pay/sea-fintech-ui-kit",
        body: "Generated automatically from your product name with collision-safe suffixes and 1-click copy.",
        mono: true,
      },
      {
        eyebrow: "JoyID Passkey & Fiber QR",
        headline: "5-Second Buyer Auth",
        body: "Native Nervos CCC JoyID passkey sign-in alongside standard BOLT-style Fiber QR invoices.",
        highlight: true,
      },
      {
        eyebrow: "Active / Paused Controls",
        headline: "Instant Link Toggle",
        body: "Pause sales anytime—hosted pages switch cleanly to a Sales Paused card while APIs block new orders.",
      },
    ],
  },
  {
    id: "digital",
    label: "Zero-Knowledge E2EE",
    subtitle: "2-of-2 XOR key split · 0 bytes plaintext ever touch Cartly",
    ctaHref: "/demo",
    ctaLabel: "Try E2EE Demo",
    cards: [
      {
        eyebrow: "Browser-Side Cipher",
        headline: "AES-256-GCM + SHA-256",
        body: "Files encrypt locally in the merchant browser before upload; Cartly stores only opaque ciphertext.",
        mono: true,
      },
      {
        eyebrow: "22-Char URL Fragment",
        headline: "#Y2FydGx5LWRlbW8temswMQ",
        body: "Half of the File Encryption Key stays in the # URL fragment (never transmitted to HTTP servers).",
        mono: true,
        highlight: true,
      },
      {
        eyebrow: "Merchant Key Vault",
        headline: ".txt & .json Backup",
        body: "Export and restore all product #linkKeys offline so clearing browser storage never locks you out.",
      },
    ],
  },
  {
    id: "physical",
    label: "Physical Orders",
    subtitle: "Shipping address capture, atomic stock decrement & fulfillment",
    ctaHref: "/app/sales",
    ctaLabel: "View Sales Ledger",
    cards: [
      {
        eyebrow: "Inventory Protection",
        headline: "Atomic Stock Decrement",
        body: "Stock counts decrement atomically on Fiber settlement and hard-block checkout when sold out.",
        highlight: true,
      },
      {
        eyebrow: "Fulfillment Workflow",
        headline: "1-Click Mark Shipped",
        body: "Attach carrier tracking numbers from your dashboard and notify buyers automatically via email.",
      },
      {
        eyebrow: "Fiber Onion Metadata",
        headline: "custom_records 0x3e9–0x3eb",
        body: "Order commitment and shipping address SHA-256 hashes are anchored directly on the Fiber payment.",
        mono: true,
      },
    ],
  },
  {
    id: "payouts",
    label: "Fiber Payouts",
    subtitle: "Real Fiber send_payment RPC · Hosted relay or Self-Hosted BYO-FNN",
    ctaHref: "/app/payouts",
    ctaLabel: "Open Payouts",
    cards: [
      {
        eyebrow: "Batch CSV Queue",
        headline: "PostgreSQL-Backed Ledger",
        body: "Stage Fiber invoices or node pubkeys (keysend) in batches with validation before dispatch.",
      },
      {
        eyebrow: "Live RPC Execution",
        headline: "Approve & Send via FNN",
        body: "Executes real Fiber send_payment calls and records the on-network payment hash and fee.",
        highlight: true,
      },
      {
        eyebrow: "Bring Your Own Node",
        headline: "Custom HTTPS FNN RPC",
        body: "Point Cartly at your own self-hosted Fiber Node RPC in Settings for direct non-custodial payouts.",
        mono: true,
      },
    ],
  },
  {
    id: "receipts",
    label: "Verifiable Receipts",
    subtitle: "Cryptographic proof-of-purchase + downloadable PDF receipts",
    ctaHref: "/docs#zk-e2ee",
    ctaLabel: "Read Verification Docs",
    cards: [
      {
        eyebrow: "Public Proof Page",
        headline: "/receipt/[orderId]",
        body: "Displays settled Fiber payment hash, SHA-256 file commitment, and copyable cryptographic IDs.",
        mono: true,
      },
      {
        eyebrow: "Instant PDF Export",
        headline: "Branded Cartly Receipt",
        body: "Zero-dependency client PDF export with full line-item totals and cryptographic verification block.",
        highlight: true,
      },
      {
        eyebrow: "Accounting Statements",
        headline: "CSV Export + Date Ranges",
        body: "Filter settled sales with a custom date-range picker and export formula-safe CSV statements.",
      },
    ],
  },
] as const;

const FAQS = [
  {
    q: "Can Cartly see or read my digital product files?",
    a: "No—we never see your content; we only hold encrypted ciphertext. Before upload, your browser encrypts the file locally with AES-256-GCM and splits the File Encryption Key into two halves: one half stays in your payment link's # fragment (which browsers never transmit to servers), and the other half is locked behind each buyer's unique Fiber HTLC payment preimage. Even with full server access, Cartly cannot decrypt a single byte.",
  },
  {
    q: "How does Cartly work on Nervos Fiber Network?",
    a: "Cartly turns any digital or physical product into an instant hosted checkout link (/pay/[slug]) settled off-chain on Nervos Fiber Network in RUSD or CKB—giving you sub-second finality and fractions-of-a-cent fees—using Cartly's Pudge testnet relay for instant demos or your own self-hosted Fiber node (BYO-FNN) for non-custodial settlement.",
  },
  {
    q: "How does Zero-Knowledge Pay-to-Decrypt work for buyers?",
    a: "Having the payment link (#...) alone cannot decrypt the file until payment settles. The moment the buyer's Fiber payment completes, the HTLC payment preimage unwraps the second key share in the buyer's browser, combines it with your link key in memory, decrypts the AES-256-GCM file locally, and verifies its SHA-256 digest.",
  },
  {
    q: "What happens when a merchant creates a Physical product?",
    a: "Merchants explicitly select Physical before creating the item. Cartly collects buyer shipping details at checkout, decrements stock atomically on sub-second Fiber settlement, and shows the order in the real-time sales dashboard with a one-click Mark Shipped workflow.",
  },
  {
    q: "What if a buyer closes their browser or retries during checkout?",
    a: "Cartly persists active checkout sessions in both local browser state and PostgreSQL, reconciling automatically on reload. Payment endpoints enforce unique Idempotency-Key locks so retries never create duplicate invoices or double charges.",
  },
];

const HERO_BARS = [
  { month: "Jan", height: 42 },
  { month: "Feb", height: 68 },
  { month: "Mar", height: 48 },
  { month: "Apr", height: 34 },
  { month: "May", height: 76, active: true },
  { month: "Jun", height: 84 },
  { month: "Jul", height: 44 },
  { month: "Aug", height: 38 },
  { month: "Sep", height: 54 },
];

const ECOSYSTEM_PILLS = [
  "Nervos CKB",
  "Fiber Network",
  "Zero-Knowledge E2EE",
  "RUSD Stablecoin",
  "HTLC Preimages",
  "AES-256-GCM",
  "JoyID Passkey (CCC)",
  "BYO-FNN Self-Hosted",
  "Sub-Second Finality",
];

function PrimaryPillCta({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="inline-flex h-11 items-center justify-center rounded-xl bg-accent px-5 text-[14px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover"
    >
      <span>{children}</span>
    </Link>
  );
}

export function LandingPage() {
  const [activeTab, setActiveTab] =
    useState<(typeof SHOWCASE_TABS)[number]["id"]>("overview");

  return (
    <div className="min-h-screen bg-bg text-fg">
      {/* Top Announcement Ribbon */}
      <div className="bg-gradient-to-r from-accent-container via-accent/15 to-accent-container px-4 py-2 text-center text-[12px] font-medium text-fg">
        <span className="mr-2 inline-flex items-center rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-text shadow-sm">
          New
        </span>
        <span>
          Zero-Knowledge E2EE Digital Delivery on Nervos Fiber — We never see
          your files; we only hold encrypted ciphertext
        </span>
      </div>

      {/* Floating Liquid Glass Navbar (external pages only) */}
      <ExternalNav />

      {/* Hero Atmospheric Wrapper */}
      <section className="relative -mt-20 overflow-hidden bg-[radial-gradient(80%_60%_at_15%_15%,color-mix(in_srgb,var(--accent)_14%,transparent),transparent_65%),radial-gradient(70%_60%_at_85%_20%,color-mix(in_srgb,var(--crypto-accent)_12%,transparent),transparent_60%)] pb-16 pt-28 sm:pb-24 sm:pt-32">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          {/* Hero 2-Column Split (exact hero.jpg layout) */}
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
            {/* Left Copy + CTAs + 3 Stats */}
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted shadow-sm">
                <span className="size-1.5 rounded-full bg-accent" />
                Zero-Knowledge Commerce on Fiber
                <span className="text-accent">✦</span>
              </span>

              <h1 className="mt-5 font-heading text-4xl font-semibold leading-[1.07] tracking-[-0.03em] text-fg sm:text-5xl lg:text-[54px]">
                Sell Digital &amp; Physical.
                <br />
                Settle on Fiber
                <br />
                in One Place.
              </h1>

              <p className="mt-5 max-w-lg text-[16px] leading-relaxed text-muted">
                Hosted merchant checkout powered by Nervos Fiber Network and JoyID passkeys.
                Digital products are{" "}
                <strong className="font-semibold text-fg">
                  end-to-end encrypted in your browser
                </strong>{" "}
                between you and paid buyers—we never see your files; we only
                hold ciphertext until HTLC settlement unlocks them.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <PrimaryPillCta href="/demo">Try Demo for Free</PrimaryPillCta>
                <Link
                  href="/app/overview"
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold text-fg shadow-sm transition-colors hover:bg-surface-2"
                >
                  <Icon name="overview" className="size-4 text-accent" />
                  Open Merchant App
                </Link>
              </div>

              {/* 3-Metric Row matching hero.jpg */}
              <div className="mt-12 grid max-w-md grid-cols-3 gap-6">
                <div>
                  <p className="font-heading text-3xl font-semibold tracking-tight tabular-nums text-fg">
                    &lt;1s
                  </p>
                  <p className="mt-1 text-[12px] text-muted">
                    Fiber Settlement
                  </p>
                </div>
                <div>
                  <p className="font-heading text-3xl font-semibold tracking-tight tabular-nums text-fg">
                    BYO
                  </p>
                  <p className="mt-1 text-[12px] text-muted">
                    Self-Hosted FNN
                  </p>
                </div>
                <div>
                  <p className="font-heading text-3xl font-semibold tracking-tight tabular-nums text-fg">
                    E2EE
                  </p>
                  <p className="mt-1 text-[12px] text-muted">
                    Zero-Knowledge Files
                  </p>
                </div>
              </div>
            </div>

            {/* Right Bento Preview Frame (exact hero.jpg 3-card widget) */}
            <div className="rounded-[26px] border border-line bg-surface/90 p-4 shadow-[0_24px_60px_-28px_rgba(28,25,23,0.22)] backdrop-blur sm:p-5">
              <div className="grid grid-cols-2 gap-3.5">
                {/* Revenue Card */}
                <div className="rounded-[18px] border border-line bg-surface p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-medium text-fg">
                      Revenue
                    </span>
                  </div>
                  <p className="text-[11px] text-muted">Last 30 days · RUSD</p>
                  <p className="mt-2 font-heading text-2xl font-bold tracking-tight tabular-nums text-fg">
                    $42,000<span className="text-muted/60">.00</span>
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                    <span className="rounded-full bg-success-bg px-1.5 py-0.5 font-semibold text-success">
                      +18%
                    </span>
                    <span className="text-muted">+$6,400</span>
                  </div>
                  <div className="mt-3 flex justify-between text-[11px] text-muted">
                    <span>Target $70,000</span>
                    <span className="font-semibold text-fg">61%</span>
                  </div>
                  <div className="mt-1.5 h-4 w-full overflow-hidden rounded-md bg-surface-2">
                    <div className="h-full w-[61%] rounded-md bg-accent" />
                  </div>
                </div>

                {/* Fiber Orders Sparkline Card */}
                <div className="rounded-[18px] border border-line bg-surface p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-medium text-fg">
                      Paid Sales
                    </span>
                  </div>
                  <p className="text-[11px] text-muted">
                    Digital &amp; Physical
                  </p>
                  <p className="mt-2 font-heading text-2xl font-bold tracking-tight tabular-nums text-fg">
                    4,210
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                    <span className="rounded-full bg-crypto-bg px-1.5 py-0.5 font-semibold text-crypto-accent">
                      +24%
                    </span>
                    <span className="text-muted">Instant Fiber</span>
                  </div>
                  <svg
                    viewBox="0 0 180 46"
                    className="mt-3 h-10 w-full overflow-visible"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 38 Q 24 30, 42 32 T 86 24 T 132 16 T 178 6"
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    <circle cx="132" cy="16" r="3.5" fill="var(--accent)" />
                  </svg>
                </div>
              </div>

              {/* Bottom Average Sales / Rail Split Bar Card */}
              <div className="mt-3.5 rounded-[18px] border border-line bg-surface p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-semibold text-fg">
                      Settlement by Fulfillment Rail
                    </p>
                    <p className="text-[11px] text-muted">
                      RUSD &amp; CKB channels on Nervos Fiber
                    </p>
                  </div>
                  <span className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-1 text-[11px] font-medium text-muted">
                    This Month
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-8 place-items-center rounded-full bg-accent text-white">
                      <Icon name="digital" className="size-4" />
                    </span>
                    <div>
                      <p className="text-[11px] text-muted">E2EE Digital Unlocks</p>
                      <p className="font-heading text-lg font-bold tabular-nums text-fg">
                        $37,201<span className="text-muted/60">.00</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-8 place-items-center rounded-full bg-accent-container text-accent-text">
                      <Icon name="shipping" className="size-4" />
                    </span>
                    <div>
                      <p className="text-[11px] text-muted">Physical Orders</p>
                      <p className="font-heading text-lg font-bold tabular-nums text-fg">
                        $4,799<span className="text-muted/60">.00</span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid h-28 grid-cols-9 items-end gap-2 px-1">
                  {HERO_BARS.map((bar) => (
                    <div
                      key={bar.month}
                      className="flex h-full flex-col items-center justify-end gap-1.5"
                    >
                      <div className="flex h-[84px] w-full items-end">
                        <div
                          className={`w-full rounded-t-md transition-all ${
                            bar.active ? "bg-accent" : "bg-surface-2"
                          }`}
                          style={{ height: `${Math.round((bar.height / 100) * 80)}px` }}
                        />
                      </div>
                      <span className="text-[10px] font-medium text-muted">
                        {bar.month}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Ecosystem Strip */}
      <section className="border-y border-line bg-surface py-10">
        <div className="mx-auto max-w-6xl px-4 text-center sm:px-6">
          <p className="text-[13px] font-semibold text-muted">
            Built natively on Nervos CKB &amp; Fiber Network primitives
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {ECOSYSTEM_PILLS.map((label) => (
              <span
                key={label}
                className="rounded-xl border border-line bg-bg px-4 py-2 text-[13px] font-semibold text-fg"
              >
                {label}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Product Showcase Section */}
      <section id="features" className="py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-text">
              • Merchant Suite
            </span>
            <h2 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
              Powering modern merchants on Fiber
            </h2>
            <p className="mt-3 text-[15px] text-muted">
              One dashboard for instant hosted payment links, zero-knowledge
              encrypted digital delivery, physical shipping, and Fiber payouts.
            </p>
          </div>

          {/* Motion Tab Strip */}
          <div className="mt-8 flex justify-center">
            <MotionTabs
              tabs={SHOWCASE_TABS.map((tab) => ({
                id: tab.id,
                label: tab.label,
              }))}
              value={activeTab}
              onChange={setActiveTab}
              ariaLabel="Merchant Suite features"
              variant="pill"
              className="justify-center"
            />
          </div>

          {/* Framed Dashboard Preview */}
          <div className="mt-8 rounded-[28px] border border-line bg-gradient-to-br from-accent/15 via-surface-2 to-crypto-accent/15 p-4 sm:p-8">
            <div className="rounded-[20px] border border-line bg-surface p-5 shadow-card sm:p-6">
              {(() => {
                const current =
                  SHOWCASE_TABS.find((t) => t.id === activeTab) ??
                  SHOWCASE_TABS[0];
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
                      <div className="flex items-center gap-3">
                        <CartlyLogo className="size-8" />
                        <div>
                          <p className="font-heading text-[15px] font-semibold text-fg">
                            Nusantara Studio · {current.label}
                          </p>
                          <p className="text-[12px] text-muted">
                            {current.subtitle}
                          </p>
                        </div>
                      </div>
                      <Link
                        href={current.ctaHref}
                        className="inline-flex h-9 items-center rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover"
                      >
                        {current.ctaLabel}
                      </Link>
                    </div>

                    <div className="mt-5 grid gap-4 sm:grid-cols-3">
                      {current.cards.map((card) => (
                        <div
                          key={card.eyebrow}
                          className="rounded-[16px] border border-line bg-bg p-4"
                        >
                          <p className="text-[12px] text-muted">
                            {card.eyebrow}
                          </p>
                          <p
                            className={`mt-1 truncate font-semibold ${
                              card.mono
                                ? "font-mono text-[13px]"
                                : "font-heading text-[15px]"
                            } ${
                              card.highlight
                                ? "text-crypto-accent"
                                : "text-fg"
                            }`}
                          >
                            {card.headline}
                          </p>
                          <p className="mt-2 text-[12px] leading-relaxed text-muted">
                            {card.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>

          {/* 3-Column Feature Highlights */}
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              {
                icon: "digital" as const,
                title: "Zero-Knowledge E2EE Delivery",
                body: "Your digital file is encrypted in your browser before upload. We never see your content—we only hold ciphertext until each paid buyer's Fiber preimage unlocks it.",
                href: "/demo",
                cta: "Test digital checkout",
              },
              {
                icon: "links" as const,
                title: "Instant Payment Links",
                body: "Product-name URLs (/pay/your-product) ready for WhatsApp, Instagram, and X the second you publish.",
                href: "/app/products/new",
                cta: "Create a product",
              },
              {
                icon: "payouts" as const,
                title: "Live Fiber Payouts & BYO-FNN",
                body: "Test instantly on our Pudge testnet relay or connect your own HTTPS Fiber Node RPC for self-custodial payouts.",
                href: "/app/payouts",
                cta: "View payouts",
              },
            ].map((item) => (
              <div key={item.title} className="flex flex-col gap-2">
                <span className="grid size-9 place-items-center rounded-xl bg-accent-container text-accent-text">
                  <Icon name={item.icon} className="size-4" />
                </span>
                <h3 className="mt-1 font-heading text-[16px] font-semibold text-fg">
                  {item.title}
                </h3>
                <p className="text-[14px] leading-relaxed text-muted">
                  {item.body}
                </p>
                <Link
                  href={item.href}
                  className="mt-1 text-[13px] font-semibold text-accent-text hover:underline"
                >
                  {item.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Alternating 2-Column Feature Rows (How It Works) */}
      <section id="how-it-works" className="py-12">
        <div className="mx-auto flex max-w-6xl flex-col gap-16 px-4 sm:px-6">
          {/* Row 1 */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-text">
                • Zero-Knowledge Digital Delivery
              </span>
              <h2 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-fg">
                End-to-end encrypted digital products. We never see it; we only
                hold it.
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-muted">
                Digital products are valuable intellectual property. When you
                create a <strong>Digital</strong> product, your browser encrypts
                it with AES-256-GCM before upload and splits the key into two
                halves: one stays in your link&apos;s{" "}
                <code className="font-mono text-fg">#</code> key fragment (never
                sent to Cartly), and the other is locked behind each
                buyer&apos;s unique Fiber HTLC preimage.
              </p>
              <div className="mt-6">
                <PrimaryPillCta href="/demo">Try Digital Unlock</PrimaryPillCta>
              </div>
            </div>
            <div className="rounded-[24px] border border-line bg-gradient-to-br from-accent/15 to-crypto-accent/15 p-6 sm:p-8">
              <div className="rounded-[18px] border border-line bg-surface p-6 text-center shadow-card">
                <p className="text-[13px] font-semibold text-fg">
                  Cartly Server File Visibility
                </p>
                <p className="mt-3 font-heading text-4xl font-bold tabular-nums text-accent">
                  0 bytes
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  Encrypted client-side before upload · Browser-verified SHA-256
                  on unlock
                </p>
                <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4">
                  <div>
                    <p className="text-[11px] text-muted">Client Cipher</p>
                    <p className="font-mono text-[13px] font-semibold text-fg">
                      AES-256-GCM
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted">2-of-2 Key Split</p>
                    <p className="font-mono text-[13px] font-semibold text-crypto-accent">
                      #Key + Fiber HTLC
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Row 2 (Reversed) */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div className="order-2 rounded-[24px] border border-line bg-gradient-to-br from-crypto-accent/15 to-accent/15 p-6 sm:p-8 lg:order-1">
              <div className="space-y-3 rounded-[18px] border border-line bg-surface p-5 shadow-card">
                <p className="text-[13px] font-semibold text-fg">
                  Live Fiber Activity
                </p>
                {[
                  {
                    title: "SEA Fintech UI Kit",
                    badge: "E2EE Unlocked",
                    meta: "2.00 RUSD · Preimage + E2EE key verified in 0.4s",
                    tone: "bg-success-bg text-success",
                  },
                  {
                    title: "Heavyweight Studio Tee",
                    badge: "Paid",
                    meta: "15.00 RUSD · Shipping captured · Stock 49",
                    tone: "bg-accent-container text-accent-text",
                  },
                  {
                    title: "Verifiable Receipt Issued",
                    badge: "SHA-256",
                    meta: "custom_records anchored on Fiber onion",
                    tone: "bg-crypto-bg text-crypto-accent",
                  },
                ].map((ev) => (
                  <div
                    key={ev.title}
                    className="flex items-center justify-between gap-3 rounded-xl border border-line bg-bg px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-fg">
                        {ev.title}
                      </p>
                      <p className="truncate text-[11px] text-muted">
                        {ev.meta}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${ev.tone}`}
                    >
                      {ev.badge}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="order-1 lg:order-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-text">
                • Crash-Safe Commerce
              </span>
              <h2 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-fg">
                State-aware checkout that never double-charges
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-muted">
                Every checkout syncs local browser state with PostgreSQL and
                your Fiber node. If a buyer closes their tab mid-payment or hits
                retry on a flaky connection, idempotency keys guarantee zero
                duplicate payments and instant session recovery.
              </p>
              <div className="mt-6">
                <PrimaryPillCta href="/app/overview">
                  Explore Dashboard
                </PrimaryPillCta>
              </div>
            </div>
          </div>

        </div>
      </section>

      {/* Comparison Section (Custodial Gateways vs Cartly — flat, zero gradients) */}
      <section id="comparison" className="py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="flex flex-col items-center text-center">
            <span className="inline-flex items-center rounded-full border border-line bg-surface px-4 py-1.5 text-[12px] font-medium text-muted">
              Comparison
            </span>
            <h2 className="mt-5 font-heading text-3xl font-semibold tracking-tight text-fg sm:text-5xl sm:leading-[1.1]">
              Why get paid
              <br />
              <span className="text-accent">through Cartly?</span>
            </h2>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            {/* Left: Custodial Gateways */}
            <div className="flex flex-col">
              <div className="mb-4 flex h-9 items-center justify-center">
                <h3 className="font-heading text-lg font-medium text-muted sm:text-xl">
                  Custodial gateways
                </h3>
              </div>
              <div className="flex-1 rounded-[20px] border border-line bg-surface p-6 sm:p-8">
                <ul className="space-y-5">
                  {[
                    "The gateway holds your money",
                    "Percent fees and chargeback risk",
                    "Platform sees your digital files",
                    "Slow payouts and settlement delays",
                    "Proof is just the gateway's word",
                  ].map((item) => (
                    <li
                      key={item}
                      className="flex items-center gap-3.5 text-[15px] text-muted"
                    >
                      <span className="grid size-5 shrink-0 place-items-center text-muted">
                        <Icon name="close" className="size-3.5" />
                      </span>
                      <span className="line-through">
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Right: Cartly */}
            <div className="flex flex-col">
              <div className="mb-4 flex h-9 items-center justify-center gap-2.5">
                <CartlyLogo className="size-7 rounded-lg" />
                <h3 className="font-heading text-lg font-semibold text-fg sm:text-xl">
                  Cartly
                </h3>
              </div>
              <div className="flex-1 rounded-[20px] border border-accent bg-surface p-6 shadow-card sm:p-8">
                <ul className="space-y-5">
                  {[
                    "Money goes straight to your Fiber node",
                    "Sub-second settlement, near-zero fees",
                    "Zero-knowledge E2EE — Cartly never sees your files",
                    "Accept CKB, SUSD, and CUSD on one link",
                    "Verifiable Fiber receipt + on-chain Spore DOB",
                  ].map((item) => (
                    <li
                      key={item}
                      className="flex items-center gap-3.5 text-[15px] font-medium text-fg"
                    >
                      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-crypto-bg text-crypto-accent">
                        <Icon name="check" className="size-3" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <FaqAccordion
        id="faq"
        heading="Got Questions? We've Got Answers"
        subheading="Everything you need to know about selling with Cartly on Nervos Fiber Network."
        items={FAQS.map((item) => ({ question: item.q, answer: item.a }))}
        defaultOpenIndex={null}
      />

      {/* Final Callout Banner (last section before footer) */}
      <section className="pb-16 pt-4">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col items-start justify-between gap-4 rounded-[22px] bg-accent px-6 py-6 text-white shadow-card sm:flex-row sm:items-center sm:px-8">
            <p className="font-heading text-lg font-semibold tracking-tight sm:text-xl">
              Zero-knowledge digital delivery, real-time Fiber sales, and
              physical shipments in one place.
            </p>
            <Link
              href="/demo"
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-white px-4 text-[14px] font-semibold text-accent transition-opacity hover:opacity-95"
            >
              Try Live Demo
            </Link>
          </div>
        </div>
      </section>

      {/* Bottom Footer */}
      <footer className="border-t border-line bg-surface py-12">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-4 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-3">
            <CartlyLogo className="size-9" />
            <div>
              <p className="font-heading text-base font-bold text-fg">Cartly</p>
              <p className="text-[12px] text-muted">
                Zero-knowledge hosted merchant checkout on Nervos Fiber Network.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-6 text-[13px] font-medium text-muted">
            <Link href="/demo" className="hover:text-fg">
              Live Demo
            </Link>
            <Link href="/faucet" className="hover:text-fg">
              CUSD Faucet
            </Link>
            <Link href="/docs" className="hover:text-fg">
              Docs
            </Link>
            <Link href="/app/overview" className="hover:text-fg">
              Overview
            </Link>
            <Link href="/app/products/new" className="hover:text-fg">
              New Product
            </Link>
            <Link href="/app/sales" className="hover:text-fg">
              Sales
            </Link>
            <Link href="/app/payouts" className="hover:text-fg">
              Payouts
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
