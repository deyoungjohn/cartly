# Cartly VPS & Dual-Node Fiber Testnet Deployment Runbook

Because *Show Me the Use Case: Fiber Network Product Hackathon* does not provide a shared public LSP, Cartly runs two Nervos Fiber Network Nodes (`fnn`) on the same VPS:

1. **Merchant FNN (`127.0.0.1:8227`):** Creates all Fiber invoices (`new_invoice`) and receives RUSD/CKB payments.
2. **Demo Buyer FNN (`127.0.0.1:8228`):** Pre-funded with Pudge testnet CKB/RUSD and an open channel to the Merchant FNN so judges can click **Pay with Demo Wallet** on `/demo` and `/pay/[slug]`.

Neither RPC port is exposed to the public internet; Next.js API routes talk to both nodes over localhost/private network only.

---

## 1. Fund Two Pudge Testnet Accounts

1. Create two secp256k1 accounts (one for Merchant FNN, one for Demo Buyer FNN) via `ckb-cli account new`.
2. Claim Pudge testnet CKB for both `ckt1...` addresses at https://faucet.nervos.org/.
3. Confirm balances on https://pudge.explorer.nervos.org/.

## 2. Start Both Fiber Nodes on Pudge Testnet (or Local `fiber-forge`)

- **Local devnet (fastest):**
  ```bash
  npx @truthixify/fiber-forge up trio
  ```
- **VPS Pudge testnet:** Start `fnn` for Merchant (`rpc.listening_addr = "127.0.0.1:8227"`) and Demo Buyer (`rpc.listening_addr = "127.0.0.1:8228"`), connect peers via `connect_peer`, and open a channel from Demo Buyer → Merchant (`open_channel`) until `list_channels` reports `CHANNEL_READY`.

## 3. Verify End-to-End Fiber + Envelope Crypto Spike

```bash
export CARTLY_MASTER_KEY="$(openssl rand -hex 32)"
export MERCHANT_FNN_RPC_URL="http://127.0.0.1:8227"
export DEMO_BUYER_FNN_RPC_URL="http://127.0.0.1:8228"
export FIBER_CURRENCY="Fibt"

npm run spike:fiber
```

Expected output: `Invoice confirmed PAID` and `Browser Web Crypto decrypt & SHA-256 integrity PASSED!`.

## 4. Push Database Schema & Seed Live Demo Store

```bash
npm run db:push
npm run db:seed
```

This seeds **Nusantara Studio** with:
- **Digital:** `/pay/sea-fintech-ui-kit` (2.00 RUSD — AES-256-GCM encrypted)
- **Physical:** `/pay/heavyweight-studio-tee` (15.00 RUSD — stock 50, shipping + webhook)

## 5. Launch Production Stack

```bash
docker compose -f deploy/docker-compose.vps.yml up -d --build
```

Verify live node connectivity in `/app/settings` (or `GET /api/fiber/health`) and open `/demo` to test both checkout flows end-to-end.
