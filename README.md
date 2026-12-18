# Cartly

Zero-knowledge digital commerce platform on Nervos Fiber Network.

Live app: [cartly.incepture.dev](https://cartly.incepture.dev) | Docs: [cartly.incepture.dev/docs](https://cartly.incepture.dev/docs)

## One-Command Local Setup

Requires Node.js 20+, Docker, and OpenSSL:

```bash
bash scripts/local-setup.sh
```

The setup script automatically generates all cryptographic secrets (`CARTLY_MASTER_KEY`, `POSTGRES_PASSWORD`, `CARTLY_HEALTH_SECRET`) via `openssl rand`, writes `.env`, starts PostgreSQL via Docker Compose, installs dependencies, pushes the Prisma schema, seeds the demo store, and launches the app on `http://localhost:3000`.

It prompts for only one optional value — a `RESEND_API_KEY` for live transactional emails. Press Enter to skip; Cartly logs emails cleanly in Preview mode when unset.

## Useful Routes

- Landing page: `http://localhost:3000/`
- Live Demo Store: `http://localhost:3000/demo`
- Documentation: `http://localhost:3000/docs`
- Merchant Dashboard: `http://localhost:3000/app/overview`

## Checks

```bash
npm run db:validate
npm run typecheck
npm run build
npm test
```
