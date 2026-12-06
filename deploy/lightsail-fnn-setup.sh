#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/cartly}"
FNN_DIR="${FNN_DIR:-$HOME/cartly-fnn}"
FNN_VERSION="${FNN_VERSION:-v0.10.1}"
FNN_IMAGE="${FNN_IMAGE:-nervos/fiber:${FNN_VERSION}}"
CONFIG_URL="https://raw.githubusercontent.com/nervosnetwork/fiber/${FNN_VERSION}/config/testnet/config.yml"

MERCHANT_CONTAINER="cartly-fnn-merchant"
BUYER_CONTAINER="cartly-fnn-buyer"
MERCHANT_RPC_HOST_PORT="${MERCHANT_RPC_HOST_PORT:-18227}"
MERCHANT_P2P_HOST_PORT="${MERCHANT_P2P_HOST_PORT:-18228}"
BUYER_RPC_HOST_PORT="${BUYER_RPC_HOST_PORT:-18237}"
BUYER_P2P_HOST_PORT="${BUYER_P2P_HOST_PORT:-18238}"

usage() {
  cat <<EOF
Usage: $(basename "$0") [COMMAND]

Commands:
  --init                Download Fiber ${FNN_VERSION}, generate keys, start Merchant + Demo Buyer FNN nodes, wire Cartly .env, and print testnet faucet addresses [default]
  --addresses           Print both nodes' Pudge testnet ckt1... addresses for https://faucet.nervos.org/
  --open-channel [CKB]  Connect Demo Buyer FNN -> Merchant FNN and open a live CKB channel (default: 500 CKB)
  --status              Show container status, node_info, and channel list for both FNN nodes + Cartly health
  --logs [m|b] [N|-f]   Show logs for merchant (m, default) or buyer (b) node
  --restart             Restart both FNN containers
  --down                Stop & remove both FNN containers (preserves keys & channel store in ${FNN_DIR})
  --help, -h            Show this help message
EOF
}

detect_cartly_network() {
  local net
  net="$(sudo docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' cartly-web 2>/dev/null | awk '{print $1}' || true)"
  if [ -z "$net" ]; then
    net="cartly-fiber-net"
    sudo docker network inspect "$net" >/dev/null 2>&1 || sudo docker network create "$net" >/dev/null
  fi
  echo "$net"
}

rpc_call() {
  local port="$1"
  local method="$2"
  local params="${3:-[]}"
  curl -sSf -X POST "http://127.0.0.1:${port}" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"${method}\",\"params\":${params}}"
}

print_node_address() {
  local label="$1"
  local port="$2"
  local info
  info="$(rpc_call "$port" "node_info" "[]" 2>/dev/null || true)"
  if [ -z "$info" ]; then
    echo "  ${label}: OFFLINE (127.0.0.1:${port})"
    return 1
  fi
  python3 - "$label" "$info" << 'PYEOF'
import json, sys

label = sys.argv[1]
data = json.loads(sys.argv[2]).get("result") or {}
pubkey = data.get("pubkey") or data.get("node_id") or "unknown"
version = data.get("version", "unknown")
lock = data.get("default_funding_lock_script") or {}

# CKB 2021 full Bech32m address encoding (HRP="ckt", format=0x00)
CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
BECH32M_CONST = 0x2BC830A3

def polymod(values):
    gen = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]
    chk = 1
    for v in values:
        b = chk >> 25
        chk = ((chk & 0x1FFFFFF) << 5) ^ v
        for i in range(5):
            chk ^= gen[i] if ((b >> i) & 1) else 0
    return chk

def hrp_expand(hrp):
    return [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]

def convertbits(data_bytes, frombits, tobits):
    acc, bits, ret = 0, 0, []
    maxv = (1 << tobits) - 1
    for v in data_bytes:
        acc = (acc << frombits) | v
        bits += frombits
        while bits >= tobits:
            bits -= tobits
            ret.append((acc >> bits) & maxv)
    if bits:
        ret.append((acc << (tobits - bits)) & maxv)
    return ret

def encode_ckb_address(lock_script):
    ch = bytes.fromhex(lock_script["code_hash"].removeprefix("0x"))
    ht_map = {"data": 0, "type": 1, "data1": 2, "data2": 4}
    ht = bytes([ht_map[lock_script["hash_type"].lower()]])
    args = bytes.fromhex(lock_script["args"].removeprefix("0x"))
    payload = b"\x00" + ch + ht + args
    data5 = convertbits(payload, 8, 5)
    hrp = "ckt"
    values = hrp_expand(hrp) + data5 + [0, 0, 0, 0, 0, 0]
    pm = polymod(values) ^ BECH32M_CONST
    checksum = [(pm >> 5 * (5 - i)) & 31 for i in range(6)]
    return hrp + "1" + "".join(CHARSET[d] for d in data5 + checksum)

addr = encode_ckb_address(lock) if lock.get("code_hash") else "unavailable"
print(f"  {label} (v{version})")
print(f"    Pubkey:          {pubkey}")
print(f"    Testnet Address: {addr}")
PYEOF
}

wait_node_rpc() {
  local label="$1"
  local port="$2"
  echo -n "Waiting for ${label} RPC on 127.0.0.1:${port}..."
  for _ in $(seq 1 30); do
    if rpc_call "$port" "node_info" "[]" >/dev/null 2>&1; then
      echo " ready!"
      return 0
    fi
    echo -n "."
    sleep 2
  done
  echo " TIMED OUT!"
  return 1
}

prepare_node_dir() {
  local name="$1"
  local dir="$2"
  local base_cfg="$3"

  mkdir -p "${dir}/ckb"
  if [ ! -f "${dir}/ckb/key" ]; then
    openssl rand -hex 32 > "${dir}/ckb/key"
    chmod 600 "${dir}/ckb/key"
    echo "Generated new CKB testnet private key for ${name}"
  fi

  cp "$base_cfg" "${dir}/config.yml"
  python3 - "${dir}/config.yml" "$name" << 'PYEOF'
import re, sys
path, node_name = sys.argv[1], sys.argv[2]
txt = open(path, "r", encoding="utf-8").read()
# Bind RPC on 0.0.0.0:8227 inside container (host maps strictly to 127.0.0.1:182x7)
txt = re.sub(r'listening_addr:\s*"?127\.0\.0\.1:8227"?', 'listening_addr: "0.0.0.0:8227"', txt)
# Ensure public Pudge testnet CKB RPC is set
txt = re.sub(r'rpc_url:\s*"?https?://[^"\n]*"?', 'rpc_url: "https://testnet.ckbapp.dev/"', txt)
# Set friendly node_name if present
txt = re.sub(r'announced_node_name:\s*"[^"]*"', f'announced_node_name: "{node_name}"', txt)
open(path, "w", encoding="utf-8").write(txt)
PYEOF
}

start_fnn_container() {
  local cname="$1"
  local dir="$2"
  local rpc_port="$3"
  local p2p_port="$4"
  local net="$5"
  local secret="$6"

  sudo docker rm -f "$cname" >/dev/null 2>&1 || true
  sudo docker run -d \
    --name "$cname" \
    --restart unless-stopped \
    --network "$net" \
    -p "127.0.0.1:${rpc_port}:8227" \
    -p "${p2p_port}:8228" \
    -e "FIBER_SECRET_KEY_PASSWORD=${secret}" \
    -e "RUST_LOG=info" \
    -v "${dir}:/fiber" \
    "$FNN_IMAGE" \
    -c /fiber/config.yml -d /fiber >/dev/null
}

cmd_init() {
  mkdir -p "$FNN_DIR"
  if [ ! -f "${FNN_DIR}/.fnn.env" ]; then
    FNN_PASS="$(openssl rand -hex 24)"
    echo "FIBER_SECRET_KEY_PASSWORD=${FNN_PASS}" > "${FNN_DIR}/.fnn.env"
    chmod 600 "${FNN_DIR}/.fnn.env"
  fi
  # shellcheck disable=SC1091
  source "${FNN_DIR}/.fnn.env"

  echo "=== [1/5] Pulling official Fiber image (${FNN_IMAGE}) & testnet config ==="
  sudo docker pull "$FNN_IMAGE"
  curl -sSfL "$CONFIG_URL" -o "${FNN_DIR}/testnet-base.yml"

  echo "=== [2/5] Preparing Merchant & Demo Buyer FNN directories ==="
  prepare_node_dir "Cartly-Merchant-FNN" "${FNN_DIR}/merchant" "${FNN_DIR}/testnet-base.yml"
  prepare_node_dir "Cartly-Demo-Buyer-FNN" "${FNN_DIR}/buyer" "${FNN_DIR}/testnet-base.yml"

  echo "=== [3/5] Starting both FNN containers on Cartly Docker network ==="
  local net
  net="$(detect_cartly_network)"
  echo "Using Docker network: ${net}"
  start_fnn_container "$MERCHANT_CONTAINER" "${FNN_DIR}/merchant" "$MERCHANT_RPC_HOST_PORT" "$MERCHANT_P2P_HOST_PORT" "$net" "$FIBER_SECRET_KEY_PASSWORD"
  start_fnn_container "$BUYER_CONTAINER" "${FNN_DIR}/buyer" "$BUYER_RPC_HOST_PORT" "$BUYER_P2P_HOST_PORT" "$net" "$FIBER_SECRET_KEY_PASSWORD"

  wait_node_rpc "Merchant FNN" "$MERCHANT_RPC_HOST_PORT" || sudo docker logs --tail 30 "$MERCHANT_CONTAINER"
  wait_node_rpc "Demo Buyer FNN" "$BUYER_RPC_HOST_PORT" || sudo docker logs --tail 30 "$BUYER_CONTAINER"

  echo "=== [4/5] Wiring Cartly .env to live FNN containers & restarting cartly-web ==="
  if [ -f "${APP_DIR}/.env" ]; then
    sed -i "s|^MERCHANT_FNN_RPC_URL=.*|MERCHANT_FNN_RPC_URL=http://${MERCHANT_CONTAINER}:8227|" "${APP_DIR}/.env"
    sed -i "s|^DEMO_BUYER_FNN_RPC_URL=.*|DEMO_BUYER_FNN_RPC_URL=http://${BUYER_CONTAINER}:8227|" "${APP_DIR}/.env"
    (cd "$APP_DIR" && sudo docker compose --env-file .env -f deploy/docker-compose.vps.yml up -d cartly-web)
  fi

  echo ""
  echo "=== [5/5] Fund both Pudge Testnet addresses at https://faucet.nervos.org/ ==="
  cmd_addresses
  echo ""
  echo "Next step: claim >= 1,000 CKB for each address at https://faucet.nervos.org/ ,"
  echo "then run:  bash ~/cartly/deploy/lightsail-fnn-setup.sh --open-channel"
}

cmd_addresses() {
  print_node_address "Merchant FNN" "$MERCHANT_RPC_HOST_PORT" || true
  print_node_address "Demo Buyer FNN" "$BUYER_RPC_HOST_PORT" || true
}

cmd_open_channel() {
  local ckb_amount="${1:-500}"
  local shannons_hex
  shannons_hex="$(python3 -c "print(hex(int(${ckb_amount}) * 100_000_000))")"

  echo "=== Reading Merchant FNN pubkey & container IP ==="
  local m_info m_ip m_pubkey m_peer_id
  m_info="$(rpc_call "$MERCHANT_RPC_HOST_PORT" "node_info" "[]")"
  m_ip="$(sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$MERCHANT_CONTAINER")"

  read -r m_pubkey m_peer_id < <(python3 - "$m_info" << 'PYEOF'
import json, sys
res = json.loads(sys.argv[1]).get("result") or {}
pubkey = res.get("pubkey") or res.get("node_id") or ""
peer_id = ""
for a in res.get("addresses") or []:
    if "/p2p/" in a:
        peer_id = a.split("/p2p/")[-1]
        break
print(pubkey, peer_id)
PYEOF
)

  if [ -z "$m_pubkey" ] || [ -z "$m_peer_id" ]; then
    echo "ERROR: Could not read Merchant FNN pubkey/peer_id from node_info: $m_info"
    exit 1
  fi

  local m_addr="/ip4/${m_ip}/tcp/8228/p2p/${m_peer_id}"
  echo "Connecting Demo Buyer FNN -> ${m_addr}..."
  rpc_call "$BUYER_RPC_HOST_PORT" "connect_peer" "[{\"address\":\"${m_addr}\"}]"
  echo ""

  echo "Opening ${ckb_amount} CKB (${shannons_hex} shannons) channel to pubkey ${m_pubkey}..."
  local open_res
  open_res="$(rpc_call "$BUYER_RPC_HOST_PORT" "open_channel" "[{\"pubkey\":\"${m_pubkey}\",\"funding_amount\":\"${shannons_hex}\",\"public\":true}]")"
  echo "$open_res"

  echo ""
  echo "Polling channel status (Pudge confirmation takes ~15-30s)..."
  for i in $(seq 1 20); do
    local chans
    chans="$(rpc_call "$BUYER_RPC_HOST_PORT" "list_channels" "[{\"pubkey\":\"${m_pubkey}\"}]")"
    echo "  [${i}/20] $(echo "$chans" | python3 -c "import sys,json; cs=(json.load(sys.stdin).get('result') or {}).get('channels') or []; print([(c.get('channel_id','')[:12], (c.get('state') or {}).get('state_name')) for c in cs])")"
    if echo "$chans" | grep -qi "CHANNEL_READY\|ChannelReady"; then
      echo ""
      echo "LIVE FIBER CHANNEL READY! Test https://cartly.incepture.dev/api/fiber/health now."
      return 0
    fi
    sleep 3
  done
  echo "Channel is still confirming on Pudge. Check again with: bash ~/cartly/deploy/lightsail-fnn-setup.sh --status"
}

cmd_status() {
  echo "=== FNN Containers ==="
  sudo docker ps -a --filter "name=cartly-fnn-" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
  echo ""
  echo "=== Node Info & Testnet Addresses ==="
  cmd_addresses
  echo ""
  echo "=== Merchant Channels ==="
  rpc_call "$MERCHANT_RPC_HOST_PORT" "list_channels" "[{}]" 2>/dev/null || echo "  Merchant FNN unreachable"
  echo ""
  echo "=== Cartly /api/fiber/health ==="
  curl -sS "http://127.0.0.1:${CARTLY_WEB_PORT:-34180}/api/fiber/health" 2>/dev/null && echo "" || echo "  Cartly web unreachable"
}

cmd_logs() {
  local which="${1:-m}"
  local arg="${2:-60}"
  local cname="$MERCHANT_CONTAINER"
  if [ "$which" = "b" ] || [ "$which" = "buyer" ]; then
    cname="$BUYER_CONTAINER"
  fi
  if [ "$arg" = "-f" ] || [ "$arg" = "--follow" ]; then
    sudo docker logs -f --tail 100 "$cname"
  else
    sudo docker logs --tail "$arg" "$cname"
  fi
}

cmd_restart() {
  sudo docker restart "$MERCHANT_CONTAINER" "$BUYER_CONTAINER"
  wait_node_rpc "Merchant FNN" "$MERCHANT_RPC_HOST_PORT"
  wait_node_rpc "Demo Buyer FNN" "$BUYER_RPC_HOST_PORT"
}

cmd_down() {
  sudo docker rm -f "$MERCHANT_CONTAINER" "$BUYER_CONTAINER" 2>/dev/null || true
  echo "Stopped FNN containers (keys & stores preserved in ${FNN_DIR})."
}

ACTION="${1:---init}"
shift || true

case "$ACTION" in
  --init|init) cmd_init ;;
  --addresses|addresses) cmd_addresses ;;
  --open-channel|open-channel) cmd_open_channel "${1:-500}" ;;
  --status|status) cmd_status ;;
  --logs|logs) cmd_logs "${1:-m}" "${2:-60}" ;;
  --restart|restart) cmd_restart ;;
  --down|down) cmd_down ;;
  --help|-h|help) usage ;;
  *)
    echo "Unknown option: $ACTION" >&2
    usage >&2
    exit 1
    ;;
esac
