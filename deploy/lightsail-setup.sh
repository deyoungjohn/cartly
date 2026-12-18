#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/cartly}"
REPO_URL="${REPO_URL:-https://github.com/deyoungjohn/cartly.git}"
CARTLY_WEB_PORT="${CARTLY_WEB_PORT:-34180}"
CARTLY_DOMAIN="${CARTLY_DOMAIN:-cartly.incepture.dev}"
PUBLIC_URL="${PUBLIC_URL:-https://${CARTLY_DOMAIN}}"
COMPOSE_FILE="deploy/docker-compose.vps.yml"

usage() {
  cat <<EOF
Usage: $(basename "$0") [COMMAND]

Commands:
  --install         Full first-time setup (swap, Docker, clone/pull, .env, build, start, seed) [default]
  --update          Pull latest main, rebuild & restart cartly-web, and verify health
  --restart         Restart cartly-web and cartly-postgres without rebuilding
  --status          Show container status, Caddy status, memory/swap, and live health check
  --logs [N|-f]     Show last N lines of cartly-web logs (default: 80) or follow with -f
  --seed            Run POST /api/demo/seed against the running app
  --down            Stop Cartly containers (preserves PostgreSQL & encrypted blob volumes)
  --help, -h        Show this help message

Environment overrides:
  APP_DIR           Install directory (default: \$HOME/cartly)
  CARTLY_WEB_PORT   Host port bound to cartly-web (default: 34180)
  CARTLY_DOMAIN     Public domain (default: cartly.incepture.dev)
EOF
}

compose() {
  cd "$APP_DIR"
  sudo docker compose --env-file .env -f "$COMPOSE_FILE" "$@"
}

wait_healthy() {
  echo "Waiting for Cartly web on 127.0.0.1:${CARTLY_WEB_PORT}..."
  local ready=0
  for _ in $(seq 1 45); do
    if curl -sf "http://127.0.0.1:${CARTLY_WEB_PORT}/api/fiber/health" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 2
  done

  if [ "$ready" -ne 1 ]; then
    echo "ERROR: Cartly web did not become healthy on 127.0.0.1:${CARTLY_WEB_PORT}. Last container logs:"
    sudo docker logs --tail 40 cartly-web || true
    exit 1
  fi
  echo "Cartly web is healthy on 127.0.0.1:${CARTLY_WEB_PORT}."
}

cmd_seed() {
  echo "Seeding Live Demo Store (1 DIGITAL + 1 PHYSICAL product)..."
  curl -sSf -X POST "http://127.0.0.1:${CARTLY_WEB_PORT}/api/demo/seed" && echo ""
}

cmd_status() {
  echo "=== Cartly Containers ==="
  sudo docker ps -a --filter "name=cartly-" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
  echo ""
  echo "=== Caddy Reverse Proxy ==="
  systemctl is-active caddy 2>/dev/null && echo "caddy.service: active" || echo "caddy.service: inactive"
  echo ""
  echo "=== Health Check ==="
  echo -n "Local (127.0.0.1:${CARTLY_WEB_PORT}): "
  curl -sSf "http://127.0.0.1:${CARTLY_WEB_PORT}/api/fiber/health" 2>/dev/null && echo "" || echo "UNREACHABLE"
  echo -n "Public (${PUBLIC_URL}): "
  curl -sSf "${PUBLIC_URL}/api/fiber/health" 2>/dev/null && echo "" || echo "UNREACHABLE"
  echo ""
  echo "=== Memory & Swap ==="
  free -h
}

cmd_restart() {
  echo "=== Restarting Cartly containers ==="
  compose restart
  sudo docker network inspect cartly-fnn-net >/dev/null 2>&1 && sudo docker network connect cartly-fnn-net cartly-web >/dev/null 2>&1 || true
  wait_healthy
}

cmd_down() {
  echo "=== Stopping Cartly containers (volumes preserved) ==="
  compose down
}

cmd_logs() {
  local arg="${1:-80}"
  if [ "$arg" = "-f" ] || [ "$arg" = "--follow" ]; then
    sudo docker logs -f --tail 100 cartly-web
  else
    sudo docker logs --tail "$arg" cartly-web
  fi
}

cmd_update() {
  echo "=== [1/3] Pulling latest Cartly main ==="
  git -C "$APP_DIR" fetch origin main
  git -C "$APP_DIR" checkout main
  git -C "$APP_DIR" pull --ff-only origin main

  # Auto-sync merchant L1 treasury key from ~/cartly-fnn/merchant/ckb/key if present
  local merchant_key_file="${FNN_DIR:-$HOME/cartly-fnn}/merchant/ckb/key"
  if [ -f "$merchant_key_file" ] && [ -f "${APP_DIR}/.env" ] && ! grep -q '^MERCHANT_L1_KEY_B64=.' "${APP_DIR}/.env"; then
    local merchant_key_b64
    merchant_key_b64="$(base64 -w 0 "$merchant_key_file" 2>/dev/null || base64 "$merchant_key_file" | tr -d '\n')"
    if grep -q '^MERCHANT_L1_KEY_B64=' "${APP_DIR}/.env"; then
      sed -i "s|^MERCHANT_L1_KEY_B64=.*|MERCHANT_L1_KEY_B64=${merchant_key_b64}|" "${APP_DIR}/.env"
    else
      echo "MERCHANT_L1_KEY_B64=${merchant_key_b64}" >> "${APP_DIR}/.env"
    fi
    echo "Synced MERCHANT_L1_KEY_B64 from ${merchant_key_file} into ${APP_DIR}/.env"
  fi

  echo "=== [2/3] Rebuilding & restarting Cartly ==="
  compose up -d --build

  echo "=== [3/3] Verifying health ==="
  sudo docker network inspect cartly-fnn-net >/dev/null 2>&1 && sudo docker network connect cartly-fnn-net cartly-web >/dev/null 2>&1 || true
  wait_healthy
  echo "Updated Cartly successfully! (${PUBLIC_URL})"
}

cmd_install() {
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

  echo "=== [4/5] Writing/updating .env (${PUBLIC_URL} on internal port ${CARTLY_WEB_PORT}) ==="
  if [ ! -f .env ]; then
    MASTER_KEY="$(openssl rand -hex 32)"
    PG_PASS="$(openssl rand -hex 24)"
    umask 077
    cat > .env <<EOF
CARTLY_WEB_PORT=${CARTLY_WEB_PORT}
POSTGRES_USER=postgres
POSTGRES_PASSWORD=${PG_PASS}
POSTGRES_DB=cartly
CARTLY_MASTER_KEY=${MASTER_KEY}
NEXT_PUBLIC_APP_URL=${PUBLIC_URL}
MERCHANT_FNN_RPC_URL=http://host.docker.internal:18227
DEMO_BUYER_FNN_RPC_URL=http://host.docker.internal:18237
FIBER_CURRENCY=Fibt
FIBER_RUSD_UDT_TYPE_SCRIPT_JSON=
RESEND_API_KEY=
EMAIL_FROM="Cartly <receipts@cartly.incepture.dev>"
EOF
    chmod 600 .env
    echo "Created .env (Domain: ${PUBLIC_URL}, Web port: ${CARTLY_WEB_PORT}, Merchant FNN: 18227, Demo Buyer FNN: 18237)"
  else
    if grep -q '^NEXT_PUBLIC_APP_URL=' .env; then
      sed -i "s|^NEXT_PUBLIC_APP_URL=.*|NEXT_PUBLIC_APP_URL=${PUBLIC_URL}|" .env
    else
      echo "NEXT_PUBLIC_APP_URL=${PUBLIC_URL}" >> .env
    fi
    echo "Updated NEXT_PUBLIC_APP_URL=${PUBLIC_URL} in existing .env"
  fi

  echo "=== [5/5] Building & starting Cartly + PostgreSQL ==="
  compose up -d --build
  sudo docker network inspect cartly-fnn-net >/dev/null 2>&1 && sudo docker network connect cartly-fnn-net cartly-web >/dev/null 2>&1 || true
  wait_healthy
  cmd_seed

  echo ""
  echo "Cartly is live on 127.0.0.1:${CARTLY_WEB_PORT} (configured for ${PUBLIC_URL})!"
  echo "  Landing:   ${PUBLIC_URL}/"
  echo "  Demo:      ${PUBLIC_URL}/demo"
  echo "  Dashboard: ${PUBLIC_URL}/app/overview"
  echo "  Settings:  ${PUBLIC_URL}/app/settings"
}

ACTION="${1:---install}"
shift || true

case "$ACTION" in
  --install|install)
    cmd_install
    ;;
  --update|update)
    cmd_update
    ;;
  --restart|restart)
    cmd_restart
    ;;
  --status|status)
    cmd_status
    ;;
  --logs|logs)
    cmd_logs "${1:-80}"
    ;;
  --seed|seed)
    cmd_seed
    ;;
  --down|down|stop)
    cmd_down
    ;;
  --help|-h|help)
    usage
    ;;
  *)
    echo "Unknown option: $ACTION" >&2
    echo "" >&2
    usage >&2
    exit 1
    ;;
esac
