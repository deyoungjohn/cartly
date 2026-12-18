"use client";

import Link from "next/link";
import { useState } from "react";

export interface DocHeading {
  id: string;
  label: string;
}

export interface DocPage {
  slug: string;
  group: "Getting started" | "Concepts" | "Guides" | "Reference";
  title: string;
  lead: string;
  keywords: string;
  headings: readonly DocHeading[];
  render: (onNavigate: (slug: string) => void) => React.ReactNode;
}

export function CodeBlock({
  title,
  language,
  code,
}: {
  title?: string;
  language: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="my-5 overflow-hidden rounded-[14px] border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line bg-surface-2/50 px-4 py-2">
        <div className="flex items-center gap-2 text-[12px] text-muted">
          {title ? <span className="font-semibold text-fg">{title}</span> : null}
          {title ? <span className="text-line">|</span> : null}
          <span className="font-mono text-[11px] uppercase tracking-wider">
            {language}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="rounded-md border border-line bg-bg px-2.5 py-1 text-[11.5px] font-semibold text-fg transition-colors hover:bg-surface-2"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function Callout({
  tone = "info",
  children,
}: {
  tone?: "info" | "security" | "warn";
  children: React.ReactNode;
}) {
  const styles =
    tone === "security"
      ? "border-crypto-accent/30 bg-crypto-bg/70"
      : tone === "warn"
        ? "border-warn/30 bg-warn-bg/70"
        : "border-accent/25 bg-accent-container/45";

  const iconColor =
    tone === "security"
      ? "text-crypto-accent"
      : tone === "warn"
        ? "text-warn"
        : "text-accent-text";

  return (
    <div
      className={`my-6 flex items-start gap-3 rounded-[14px] border px-4 py-3.5 text-[14px] leading-relaxed text-fg/90 ${styles}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`mt-0.5 size-4 shrink-0 ${iconColor}`}
      >
        <circle cx="12" cy="12" r="9.5" />
        <path d="M12 16v-4" />
        <path d="M12 8h.01" />
      </svg>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function MethodBadge({
  method,
}: {
  method: "GET" | "POST" | "PATCH" | "DELETE";
}) {
  const styles =
    method === "GET"
      ? "bg-info-bg text-info border-info/25"
      : method === "POST"
        ? "bg-success-bg text-success border-success/25"
        : method === "PATCH"
          ? "bg-warn-bg text-warn border-warn/25"
          : "bg-danger-bg text-danger border-danger/25";

  return (
    <span
      className={`inline-flex w-14 shrink-0 items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${styles}`}
    >
      {method}
    </span>
  );
}

function EndpointRow({
  method,
  path,
  auth,
  summary,
}: {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  auth: string;
  summary: string;
}) {
  return (
    <div className="flex flex-col gap-1.5 py-3.5 sm:flex-row sm:items-start sm:gap-4">
      <div className="flex items-center gap-2.5 sm:w-[290px] sm:shrink-0">
        <MethodBadge method={method} />
        <code className="break-all font-mono text-[12.5px] font-semibold text-fg">
          {path}
        </code>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] leading-relaxed text-muted">{summary}</p>
        <p className="mt-1 text-[11.5px] text-muted/80">
          Auth: <span className="font-mono text-fg">{auth}</span>
        </p>
      </div>
    </div>
  );
}

export const DOC_PAGES: readonly DocPage[] = [
  {
    slug: "introduction",
    group: "Getting started",
    title: "Introduction",
    lead: "Cartly is a zero-knowledge digital commerce platform built on Nervos Fiber Network. Creators encrypt files in their browser, publish a shareable payment link, and get paid in CKB, SUSD, or CUSD with sub-second finality—while buyers decrypt and verify files locally without Cartly ever seeing the plaintext.",
    keywords: "introduction overview why exists problems stack fiber zero knowledge",
    headings: [
      { id: "why-it-exists", label: "Why it exists" },
      { id: "what-you-can-build", label: "What you can build" },
      { id: "where-to-start", label: "Where to start" },
      { id: "status", label: "Status" },
    ],
    render: (onNavigate) => (
      <>
        <Callout tone="info">
          These pages are for developers, merchants, and reviewers: how Cartly
          is built, why the cryptography works the way it does, and the Fiber
          RPC calls and APIs behind it. If you just want to try a live checkout,
          open the{" "}
          <Link
            href="/demo"
            className="font-semibold text-accent-text underline underline-offset-4"
          >
            Live Demo Store
          </Link>{" "}
          instead.
        </Callout>

        <hr className="my-8 border-line" />

        <section id="why-it-exists" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Why it exists
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Selling digital products online today has four glaring structural
            problems: high platform fees, slow multi-day payouts, fraudulent
            chargebacks from bad actors, and the constant risk of valuable
            products leaking from the platform&apos;s servers.
          </p>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Cartly removes all four at the root by combining Nervos Fiber
            Network payment channels with client-side 2-of-2 Zero-Knowledge
            encryption:
          </p>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-[14.5px] leading-relaxed text-muted">
            <li>
              <strong className="font-semibold text-fg">Sub-second Fiber settlement:</strong>{" "}
              Payments settle off-chain in CKB, SUSD, or CUSD with negligible
              channel fees and irreversible finality—eliminating chargebacks and
              payout holds.
            </li>
            <li>
              <strong className="font-semibold text-fg">Zero-knowledge file custody:</strong>{" "}
              Files encrypt with AES-256-GCM inside the creator&apos;s browser
              before upload. Cartly stores only unreadable ciphertext and one
              XOR key share.
            </li>
            <li>
              <strong className="font-semibold text-fg">Atomic pay-to-decrypt:</strong>{" "}
              The server wraps its key share under the Fiber invoice&apos;s
              payment preimage. The moment Fiber settles, the preimage unlocks
              the share so the buyer decrypts and verifies SHA-256 locally.
            </li>
          </ul>
        </section>

        <hr className="my-8 border-line" />

        <section id="what-you-can-build" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            What you can build
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              {
                title: "Hosted Payment Links",
                body: "Publish /pay/[slug]#<linkKey> links for courses, datasets, PDFs, code bundles, or design kits—ready to share on X, Discord, or email.",
              },
              {
                title: "Automated Fulfillment via Webhooks",
                body: "Subscribe to HMAC-SHA256 signed order.paid events to trigger license keys, Discord roles, or external provisioning.",
              },
              {
                title: "On-Chain Proof of Purchase",
                body: "Buyers can mint permanent Spore V2 DOB receipts on CKB containing the canonical order payload and SHA-256 commitment.",
              },
              {
                title: "Self-Custodial BYO-FNN Routing",
                body: "Start on Cartly's hosted Pudge testnet relay, then plug in your own HTTPS Fiber Node RPC URL in Settings without changing links.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-[14px] border border-line bg-surface p-4"
              >
                <p className="text-[14px] font-semibold text-fg">
                  {item.title}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <hr className="my-8 border-line" />

        <section id="where-to-start" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Where to start
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-[14.5px] leading-relaxed text-muted">
            <li>
              Want to run Cartly locally in one command? Go to{" "}
              <button
                type="button"
                onClick={() => onNavigate("local-setup")}
                className="font-semibold text-accent-text underline underline-offset-4"
              >
                Local setup
              </button>
              .
            </li>
            <li>
              Want to inspect the 2-of-2 XOR key split and HTLC preimage wrap?
              Read{" "}
              <button
                type="button"
                onClick={() => onNavigate("zk-e2ee")}
                className="font-semibold text-accent-text underline underline-offset-4"
              >
                Zero-knowledge E2EE
              </button>
              .
            </li>
            <li>
              Want to inspect live Fiber RPC calls and xUDT channels? Read{" "}
              <button
                type="button"
                onClick={() => onNavigate("fiber-rpc")}
                className="font-semibold text-accent-text underline underline-offset-4"
              >
                Fiber RPC &amp; xUDT
              </button>
              .
            </li>
          </ul>
        </section>

        <hr className="my-8 border-line" />

        <section id="status" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Status
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Cartly is live on{" "}
            <strong className="font-semibold text-fg">
              CKB Pudge Testnet / Nervos Fiber v0.10.1
            </strong>{" "}
            at{" "}
            <a
              href="https://cartly.incepture.dev"
              className="font-semibold text-accent-text underline underline-offset-4"
            >
              cartly.incepture.dev
            </a>
            . Native CKB, SUSD (Sapa USD), and CUSD (CartlyUSD) settlement,
            client-side E2EE v2 decryption, JoyID passkey sign-in, and on-chain
            Spore DOB receipt minting are all operational in production.
          </p>
        </section>
      </>
    ),
  },
  {
    slug: "quickstart",
    group: "Getting started",
    title: "Quickstart",
    lead: "Go from zero to a live encrypted digital product link settled over Nervos Fiber Network in under two minutes.",
    keywords: "quickstart merchant buyer steps joyid upload checkout",
    headings: [
      { id: "merchant-flow", label: "Merchant flow" },
      { id: "buyer-flow", label: "Buyer flow" },
      { id: "demo-sandbox", label: "Try without setup" },
    ],
    render: () => (
      <>
        <section id="merchant-flow" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Merchant flow
          </h2>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-[14.5px] leading-relaxed text-muted">
            <li>
              <strong className="font-semibold text-fg">
                Sign in at /app/overview:
              </strong>{" "}
              Connect using a JoyID Passkey (FaceID/TouchID) via Nervos CCC, an
              EVM wallet via EIP-6963, or email + password.
            </li>
            <li>
              <strong className="font-semibold text-fg">
                Create a product at /app/products/new:
              </strong>{" "}
              Choose a title, price, and settlement asset (CKB, SUSD, or CUSD)
              and attach your digital file. Your browser encrypts the file with
              a random 32-byte AES-256-GCM key before upload.
            </li>
            <li>
              <strong className="font-semibold text-fg">
                Share the payment link &amp; back up your key:
              </strong>{" "}
              Copy the generated{" "}
              <code className="font-mono text-fg">/pay/[slug]#&lt;linkKey&gt;</code>{" "}
              URL and optionally download the offline{" "}
              <code className="font-mono text-fg">.txt</code> key card or export
              your <code className="font-mono text-fg">.json</code> E2EE Key
              Vault.
            </li>
          </ol>
        </section>

        <hr className="my-8 border-line" />

        <section id="buyer-flow" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Buyer flow
          </h2>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-[14.5px] leading-relaxed text-muted">
            <li>
              Open the merchant&apos;s checkout link. The browser keeps the{" "}
              <code className="font-mono text-fg">#linkKey</code> fragment
              strictly in local memory.
            </li>
            <li>
              Start checkout to generate a fresh Fiber invoice via{" "}
              <code className="font-mono text-fg">new_invoice</code>. Pay from a
              Fiber wallet or use the one-click Testnet Relay wallet on the
              hosted demo.
            </li>
            <li>
              Once <code className="font-mono text-fg">get_invoice</code>{" "}
              confirms settlement, the browser unwraps the server share with the
              Fiber preimage, reconstructs the AES key, decrypts the ciphertext
              locally, verifies the SHA-256 digest, and offers both a PDF
              receipt and an optional on-chain Spore DOB mint.
            </li>
          </ol>
        </section>

        <hr className="my-8 border-line" />

        <section id="demo-sandbox" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Try without setup
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Visit{" "}
            <Link
              href="/demo"
              className="font-semibold text-accent-text underline underline-offset-4"
            >
              /demo
            </Link>{" "}
            to run a complete real Fiber CKB or CUSD checkout in seconds, or
            claim free testnet CartlyUSD at{" "}
            <Link
              href="/faucet"
              className="font-semibold text-accent-text underline underline-offset-4"
            >
              /faucet
            </Link>
            .
          </p>
        </section>
      </>
    ),
  },
  {
    slug: "local-setup",
    group: "Getting started",
    title: "Local setup",
    lead: "Boot Cartly locally in one command. Our setup script automatically generates all cryptographic secrets with OpenSSL, provisions PostgreSQL in Docker, syncs Prisma, and seeds the demo store.",
    keywords: "local setup docker openssl rand env resend api key prisma seed",
    headings: [
      { id: "prerequisites", label: "Prerequisites" },
      { id: "one-command-bootstrap", label: "One-command bootstrap" },
      { id: "env-variables", label: "Environment variables" },
    ],
    render: () => (
      <>
        <section id="prerequisites" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Prerequisites
          </h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14.5px] text-muted">
            <li>Node.js 20+ and npm</li>
            <li>Docker Desktop or Docker Engine (with Docker Compose)</li>
            <li>OpenSSL CLI (pre-installed on macOS, Linux, and WSL2)</li>
          </ul>
        </section>

        <hr className="my-8 border-line" />

        <section id="one-command-bootstrap" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            One-command bootstrap
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Clone the repository and run{" "}
            <code className="font-mono text-fg">scripts/local-setup.sh</code>:
          </p>
          <CodeBlock
            title="Clone & Run Locally"
            language="bash"
            code={`git clone https://github.com/deyoungjohn/cartly.git
cd cartly
bash scripts/local-setup.sh`}
          />
          <Callout tone="info">
            The script asks for only <strong>one optional input</strong>: a{" "}
            <code className="font-mono text-fg">RESEND_API_KEY</code> for live
            transactional emails. Press <strong>Enter</strong> to skip it—Cartly
            automatically logs all emails cleanly in PostgreSQL (
            <code className="font-mono text-fg">EmailLog</code>) in{" "}
            <code className="font-mono text-fg">PREVIEW</code> mode.
          </Callout>
          <CodeBlock
            title="Useful Script Flags"
            language="bash"
            code={`bash scripts/local-setup.sh --no-start         # Provision .env, DB & seed without starting dev server
bash scripts/local-setup.sh --non-interactive  # Skip the optional Resend prompt completely
bash scripts/local-setup.sh --reset-env        # Regenerate all OpenSSL secrets and sync DB password`}
          />
        </section>

        <hr className="my-8 border-line" />

        <section id="env-variables" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Environment variables
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-line text-[11.5px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 pr-4 font-semibold">Variable</th>
                  <th className="py-2 pr-4 font-semibold">Generation</th>
                  <th className="py-2 font-semibold">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">CARTLY_MASTER_KEY</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">openssl rand -hex 32</td>
                  <td className="py-2.5 text-muted">32-byte AES-256-GCM envelope &amp; session HMAC root key.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">POSTGRES_PASSWORD</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">openssl rand -hex 24</td>
                  <td className="py-2.5 text-muted">Synced into Docker Compose and DATABASE_URL automatically.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">CARTLY_HEALTH_SECRET</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">openssl rand -hex 24</td>
                  <td className="py-2.5 text-muted">Optional x-cartly-health-secret header for detailed node telemetry.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">RESEND_API_KEY</td>
                  <td className="py-2.5 pr-4 text-muted">Optional prompt</td>
                  <td className="py-2.5 text-muted">Live email delivery via Resend; blank runs in Preview mode.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">BLOB_STORAGE_DRIVER</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">local | s3</td>
                  <td className="py-2.5 text-muted">Encrypted ciphertext blob backend (defaults to local).</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </>
    ),
  },
  {
    slug: "live-deployment",
    group: "Getting started",
    title: "Live deployment",
    lead: "Production topology running on AWS Lightsail with Caddy TLS, Dockerized Next.js 15, PostgreSQL 16, and dual Nervos Fiber v0.10.1 nodes.",
    keywords: "deployment lightsail docker caddy fnn containers health",
    headings: [
      { id: "topology", label: "Container topology" },
      { id: "health-verification", label: "Health verification" },
    ],
    render: () => (
      <>
        <section id="topology" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Container topology
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-line text-[11.5px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 pr-4 font-semibold">Service</th>
                  <th className="py-2 pr-4 font-semibold">Network / Binding</th>
                  <th className="py-2 font-semibold">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">cartly-web</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">127.0.0.1:34180</td>
                  <td className="py-2.5 text-muted">Non-root Next.js 15 app behind Caddy automatic HTTPS.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">cartly-postgres</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">Internal 5432</td>
                  <td className="py-2.5 text-muted">PostgreSQL 16 with persistent cartly_pgdata volume.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">cartly-fnn-merchant</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">cartly-fnn-net:8227</td>
                  <td className="py-2.5 text-muted">Merchant Fiber node (v0.10.1) issuing invoices &amp; holding CKB/SUSD/CUSD channels.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">cartly-fnn-buyer</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">cartly-fnn-net:8227</td>
                  <td className="py-2.5 text-muted">Dedicated testnet buyer FNN for instant demo settlement.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <hr className="my-8 border-line" />

        <section id="health-verification" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Health verification
          </h2>
          <CodeBlock
            title="Check Live Fiber & App Health"
            language="bash"
            code={`curl -sS https://cartly.incepture.dev/api/fiber/health`}
          />
          <p className="mt-2 text-[14px] leading-relaxed text-muted">
            Public callers receive a minimal liveness payload. Operators passing{" "}
            <code className="font-mono text-fg">x-cartly-health-secret</code>{" "}
            receive full channel counts, peer IDs, and per-asset xUDT channel
            readiness.
          </p>
        </section>
      </>
    ),
  },
  {
    slug: "how-a-payment-works",
    group: "Concepts",
    title: "How a payment works",
    lead: "Trace the exact lifecycle of a Cartly order from checkout initiation to atomic Fiber HTLC settlement and local file decryption.",
    keywords: "payment lifecycle order checkout settlement htlc preimage",
    headings: [
      { id: "lifecycle", label: "Order lifecycle" },
      { id: "idempotency", label: "Idempotency & payment locks" },
    ],
    render: () => (
      <>
        <section id="lifecycle" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Order lifecycle
          </h2>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-[14.5px] leading-relaxed text-muted">
            <li>
              <strong className="font-semibold text-fg">Order creation:</strong>{" "}
              Buyer submits checkout with a unique{" "}
              <code className="font-mono text-fg">Idempotency-Key</code>. Server
              generates a 128-bit CSPRNG order ID, a 32-byte Fiber preimage, its
              SHA-256 payment hash, and a hashed buyer download token.
            </li>
            <li>
              <strong className="font-semibold text-fg">Invoice &amp; key wrap:</strong>{" "}
              Server calls Fiber{" "}
              <code className="font-mono text-fg">new_invoice</code> with the
              payment hash and wraps the product&apos;s{" "}
              <code className="font-mono text-fg">serverShare</code> under the
              preimage via AES-256-GCM.
            </li>
            <li>
              <strong className="font-semibold text-fg">Authoritative settlement:</strong>{" "}
              As the buyer pays,{" "}
              <code className="font-mono text-fg">GET /api/orders/[orderId]/status</code>{" "}
              verifies{" "}
              <code className="font-mono text-fg">get_invoice</code> directly
              against the merchant Fiber node.
            </li>
            <li>
              <strong className="font-semibold text-fg">Unlock, decrypt &amp; notify:</strong>{" "}
              Once Paid, Cartly releases{" "}
              <code className="font-mono text-fg">(preimage, wrappedShare)</code>,
              dispatches the HMAC-signed{" "}
              <code className="font-mono text-fg">order.paid</code> webhook, and
              the buyer&apos;s browser decrypts and verifies the file locally.
            </li>
          </ol>
        </section>

        <hr className="my-8 border-line" />

        <section id="idempotency" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Idempotency &amp; payment locks
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Both checkout order creation and outbound payout/demo execution
            enforce PostgreSQL unique constraints on{" "}
            <code className="font-mono text-fg">idempotencyKey</code> and{" "}
            <code className="font-mono text-fg">paymentAttemptKey</code>.
            Concurrent retries return the existing order or reject duplicate
            dispatch atomically before any Fiber RPC{" "}
            <code className="font-mono text-fg">send_payment</code> call fires.
          </p>
        </section>
      </>
    ),
  },
  {
    slug: "zk-e2ee",
    group: "Concepts",
    title: "Zero-knowledge E2EE",
    lead: "Cartly's 2-of-2 XOR split ensures that neither Cartly's database nor an unpaid link holder can ever reconstruct a digital file's encryption key.",
    keywords: "e2ee aes-256-gcm xor split fek linkkey fragment vault",
    headings: [
      { id: "protocol-spec", label: "2-of-2 XOR split protocol" },
      { id: "envelope-vault", label: "Envelope wrapping & Key Vault" },
    ],
    render: () => (
      <>
        <section id="protocol-spec" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            2-of-2 XOR split protocol
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            All file encryption and decryption run strictly inside the browser&apos;s
            Web Crypto API (<code className="font-mono text-fg">crypto.subtle</code>).
            Encrypted blobs use the compact binary layout{" "}
            <code className="font-mono text-fg">[12-byte IV][ciphertext][16-byte GCM authTag]</code>.
          </p>
          <CodeBlock
            title="Cartly E2EE v2 Cryptographic Protocol"
            language="protocol"
            code={`// 1. Merchant browser (before upload)
FEK         = CSPRNG(32 bytes)
IV          = CSPRNG(12 bytes)
blob        = IV || AES-256-GCM-Encrypt(key=FEK, iv=IV, plaintext) || authTag(16B)
fileSha256  = SHA-256(plaintext)

linkKey     = CSPRNG(16 bytes)                        // 22-char base64url in URL #fragment
mask        = SHA-256("cartly-e2ee-v2:" || linkKey)   // 32-byte domain-separated XOR mask
serverShare = FEK XOR mask

// Uploaded to Cartly: ONLY (blob, serverShare, fileSha256)
// HTTP browsers never transmit URL #fragments to servers.

// 2. Buyer browser (after Fiber get_invoice confirms Paid)
serverShare = AES-256-GCM-Unwrap(key=fiber_preimage, data=wrappedShare)
FEK         = serverShare XOR SHA-256("cartly-e2ee-v2:" || #linkKey)
plaintext   = AES-256-GCM-Decrypt(key=FEK, blob=blob)
assert SHA-256(plaintext) === fileSha256`}
          />
          <Callout tone="security">
            <strong>Compromise resistance:</strong> Full access to PostgreSQL
            and blob storage yields only unreadable ciphertext and{" "}
            <code className="font-mono text-fg">serverShare</code>. Without the
            128-bit <code className="font-mono text-fg">#linkKey</code> in the
            merchant&apos;s shared link, the FEK is unrecoverable.
          </Callout>
        </section>

        <hr className="my-8 border-line" />

        <section id="envelope-vault" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Envelope wrapping &amp; Key Vault
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            At rest, <code className="font-mono text-fg">serverShare</code> and
            order preimages are wrapped under{" "}
            <code className="font-mono text-fg">CARTLY_MASTER_KEY</code> using
            AES-256-GCM formatted as{" "}
            <code className="font-mono text-fg">base64(iv).base64(authTag).base64(ciphertext)</code>.
            Because Cartly never stores <code className="font-mono text-fg">#linkKey</code>,
            merchants can back up offline <code className="font-mono text-fg">.txt</code>{" "}
            key cards, export/import <code className="font-mono text-fg">.json</code>{" "}
            Key Vaults, or sync an encrypted client-side vault via{" "}
            <code className="font-mono text-fg">/api/settings/e2ee-vault</code>.
          </p>
        </section>
      </>
    ),
  },
  {
    slug: "fiber-rpc",
    group: "Concepts",
    title: "Fiber RPC & xUDT",
    lead: "Cartly speaks JSON-RPC 2.0 directly to nervos/fiber:0.10.1 nodes for native CKB and xUDT stablecoin channels.",
    keywords: "fiber rpc json-rpc new_invoice get_invoice send_payment susd cusd rusd xudt",
    headings: [
      { id: "rpc-methods", label: "JSON-RPC methods" },
      { id: "supported-assets", label: "Supported assets & xUDT scripts" },
    ],
    render: () => (
      <>
        <section id="rpc-methods" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            JSON-RPC methods
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-line text-[11.5px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 pr-4 font-semibold">Method</th>
                  <th className="py-2 pr-4 font-semibold">Cartly Route</th>
                  <th className="py-2 font-semibold">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">node_info / list_channels</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">GET /api/fiber/health</td>
                  <td className="py-2.5 text-muted">Live liveness, channel count, and xUDT asset availability.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">new_invoice</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">POST /api/checkout/[slug]/orders</td>
                  <td className="py-2.5 text-muted">Generates BOLT-style Fiber invoice bound to preimage hash and optional UDT script.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">get_invoice</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">GET /api/orders/[orderId]/status</td>
                  <td className="py-2.5 text-muted">Authoritative settlement verification before unlocking E2EE key share.</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-mono text-fg">send_payment</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">POST /api/payouts/[id]/execute</td>
                  <td className="py-2.5 text-muted">Dispatches Fiber payments with custom onion records (0x3e9–0x3eb).</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <hr className="my-8 border-line" />

        <section id="supported-assets" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Supported assets &amp; xUDT scripts
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Cartly supports native <strong className="font-semibold text-fg">CKB</strong>{" "}
            (8 decimals), <strong className="font-semibold text-fg">SUSD</strong>{" "}
            (Sapa USD, 8 decimals), and{" "}
            <strong className="font-semibold text-fg">CUSD</strong> (CartlyUSD,
            8 decimals, with built-in{" "}
            <Link
              href="/faucet"
              className="font-semibold text-accent-text underline underline-offset-4"
            >
              /faucet
            </Link>
            ). Legacy <strong className="font-semibold text-fg">RUSD</strong> (6
            decimals) remains visible and automatically disables when no active
            RUSD channel is configured.
          </p>
          <CodeBlock
            title="Verified Pudge Testnet xUDT Type Scripts"
            language="json"
            code={`{
  "SUSD": {
    "code_hash": "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
    "hash_type": "type",
    "args": "0x6ff0537e5c2510e58ecf8c82766d42e8ff281c993a90189b85178ba6ee19cdc000000000"
  },
  "CUSD": {
    "code_hash": "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
    "hash_type": "type",
    "args": "0xb888c9a3b1c1a93bf5de66b99f405b0d16b87cb2a321733844d1ec79e85ce00800000000"
  }
}`}
          />
        </section>
      </>
    ),
  },
  {
    slug: "onion-records",
    group: "Concepts",
    title: "Custom onion records",
    lead: "Every Fiber payment carries deterministic order metadata in the user-defined onion TLV range (0–65535) without leaking buyer PII.",
    keywords: "custom_records onion 0x3e9 0x3ea 0x3eb commitment sha256",
    headings: [{ id: "tlv-schema", label: "TLV key registry" }],
    render: () => (
      <section id="tlv-schema" className="scroll-mt-24">
        <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
          TLV key registry
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-line text-[11.5px] uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2 pr-4 font-semibold">Hex Key</th>
                <th className="py-2 pr-4 font-semibold">Name</th>
                <th className="py-2 font-semibold">Encoding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="py-2.5 pr-4 font-mono text-fg">0x3e9 (1001)</td>
                <td className="py-2.5 pr-4 font-mono text-fg">ORDER_ID</td>
                <td className="py-2.5 text-muted">UTF-8 hex of the 128-bit CSPRNG order identifier.</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono text-fg">0x3ea (1002)</td>
                <td className="py-2.5 pr-4 font-mono text-fg">PRODUCT_TYPE</td>
                <td className="py-2.5 text-muted">UTF-8 hex product fulfillment type (DIGITAL).</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-mono text-fg">0x3eb (1003)</td>
                <td className="py-2.5 pr-4 font-mono text-fg">COMMITMENT</td>
                <td className="py-2.5 text-muted">UTF-8 hex of the 64-character lowercase SHA-256 plaintext file hash.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    ),
  },
  {
    slug: "spore-receipts",
    group: "Concepts",
    title: "Spore DOB receipts",
    lead: "Buyers can mint permanent, verifiable Spore V2 Digital Object receipts on CKB L1 directly from the post-payment receipt screen.",
    keywords: "spore dob nft receipt ckb l1 mint-spore cartly-receipt-v1",
    headings: [
      { id: "minting-flow", label: "Minting flow" },
      { id: "receipt-schema", label: "Canonical JSON payload" },
    ],
    render: () => (
      <>
        <section id="minting-flow" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Minting flow
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            After Fiber settlement, the buyer clicks{" "}
            <strong className="font-semibold text-fg">
              Mint Spore DOB Receipt
            </strong>{" "}
            (calling{" "}
            <code className="font-mono text-fg">POST /api/orders/[orderId]/mint-spore</code>
            ). Cartly builds and submits a{" "}
            <code className="font-mono text-fg">@ckb-ccc/spore</code>{" "}
            <code className="font-mono text-fg">createSpore</code> transaction
            on CKB Pudge testnet, sponsoring CKB cell capacity and the L1 fee
            and transferring ownership directly to the buyer&apos;s CKB address.
          </p>
        </section>

        <hr className="my-8 border-line" />

        <section id="receipt-schema" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Canonical JSON payload
          </h2>
          <CodeBlock
            title="Spore DOB Content (application/json)"
            language="json"
            code={`{
  "protocol": "cartly-receipt-v1",
  "orderId": "ord_7c4f2a8b91e04d31a5b6c7d8e9f01234",
  "merchant": "Cartly Demo Store",
  "product": "Zero-Knowledge Architecture Guide",
  "type": "DIGITAL",
  "amount": "25.00",
  "asset": "CUSD",
  "settledAt": "2026-12-18T18:30:00.000Z",
  "commitment": "a3b9f1...64-char-sha256-digest"
}`}
          />
        </section>
      </>
    ),
  },
  {
    slug: "custody-byo-fnn",
    group: "Concepts",
    title: "Custody & BYO-FNN",
    lead: "Start on Cartly's zero-setup Pudge testnet relay or route settlements straight through your own self-hosted Fiber Node.",
    keywords: "custody byo-fnn self-hosted customFnnRpcUrl relay non-custodial",
    headings: [
      { id: "hosted-vs-byo", label: "Hosted relay vs. BYO-FNN" },
    ],
    render: () => (
      <section id="hosted-vs-byo" className="scroll-mt-24">
        <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
          Hosted relay vs. BYO-FNN
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-[14px] border border-line bg-surface p-5">
            <p className="text-[14.5px] font-semibold text-fg">
              Hosted Testnet Relay (Default)
            </p>
            <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
              Runs on Cartly&apos;s managed dual Pudge FNN containers so anyone
              can test sub-second Fiber invoices and E2EE unlocks immediately
              without funding or managing channels.
            </p>
          </div>
          <div className="rounded-[14px] border border-line bg-surface p-5">
            <p className="text-[14.5px] font-semibold text-fg">
              Bring-Your-Own FNN (Non-Custodial)
            </p>
            <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
              Configure your own public HTTPS Fiber Node RPC URL (
              <code className="font-mono text-fg">customFnnRpcUrl</code>,
              SSRF-validated) in{" "}
              <Link
                href="/app/settings"
                className="font-semibold text-accent-text underline underline-offset-4"
              >
                Settings
              </Link>
              . Outbound payouts route directly through your node—Cartly never
              touches your keys.
            </p>
          </div>
        </div>
      </section>
    ),
  },
  {
    slug: "wallet-auth",
    group: "Guides",
    title: "JoyID & wallet auth",
    lead: "Passwordless cryptographic authentication via JoyID Passkeys, native CKB wallets (Nervos CCC), and EVM wallets (EIP-6963 + viem).",
    keywords: "joyid passkey ccc wallet auth nonce cookie evm viem",
    headings: [{ id: "challenge-flow", label: "Challenge-response flow" }],
    render: () => (
      <section id="challenge-flow" className="scroll-mt-24">
        <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
          Challenge-response flow
        </h2>
        <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-[14.5px] leading-relaxed text-muted">
          <li>
            <code className="font-mono text-fg">GET /api/auth/wallet/nonce</code>{" "}
            issues a single-use, 5-minute HMAC-signed challenge cookie.
          </li>
          <li>
            Client signs the challenge via{" "}
            <code className="font-mono text-fg">@ckb-ccc/connector-react</code>{" "}
            (<code className="font-mono text-fg">signer.signMessage()</code>)
            for JoyID/CKB or EIP-191{" "}
            <code className="font-mono text-fg">personal_sign</code> for EVM.
          </li>
          <li>
            <code className="font-mono text-fg">POST /api/auth/wallet</code>{" "}
            verifies the signature server-side with{" "}
            <code className="font-mono text-fg">ccc.Signer.verifyMessage()</code>{" "}
            or <code className="font-mono text-fg">viem</code>{" "}
            <code className="font-mono text-fg">verifyMessage()</code>, clears
            the nonce, and mints a versioned, HttpOnly 7-day session cookie.
          </li>
        </ol>
      </section>
    ),
  },
  {
    slug: "webhooks",
    group: "Guides",
    title: "Signed webhooks",
    lead: "Receive real-time HMAC-SHA256 signed order.paid events whenever a Fiber invoice settles.",
    keywords: "webhooks order.paid hmac sha256 x-cartly-signature verification",
    headings: [
      { id: "payload", label: "Event payload" },
      { id: "verification", label: "Verifying signatures" },
    ],
    render: () => (
      <>
        <section id="payload" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Event payload
          </h2>
          <p className="mt-3 text-[15px] leading-[1.75] text-muted">
            Every webhook delivery sends{" "}
            <code className="font-mono text-fg">X-Cartly-Event: order.paid</code>{" "}
            and{" "}
            <code className="font-mono text-fg">X-Cartly-Signature: t=&lt;unix&gt;,v1=&lt;hmac_hex&gt;</code>{" "}
            over SSRF-validated, DNS-pinned HTTPS.
          </p>
          <CodeBlock
            title="order.paid JSON Payload"
            language="json"
            code={`{
  "event": "order.paid",
  "orderId": "ord_7c4f2a8b91e04d31a5b6c7d8e9f01234",
  "productId": "prod_1a2b3c4d",
  "productType": "DIGITAL",
  "amount": "2500000000",
  "amountDisplay": "25.00",
  "asset": "CUSD",
  "paymentHash": "0x9e8d7c...",
  "paidAt": "2026-12-18T18:30:00.000Z",
  "receiptUrl": "https://cartly.incepture.dev/receipt/ord_7c4f2a8b91e04d31a5b6c7d8e9f01234"
}`}
          />
        </section>

        <hr className="my-8 border-line" />

        <section id="verification" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Verifying signatures
          </h2>
          <CodeBlock
            title="Verify X-Cartly-Signature (Node.js / TypeScript)"
            language="typescript"
            code={`import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyCartlyWebhook(
  secret: string,
  rawBody: string,
  sigHeader: string,
  toleranceSec = 300
): boolean {
  const parts = Object.fromEntries(
    sigHeader.split(",").map((kv) => kv.split("="))
  );
  const ts = Number(parts.t);
  const v1 = parts.v1 ?? "";
  if (!Number.isFinite(ts) || !/^[a-f0-9]{64}$/i.test(v1)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSec) return false;

  const expected = createHmac("sha256", secret)
    .update(\`\${ts}.\${rawBody}\`, "utf8")
    .digest("hex");

  return timingSafeEqual(Buffer.from(v1, "hex"), Buffer.from(expected, "hex"));
}`}
          />
        </section>
      </>
    ),
  },
  {
    slug: "api-reference",
    group: "Reference",
    title: "REST API",
    lead: "Stateless JSON endpoints for checkout, order verification, encrypted blob delivery, Spore minting, products, payouts, and accounting statements.",
    keywords: "api rest endpoints orders products payouts statements faucet health",
    headings: [
      { id: "checkout-orders", label: "Checkout & orders" },
      { id: "merchant-ops", label: "Merchant operations" },
    ],
    render: () => (
      <>
        <section id="checkout-orders" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Checkout &amp; orders
          </h2>
          <div className="mt-4 divide-y divide-line rounded-[14px] border border-line bg-surface px-4">
            <EndpointRow
              method="POST"
              path="/api/checkout/[slug]/orders"
              auth="Public + Idempotency-Key"
              summary="Creates an order, requests a fresh Fiber invoice via new_invoice, and returns invoice string, orderId, and buyer token."
            />
            <EndpointRow
              method="GET"
              path="/api/orders/[orderId]/status"
              auth="Buyer Token"
              summary="Checks authoritative Fiber get_invoice status; releases preimage and wrappedShare once Paid."
            />
            <EndpointRow
              method="GET"
              path="/api/orders/[orderId]/blob"
              auth="Buyer Token"
              summary="Streams encrypted AES-256-GCM ciphertext with nosniff headers after settlement."
            />
            <EndpointRow
              method="POST"
              path="/api/orders/[orderId]/mint-spore"
              auth="Buyer Token"
              summary="Mints a permanent Spore V2 DOB receipt on CKB Pudge testnet to the buyer's CKB address."
            />
            <EndpointRow
              method="POST"
              path="/api/faucet/cusd"
              auth="Public (rate-limited)"
              summary="Dispenses testnet CartlyUSD (CUSD) to a valid Pudge address (one claim per lockHash)."
            />
          </div>
        </section>

        <hr className="my-8 border-line" />

        <section id="merchant-ops" className="scroll-mt-24">
          <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
            Merchant operations
          </h2>
          <div className="mt-4 divide-y divide-line rounded-[14px] border border-line bg-surface px-4">
            <EndpointRow
              method="GET"
              path="/api/products"
              auth="Merchant Session"
              summary="Lists the authenticated merchant's digital products and E2EE metadata."
            />
            <EndpointRow
              method="POST"
              path="/api/products"
              auth="Merchant Session"
              summary="Publishes a digital product accepting only pre-encrypted ciphertext, serverShare, and fileSha256."
            />
            <EndpointRow
              method="POST"
              path="/api/payouts/[id]/execute"
              auth="Merchant Session"
              summary="Executes an idempotent Fiber or L1 payout to the merchant's address or BYO-FNN node."
            />
            <EndpointRow
              method="GET"
              path="/api/statements"
              auth="Merchant Session"
              summary="Exports formula-neutralized CSV or PDF accounting statements by date range and asset."
            />
            <EndpointRow
              method="GET"
              path="/api/fiber/health"
              auth="Public (optional secret)"
              summary="Returns service health; pass x-cartly-health-secret for full FNN channel telemetry."
            />
          </div>
        </section>
      </>
    ),
  },
  {
    slug: "security",
    group: "Reference",
    title: "Security architecture",
    lead: "Defense-in-depth controls verified across three security audit rounds and automated Vitest regression suites.",
    keywords: "security ssrf dns pinning csprng csp hsts idor csv rate limit",
    headings: [{ id: "controls", label: "Core security controls" }],
    render: () => (
      <section id="controls" className="scroll-mt-24">
        <h2 className="font-heading text-[22px] font-semibold tracking-tight text-fg">
          Core security controls
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[
            {
              title: "SSRF & DNS-Rebinding Defense",
              desc: "Socket-level DNS pinning blocks loopback, RFC1918, link-local, CGNAT, NAT64, and IPv6 ULA targets on all webhook and BYO-FNN requests.",
            },
            {
              title: "128-bit CSPRNG IDs & Hashed Tokens",
              desc: "Unguessable order IDs paired with SHA-256 hashed buyer download tokens eliminate IDOR access to receipts and encrypted blobs.",
            },
            {
              title: "Atomic Idempotency Constraints",
              desc: "PostgreSQL unique locks on Idempotency-Key and paymentAttemptKey prevent duplicate invoices and double payouts.",
            },
            {
              title: "Strict Headers & Output Safety",
              desc: "CSP, HSTS, X-Frame-Options, nosniff, HTML-escaped email templates, and formula-neutralized CSV accounting exports.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-[14px] border border-line bg-surface p-4"
            >
              <p className="text-[14px] font-semibold text-fg">{item.title}</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>
    ),
  },
];

export const DOC_GROUPS = [
  "Getting started",
  "Concepts",
  "Guides",
  "Reference",
] as const;
