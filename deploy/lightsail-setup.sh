#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/cartly}"
REPO_URL="${REPO_URL:-https://github.com/deyoungjohn/cartly.git}"
PUBLIC_URL="${PUBLIC_URL:-http://$(curl -sSf https://checkip.amazonaws.com 2>/dev/null || echo localhost):3000}"

echo "=== [1/5] Ensuring 2GB swap for 4GB Lightsail build headroom ==="
if ! swapon --show | grep -q '/swapfile'; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "=== [2/5] Checking Docker & Compose ==="
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER" || true
fi

echo "=== [3/5] Cloning / updating Cartly repo ==="
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch origin main
  git -C "$APP_DIR" checkout main
  git -C "$APP_DIR" pull --ff-only origin main
else
  git clone "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"

echo "=== [4/5] Writing .env if missing ==="
if [ ! -f .env ]; then
  MASTER_KEY="$(openssl rand -hex 32)"
  cat > .env <<EOF
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_DB=cartly
CARTLY_MASTER_KEY=${MASTER_KEY}
NEXT_PUBLIC_APP_URL=${PUBLIC_URL}
MERCHANT_FNN_RPC_URL=http://host.docker.internal:8227
DEMO_BUYER_FNN_RPC_URL=http://host.docker.internal:8237
FIBER_CURRENCY=Fibt
FIBER_RUSD_UDT_TYPE_SCRIPT_JSON=
EOF
  echo "Created .env with NEXT_PUBLIC_APP_URL=${PUBLIC_URL}"
fi

echo "=== [5/5] Building & starting Cartly + PostgreSQL ==="
sudo docker compose --env-file .env -f deploy/docker-compose.vps.yml up -d --build

echo "Waiting for Cartly web to boot..."
for i in $(seq 1 30); do
  if curl -sf http://127.0.0.1:3000/api/fiber/health >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo "Seeding Live Demo Store (1 DIGITAL + 1 PHYSICAL product)..."
curl -sSf -X POST http://127.0.0.1:3000/api/demo/seed && echo ""

echo ""
echo "Cartly is live!"
echo "  Landing:   ${PUBLIC_URL}/"
echo "  Demo:      ${PUBLIC_URL}/demo"
echo "  Dashboard: ${PUBLIC_URL}/app/overview"
echo "  Settings:  ${PUBLIC_URL}/app/settings"
