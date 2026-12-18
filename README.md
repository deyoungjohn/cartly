# Cartly

**Zero-Knowledge Digital Commerce on Nervos Fiber Network.**

[Live App](https://cartly.incepture.dev) · [Live Demo Store](https://cartly.incepture.dev/demo) · [Documentation](https://cartly.incepture.dev/docs) · [CUSD Faucet](https://cartly.incepture.dev/faucet) · [Live Fiber Health](https://cartly.incepture.dev/api/fiber/health)

---

## 1. Project Overview

Selling digital products online today has four glaring problems:

- **High platform fees** (up to 10–21% on indie digital products)
- **Slow payouts** (multi-day or bi-weekly settlement holds)
- **Fraudulent chargebacks** (buyers download the file, then dispute the card charge—costing creators up to $30 per dispute)
- **Server-side file leaks** (platforms hold creators' unencrypted files in plaintext)

**Cartly** solves all four using **Nervos Fiber Network** and **2-of-2 Zero-Knowledge End-to-End Encryption (E2EE)**.

Creators upload a digital file, their browser encrypts it locally with AES-256-GCM before upload, and Cartly immediately generates a shareable payment link (`/pay/[slug]#<linkKey>`). Buyers pay in **CKB**, **SUSD**, or **CUSD** over Nervos Fiber Network with sub-second finality. The moment the Fiber invoice settles, the payment preimage unlocks the server's key share so the buyer decrypts and SHA-256-verifies the file locally in their browser. Cartly never sees the plaintext file, and buyers can mint a permanent, verifiable **Spore V2 DOB receipt** on CKB L1.

---

## 2. Hosted Demo & Judge Testing Instructions

### Option A: Zero-Setup Hosted Demo (60 Seconds)

1. Open the **[Live Demo Store](https://cartly.incepture.dev/demo)**.
2. Choose either the **CKB** or **CUSD (CartlyUSD stablecoin)** digital product and open its hosted checkout link (`/pay/[slug]#<linkKey>`).
3. Click **Pay with Demo Wallet** (routes a real Fiber payment from our hosted Pudge Testnet Demo Buyer FNN to our Merchant FNN) or pay the BOLT-style Fiber invoice directly from any Pudge Fiber wallet.
4. Watch the invoice settle in sub-second finality via live Fiber `get_invoice` polling, automatically unwrap the server share with the Fiber preimage, decrypt the AES-256-GCM ciphertext in-browser, and verify the SHA-256 digest.
5. Download the decrypted file, download the **SHA-256 PDF receipt**, and optionally click **Mint Spore DOB Receipt** to mint a permanent on-chain receipt on CKB Pudge testnet.

### Option B: Full Merchant Flow

1. Open the **[Merchant Dashboard](https://cartly.incepture.dev/app/overview)** and sign in with a **JoyID Passkey** (via Nervos CCC), an **EVM wallet**, or **Email + Password**.
2. Go to **Products -> New Product**, select a file, choose **CKB**, **SUSD**, or **CUSD**, and publish. Notice encryption happens locally in your browser before the ciphertext blob uploads.
3. Copy your short `/pay/[slug]#<22-char-key>` checkout link, download your offline `.txt` key card or `.json` E2EE Key Vault backup, and explore **Sales**, **CSV/PDF Statements**, **HMAC-SHA256 Webhooks**, **Payouts**, and **Bring-Your-Own FNN (BYO-FNN)** in **Settings**.
4. Need testnet stablecoins? Claim free CartlyUSD on CKB Pudge testnet at **[cartly.incepture.dev/faucet](https://cartly.incepture.dev/faucet)**.

### Option C: One-Command Local Setup

Requires **Node.js 20+**, **Docker**, and **OpenSSL**:

```bash
git clone https://github.com/deyoungjohn/cartly.git
cd cartly
bash scripts/local-setup.sh
```

`scripts/local-setup.sh` handles everything automatically:
- Generates cryptographic secrets (`CARTLY_MASTER_KEY`, `POSTGRES_PASSWORD`, `CARTLY_HEALTH_SECRET`) via `openssl rand` and writes `.env` (`0600`)
- Prompts for **only one optional value**—a `RESEND_API_KEY` for live transactional emails (press **Enter** to skip; emails log cleanly in PostgreSQL `PREVIEW` mode when unset)
- Boots PostgreSQL 16 via Docker Compose and syncs credentials
- Installs dependencies, pushes the Prisma schema, seeds the Live Demo Store, and launches `http://localhost:3000`

---

## 3. Technical Implementation & Nervos Fiber Integration

Full interactive technical documentation is also hosted at **[cartly.incepture.dev/docs](https://cartly.incepture.dev/docs)**.

### 2-of-2 Zero-Knowledge E2EE v2 + HTLC Preimage Binding

```text
1. Merchant Browser (before upload)
   FEK         = CSPRNG(32B)
   IV          = CSPRNG(12B)
   blob        = IV || AES-256-GCM-Encrypt(FEK, IV, plaintext) || authTag(16B)
   fileSha256  = SHA-256(plaintext)
   linkKey     = CSPRNG(16B -> 22-char base64url in URL #fragment)
   serverShare = FEK XOR SHA-256("cartly-e2ee-v2:" || linkKey)
   -> Upload ONLY (blob, serverShare, fileSha256). Browsers never send #fragments to HTTP servers.

2. Order Creation (Cartly Server + Merchant FNN)
   preimage     = CSPRNG(32B);  paymentHash = SHA-256(preimage)
   invoice      = FNN.new_invoice({ amount, currency: "Fibt", payment_preimage, udt_type_script })
   wrappedShare = AES-256-GCM-Wrap(key=preimage, data=serverShare)

3. Settlement & Local Decryption (Buyer Browser)
   FNN.get_invoice(paymentHash) == "Paid"
   -> Server releases (preimage, wrappedShare) + authenticated ciphertext blob stream
   serverShare = AES-256-GCM-Unwrap(preimage, wrappedShare)
   FEK         = serverShare XOR SHA-256("cartly-e2ee-v2:" || #linkKey)
   plaintext   = AES-256-GCM-Decrypt(FEK, blob)
   assert SHA-256(plaintext) === fileSha256
```

### Live Fiber Network JSON-RPC 2.0 Surface (`nervos/fiber:0.10.1`)

| RPC Method | Cartly API Route | Role |
| :--- | :--- | :--- |
| `node_info` / `list_channels` | `GET /api/fiber/health` | Live node liveness, active channel counts, and per-asset xUDT readiness |
| `new_invoice` | `POST /api/checkout/[slug]/orders` | Generates BOLT-style Fiber invoice bound to order preimage hash & UDT type script |
| `get_invoice` | `GET /api/orders/[orderId]/status` | Authoritative settlement verification before releasing `preimage` and `wrappedShare` |
| `send_payment` | `POST /api/payouts/[id]/execute` & `/api/demo-wallet/pay` | Dispatches live Fiber payments with custom onion TLV records (`0x3e9`–`0x3eb`) |

### Supported Assets & Pudge Testnet xUDT Specs

| Asset | Decimals | Rail | Status |
| :--- | :---: | :--- | :--- |
| **CKB** | 8 | Fiber native CKB | Live on Pudge FNN |
| **SUSD** | 8 | Fiber xUDT (Sapa USD, `args: 0x6ff053...0000`) | Live on Pudge FNN |
| **CUSD** | 8 | Fiber xUDT (CartlyUSD, `args: 0xb888c9...0000`) | Live on Pudge FNN + built-in `/faucet` |
| **RUSD** | 6 | Legacy xUDT | Visible & gracefully disabled when channel inactive |

### Additional Protocol & Security Highlights

- **Custom Onion Records:** Every Fiber payment attaches deterministic metadata in the user-defined TLV range (`0x3e9` = `ORDER_ID`, `0x3ea` = `PRODUCT_TYPE`, `0x3eb` = `COMMITMENT` SHA-256 digest)—keeping buyer PII out of the onion.
- **On-Chain Spore V2 DOB Receipts:** `POST /api/orders/[orderId]/mint-spore` mints a canonical `cartly-receipt-v1` JSON Spore DOB on CKB Pudge testnet via `@ckb-ccc/spore`, sponsoring CKB cell capacity and L1 fees directly to the buyer's CKB address.
- **JoyID Passkey & Multi-Wallet Auth:** `@ckb-ccc/connector-react` (`ccc.Signer.verifyMessage()`) for JoyID passkeys & CKB wallets, EIP-6963 + `viem` for EVM wallets, and scrypt email/password auth—unified behind single-use 5-minute HMAC nonce challenges and HttpOnly versioned session cookies.
- **Self-Custodial BYO-FNN:** Merchants can plug their own HTTPS Fiber Node RPC URL (`customFnnRpcUrl`, SSRF-validated) into Settings so payouts route directly through their own channels.
- **Security Hardening:** Hardened across 3 audit rounds (0 Semgrep findings) with socket-level DNS-pinned SSRF protection on webhooks & BYO-FNN, `X-Cartly-Signature` HMAC-SHA256 webhooks, 128-bit CSPRNG order IDs + hashed buyer tokens, atomic PostgreSQL idempotency locks, formula-neutralized CSV statements, and 150+ automated Vitest tests.

---

## 4. Target Users, Market Research & Product-Market Fit

### Target Users
Independent digital creators, indie software developers, designers, researchers, and educators selling high-margin digital goods (UI kits, templates, codebases, ebooks, datasets, AI workflows)—especially the millions of skilled creators across **140+ non-Stripe countries** (APAC, LATAM, Africa, Eastern Europe) who face steep cross-border fees, payout freezes, and account bans.

### 2026 Market Context & Competitive Gap
The global creator economy reached **$387.83B in 2026** and is projected to grow to **$2.12T by 2034 (23.63% CAGR)**, with ~42% of independent creators selling direct-to-consumer digital goods. Meanwhile, legacy rails have become more restrictive and expensive:

| Platform | All-In Fee ($10 Sale) | Payout Speed | Chargeback Risk | Zero-Knowledge E2EE | Global Access |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Gumroad** | **20.9%** (12.9% + $0.80) | Weekly / delayed | Reserves & bans | No (plaintext on server) | Restricted payout countries |
| **Lemon Squeezy** | 10–13% (5% + $0.50+) | Twice monthly | Stripe MoR rules | No | **Closed to new sellers (Nov 2026)** |
| **Stripe Direct** | 5.9–8.4% | 2–7 days | **$30/dispute fee** | No (no file delivery) | **Only 51 countries** |
| **Coinbase Commerce** | 1%+ | On-chain / custodial | N/A | No | Legacy self-custody retired Mar 2026; US & SG only |
| **BTCPay Server** | 0% (~$110/mo DevOps) | Self-hosted | Zero | No | High DevOps overhead |
| **Cartly (Fiber)** | **0% platform fee** (sub-cent Fiber) | **Sub-second HTLC** | **Zero (final)** | **Built-in 2-of-2 E2EE** | **Borderless & permissionless** |

---

## 5. What Works Now vs. Mocked / Incomplete

We keep our settlement architecture 100% transparent:

| Capability | Current Status | Notes |
| :--- | :--- | :--- |
| **Fiber Invoice Creation & Settlement (`CKB`, `SUSD`, `CUSD`)** | **Live on Pudge Testnet** | Runs on dual Dockerized `nervos/fiber:0.10.1` nodes (`cartly-fnn-merchant` + `cartly-fnn-buyer`) |
| **2-of-2 Zero-Knowledge E2EE Encryption & Decryption** | **Live** | 100% client-side Web Crypto AES-256-GCM, offline `.txt` key cards, `.json` & encrypted cloud Key Vault |
| **Spore V2 DOB On-Chain Receipts & CUSD Faucet** | **Live on Pudge L1** | Real L1 transactions signed and broadcast via `@ckb-ccc/core` & `@ckb-ccc/spore` |
| **JoyID Passkey / CKB CCC / EVM / Email Auth** | **Live** | Server-verified signatures & versioned HttpOnly sessions |
| **Webhooks, PDF Receipts, CSV/PDF Statements, BYO-FNN** | **Live** | HMAC-SHA256 webhooks, SSRF-hardened DNS pinning, accounting exports |
| **One-Click "Pay with Demo Wallet" Relay** | **Hosted Testnet Relay** | Routes a real Fiber payment via Cartly's hosted Demo Buyer FNN because there is no shared public LSP during the hackathon; buyers can also pay any invoice directly from their own Fiber wallet |
| **`RUSD` Stablecoin Channel** | **Disabled (UI greyed out)** | Pudge testnet RUSD faucet was unavailable; replaced by live `SUSD` and `CUSD` channels |
| **Local Dev Fallback (without local FNN containers)** | **Optional Dev Simulation** | Enabled only in local dev when `CARTLY_ALLOW_SIMULATED_SETTLEMENT=true` so judges can test locally without syncing a Fiber node |

---

## 6. Future Roadmap & Go-to-Market Strategy

### Product Roadmap
1. **Fiber v0.11+ Hosted LSP & Wallet Client Integration:** Eliminate the need for merchants or buyers to manually manage inbound Fiber liquidity by integrating Hosted LSP channels directly into onboarding.
2. **Mainnet Launch (`CKB` + Production Stablecoins):** Graduate from Pudge testnet to CKB Mainnet with automated channel liquidity rebalancing and multi-hop routing.
3. **Creator Monetization Suite:** Multi-file product bundles, pay-what-you-want pricing, discount codes, affiliate split payouts over Fiber keysend, and recurring membership passes.
4. **Embeddable Checkout SDK & Storefront Widgets:** Drop-in React/HTML buy buttons so indie devs can embed zero-knowledge Fiber checkout directly inside their own landing pages and docs.

### Go-to-Market & User Acquisition
- **Underserved Creator Wedge (140+ Non-Stripe Countries):** Target indie developers, Figma/Notion template makers, and AI workflow builders in Southeast Asia, Africa, and LATAM who cannot use Stripe or Lemon Squeezy.
- **Micropayment Creators:** Onboard creators selling $1–$10 digital downloads where Gumroad's 20.9% fee destroys margins.
- **Nervos & CKB Ecosystem Distribution:** Co-market with JoyID, Fiber LSP builders, and CKB community channels using live storefront links and verifiable Spore DOB receipts as organic social proof.

---

## 7. Team & Development Checks

Built by **Young John** ([@deyoungjohn](https://github.com/deyoungjohn)) for the **Show Me the Use Case: Fiber Network Product Hackathon**.

### Verification Commands

```bash
npm run db:validate   # Prisma schema validation
npm run typecheck     # TypeScript strict check
npm test              # Full Vitest suite (150+ unit, crypto & security tests)
npm run build         # Production Next.js build
```
