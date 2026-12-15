import Link from "next/link";
import type { Metadata } from "next";
import { ExternalNav } from "@/components/marketing/external-nav";
import { CartlyLogo } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "Documentation — Cartly on Nervos Fiber Network",
  description:
    "Architecture, Zero-Knowledge E2EE digital delivery, Nervos Fiber RPC methods, JoyID/CCC wallet authentication, and Bring-Your-Own-FNN setup.",
};

const DOC_SECTIONS = [
  { id: "quickstart", label: "Quickstart" },
  { id: "zk-e2ee", label: "Zero-Knowledge E2EE" },
  { id: "fiber-rpc", label: "Fiber RPC & xUDT" },
  { id: "wallet-auth", label: "JoyID & CCC Auth" },
  { id: "custody-byo-fnn", label: "Custody & BYO-FNN" },
  { id: "security", label: "Security & Privacy" },
] as const;

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-bg text-fg">
      <ExternalNav />

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        {/* Hero */}
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-accent-text">
            Documentation
          </span>
          <h1 className="mt-4 font-heading text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
            Cartly Architecture &amp; Merchant Guide
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            Everything you need to understand how Cartly settles digital and
            physical commerce on Nervos Fiber Network—including our 2-of-2
            Zero-Knowledge E2EE file encryption, JoyID passkey sign-in via CCC,
            real Fiber RPC calls, and self-hosted BYO-FNN node routing.
          </p>
        </div>

        {/* Layout: Sticky TOC + Content */}
        <div className="mt-10 grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="hidden lg:block">
            <nav
              aria-label="Documentation sections"
              className="sticky top-24 flex flex-col gap-1 rounded-[16px] border border-line bg-surface p-3"
            >
              <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                On this page
              </p>
              {DOC_SECTIONS.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  {s.label}
                </a>
              ))}
              <div className="mt-2 border-t border-line pt-2">
                <Link
                  href="/demo"
                  className="block rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-accent-text hover:bg-surface-2"
                >
                  Try Live Demo
                </Link>
              </div>
            </nav>
          </aside>

          <div className="flex flex-col gap-10">
            {/* 1. Quickstart */}
            <section
              id="quickstart"
              className="scroll-mt-24 rounded-[20px] border border-line bg-surface p-6 sm:p-8"
            >
              <h2 className="font-heading text-xl font-semibold text-fg">
                1. Quickstart
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                Cartly turns any digital file or physical product into a hosted
                payment link (<code className="font-mono text-fg">/pay/[slug]</code>)
                settled off-chain on Nervos Fiber Network.
              </p>
              <div className="mt-5 grid gap-4 sm:grid-cols-3">
                {[
                  {
                    step: "Step 1",
                    title: "Sign in with JoyID or Email",
                    body: "Open the Merchant App and connect with a JoyID passkey (FaceID/TouchID) via Nervos CCC, an EVM wallet, or email + password.",
                  },
                  {
                    step: "Step 2",
                    title: "Encrypt & Upload Your File",
                    body: "Digital files encrypt locally in your browser with AES-256-GCM before upload. Cartly only stores unreadable ciphertext and your server share.",
                  },
                  {
                    step: "Step 3",
                    title: "Share Link & Settle on Fiber",
                    body: "Buyers pay real Fiber invoices in sub-second finality, unlock E2EE files in-browser, and receive a SHA-256 PDF receipt.",
                  },
                ].map((card) => (
                  <div
                    key={card.step}
                    className="rounded-[14px] border border-line bg-bg p-4"
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-accent-text">
                      {card.step}
                    </span>
                    <h3 className="mt-1 text-[14px] font-semibold text-fg">
                      {card.title}
                    </h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                      {card.body}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* 2. Zero-Knowledge E2EE */}
            <section
              id="zk-e2ee"
              className="scroll-mt-24 rounded-[20px] border border-line bg-surface p-6 sm:p-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading text-xl font-semibold text-fg">
                  2. Zero-Knowledge E2EE Digital Delivery
                </h2>
                <span className="rounded-full bg-crypto-bg px-2.5 py-0.5 font-mono text-[11px] font-semibold text-crypto-accent">
                  2-of-2 XOR Split · v2
                </span>
              </div>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                Cartly never receives your plaintext digital file or its raw
                File Encryption Key (FEK). Even with full database and storage
                access, the server holds only unreadable ciphertext.
              </p>

              <div className="mt-5 rounded-[14px] border border-line bg-bg p-4 font-mono text-[12px] leading-relaxed text-fg">
                <p className="text-muted">{`// Merchant browser (before upload):`}</p>
                <p>1. ciphertext = AES-256-GCM(plaintext, random 32B FEK)</p>
                <p>2. linkKey    = random 16B (22-char base64url in URL #fragment)</p>
                <p>3. mask       = SHA-256(&quot;cartly-e2ee-v2:&quot; || linkKey)</p>
                <p>4. serverShare = FEK XOR mask</p>
                <p className="mt-2 text-muted">{`// Upload to Cartly: ONLY (ciphertext, serverShare, sha256)`}</p>
                <p className="text-muted">{`// Browsers NEVER transmit URL #fragments to HTTP servers.`}</p>
                <p className="mt-2 text-muted">{`// Buyer browser (after Fiber HTLC settles):`}</p>
                <p>5. serverShare = unwrap(wrappedShare, fiber_payment_preimage)</p>
                <p>6. FEK         = serverShare XOR SHA-256(&quot;cartly-e2ee-v2:&quot; || #linkKey)</p>
                <p>7. plaintext   = AES-256-GCM-Decrypt(ciphertext, FEK) + verify SHA-256</p>
              </div>

              <p className="mt-4 text-[13px] leading-relaxed text-muted">
                <strong className="font-semibold text-fg">
                  Key Backup Vault:
                </strong>{" "}
                Because Cartly never stores your <code className="font-mono text-fg">#linkKey</code>,
                merchants can download an offline <code className="font-mono text-fg">.txt</code>{" "}
                key card right after product creation or export/import their full{" "}
                <code className="font-mono text-fg">.json</code> E2EE Key Vault from{" "}
                <Link href="/app/products" className="font-semibold text-accent-text hover:underline">
                  Products
                </Link>
                .
              </p>
            </section>

            {/* 3. Fiber RPC & xUDT */}
            <section
              id="fiber-rpc"
              className="scroll-mt-24 rounded-[20px] border border-line bg-surface p-6 sm:p-8"
            >
              <h2 className="font-heading text-xl font-semibold text-fg">
                3. Nervos Fiber Network RPC &amp; RUSD (xUDT) Channels
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                Cartly connects directly to live <code className="font-mono text-fg">nervos/fiber:0.10.1</code>{" "}
                Pudge testnet nodes using JSON-RPC 2.0 on private RFC1918 networking.
              </p>

              <div className="mt-5 overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-line text-[12px] text-muted">
                    <tr>
                      <th className="py-2 pr-4 font-medium">RPC Method</th>
                      <th className="py-2 pr-4 font-medium">Cartly Surface</th>
                      <th className="py-2 font-medium">Purpose</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    <tr>
                      <td className="py-2.5 pr-4 font-mono text-fg">node_info / list_channels</td>
                      <td className="py-2.5 pr-4 text-muted">/api/fiber/health</td>
                      <td className="py-2.5 text-muted">Live node status, active channel counts, and RUSD xUDT readiness.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-mono text-fg">new_invoice</td>
                      <td className="py-2.5 pr-4 text-muted">POST /api/checkout/[slug]/orders</td>
                      <td className="py-2.5 text-muted">Generates BOLT-style Fiber invoice bound to order preimage hash &amp; UDT type script.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-mono text-fg">get_invoice</td>
                      <td className="py-2.5 pr-4 text-muted">GET /api/orders/[orderId]/status</td>
                      <td className="py-2.5 text-muted">Authoritative settlement verification before releasing the HTLC preimage and E2EE key share.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-mono text-fg">send_payment</td>
                      <td className="py-2.5 pr-4 text-muted">POST /api/payouts/[id]/execute &amp; /api/demo-wallet/pay</td>
                      <td className="py-2.5 text-muted">Dispatches live Fiber payments (invoice or keysend) with custom onion records (<code className="font-mono">0x3e9</code>–<code className="font-mono">0x3eb</code>).</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="mt-5 rounded-[14px] border border-line bg-bg p-4">
                <p className="text-[13px] font-semibold text-fg">
                  Enabling Live RUSD (xUDT) Stablecoin Channels
                </p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  CKB channels are active out-of-the-box on Pudge testnet. To
                  open an RUSD / xUDT stablecoin channel between your Fiber
                  nodes and enable live RUSD settlement, run:
                </p>
                <pre className="mt-2.5 overflow-x-auto rounded-lg border border-line bg-surface p-3 font-mono text-[12px] text-fg">
{`bash ~/cartly/deploy/lightsail-fnn-setup.sh --open-udt-channel 100 \\
  '{"code_hash":"0x...","hash_type":"type","args":"0x..."}'`}
                </pre>
              </div>
            </section>

            {/* 4. Wallet Auth */}
            <section
              id="wallet-auth"
              className="scroll-mt-24 rounded-[20px] border border-line bg-surface p-6 sm:p-8"
            >
              <h2 className="font-heading text-xl font-semibold text-fg">
                4. JoyID Passkey &amp; Nervos CCC Wallet Auth
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                Cartly integrates <code className="font-mono text-fg">@ckb-ccc/connector-react</code>{" "}
                and <code className="font-mono text-fg">@ckb-ccc/core</code> so
                merchants and buyers can authenticate with{" "}
                <strong className="font-semibold text-fg">
                  JoyID Passkeys (FaceID / TouchID)
                </strong>{" "}
                and native CKB wallets alongside MetaMask/EVM wallets.
              </p>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13.5px] text-muted">
                <li>
                  <code className="font-mono text-fg">GET /api/auth/wallet/nonce</code>{" "}
                  issues a single-use, 5-minute HMAC-signed challenge cookie.
                </li>
                <li>
                  The client signs the challenge via CCC{" "}
                  <code className="font-mono text-fg">signer.signMessage()</code>{" "}
                  (JoyID/CKB) or EIP-191 <code className="font-mono text-fg">personal_sign</code>{" "}
                  (EVM).
                </li>
                <li>
                  <code className="font-mono text-fg">POST /api/auth/wallet</code>{" "}
                  verifies signatures server-side using{" "}
                  <code className="font-mono text-fg">ccc.Signer.verifyMessage()</code>{" "}
                  or <code className="font-mono text-fg">viem</code>{" "}
                  <code className="font-mono text-fg">verifyMessage()</code>{" "}
                  before minting an HttpOnly, versioned 7-day session cookie.
                </li>
              </ul>
            </section>

            {/* 5. Custody & BYO-FNN */}
            <section
              id="custody-byo-fnn"
              className="scroll-mt-24 rounded-[20px] border border-line bg-surface p-6 sm:p-8"
            >
              <h2 className="font-heading text-xl font-semibold text-fg">
                5. Settlement Modes: Hosted Testnet Relay vs. Self-Hosted FNN
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">
                We document our exact settlement architecture transparently so
                merchants and reviewers know what runs on Cartly&apos;s shared
                Pudge testnet relay versus a self-custodial node.
              </p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="rounded-[14px] border border-line bg-bg p-4">
                  <p className="text-[13px] font-semibold text-fg">
                    Hosted Testnet Relay (Default)
                  </p>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                    Zero-setup Pudge testnet mode using Cartly&apos;s dual FNN
                    containers so anyone can test live sub-second Fiber invoices
                    and E2EE digital unlocks immediately on{" "}
                    <Link href="/demo" className="font-semibold text-accent-text hover:underline">
                      /demo
                    </Link>
                    .
                  </p>
                </div>
                <div className="rounded-[14px] border border-line bg-bg p-4">
                  <p className="text-[13px] font-semibold text-fg">
                    Self-Hosted FNN (BYO-FNN · Non-Custodial)
                  </p>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                    Configure your own public HTTPS Fiber Node RPC URL in{" "}
                    <Link href="/app/settings" className="font-semibold text-accent-text hover:underline">
                      Settings
                    </Link>{" "}
                    (<code className="font-mono text-fg">customFnnRpcUrl</code>,
                    SSRF-validated). Outbound Fiber payouts route directly
                    through your own FNN channels—Cartly never holds your keys.
                  </p>
                </div>
              </div>
            </section>

            {/* 6. Security */}
            <section
              id="security"
              className="scroll-mt-24 rounded-[20px] border border-line bg-surface p-6 sm:p-8"
            >
              <h2 className="font-heading text-xl font-semibold text-fg">
                6. Security &amp; Reliability Guarantees
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  {
                    title: "Idempotent Checkout & Payment Locks",
                    desc: "Unique Idempotency-Key and paymentAttemptKey constraints prevent duplicate invoices or double charges across retries.",
                  },
                  {
                    title: "CSPRNG Order IDs & Buyer Download Tokens",
                    desc: "128-bit unguessable order IDs paired with hashed buyer download tokens prevent IDOR access to encrypted blobs.",
                  },
                  {
                    title: "SSRF-Hardened Webhooks & RPC URLs",
                    desc: "DNS resolution checks block loopback, RFC1918, link-local, and IPv6 ULA targets; webhooks are HMAC-SHA256 signed.",
                  },
                  {
                    title: "Strict Headers & Formula Neutralization",
                    desc: "CSP, HSTS, X-Frame-Options, HTML-escaped emails, and formula-neutralized CSV accounting exports.",
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-[14px] border border-line bg-bg p-4"
                  >
                    <p className="text-[13px] font-semibold text-fg">
                      {item.title}
                    </p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>

      <footer className="border-t border-line bg-surface py-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <CartlyLogo className="size-8" />
            <span className="font-heading text-[15px] font-bold text-fg">
              Cartly
            </span>
          </div>
          <div className="flex flex-wrap gap-6 text-[13px] font-medium text-muted">
            <Link href="/" className="hover:text-fg">
              Home
            </Link>
            <Link href="/demo" className="hover:text-fg">
              Live Demo
            </Link>
            <Link href="/app/overview" className="hover:text-fg">
              Merchant App
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
