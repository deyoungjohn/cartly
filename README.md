# Cartly

Hosted checkout and merchant storefront web application.

## Local Development

```bash
cp .env.example .env
docker compose up -d
npm install
npm run db:generate
npm run dev
```

## Checks

```bash
npm run db:validate
npm run typecheck
npm run build
npm test
```
