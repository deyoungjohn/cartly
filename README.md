# Cartly

**Instant hosted merchant checkout on Nervos Fiber Network.**

Built for the *Show Me the Use Case: Fiber Network Product Hackathon* (Dec 4 – Dec 18, 2026).

## What Cartly Does
- **Mandatory Product Type Routing (`DIGITAL` vs. `PHYSICAL`):**
  - **Digital Products:** Files are encrypted with per-order envelope AES-256-GCM encryption where the Fiber HTLC `payment_preimage` atomically unlocks the decryption key in the buyer's browser upon settlement.
  - **Physical Products:** Sub-second Fiber checkout with shipping address capture, atomic inventory management, signed HMAC-SHA256 `order.paid` webhooks, and merchant shipment tracking.
- **Instant Hosted Payment Links:** Every product gets a shareable `/pay/[slug]` link for WhatsApp, Instagram, X, or Notion.
- **Real-Time SaaS Dashboard:** Live order table, volume metrics, fulfillment controls, and webhook delivery logs.
- **Public Verifiable Receipts:** Every settled order produces a `/receipt/[orderId]` proof page with Fiber `payment_hash` and `custom_records` commitment.
- **2-Line Storefront Embed:** Drop-in `<script>` + button integration for existing online stores.

## Local Development

```bash
cp .env.example .env
docker compose up -d
npm install
npm run db:generate
npm run dev
```

## Quality Checks

```bash
npm run db:validate
npm run typecheck
npm run build
npm test
```
