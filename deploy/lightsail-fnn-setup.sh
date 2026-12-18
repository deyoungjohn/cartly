#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/cartly}"
FNN_DIR="${FNN_DIR:-$HOME/cartly-fnn}"
FNN_GIT_TAG="${FNN_GIT_TAG:-v0.10.1}"
FNN_IMAGE="${FNN_IMAGE:-nervos/fiber:0.10.1}"
CONFIG_URL="https://raw.githubusercontent.com/nervosnetwork/fiber/${FNN_GIT_TAG}/config/testnet/config.yml"

FNN_NET="cartly-fnn-net"
FNN_SUBNET="172.28.0.0/24"
MERCHANT_IP="172.28.0.11"
BUYER_IP="172.28.0.12"

MERCHANT_CONTAINER="cartly-fnn-merchant"
BUYER_CONTAINER="cartly-fnn-buyer"
MERCHANT_P2P_HOST_PORT="${MERCHANT_P2P_HOST_PORT:-18228}"
BUYER_P2P_HOST_PORT="${BUYER_P2P_HOST_PORT:-18238}"

usage() {
  cat <<EOF
Usage: $(basename "$0") [COMMAND]

Commands:
  --init                Download Fiber (${FNN_IMAGE}), generate keys, start Merchant + Demo Buyer FNN nodes on private subnet ${FNN_SUBNET}, wire Cartly .env, and print testnet faucet addresses [default]
  --addresses           Print both nodes' Pudge testnet ckt1... addresses for https://faucet.nervos.org/
  --open-channel [CKB]  Connect Demo Buyer FNN -> Merchant FNN and open a live CKB channel (default: 500 CKB)
  --open-udt-channel [AMT] [JSON]  Open an xUDT/RUSD Fiber channel using funding_udt_type_script JSON (or FIBER_RUSD_UDT_TYPE_SCRIPT_JSON in .env)
  --setup-stablecoin [MINT] [CHAN] Mint Cartly Pudge testnet xUDT stablecoin (default 10000), whitelist on both FNNs, open Fiber UDT channel (default 5000), and wire .env
  --setup-susd          Whitelist SUSD (Sapa USD) on both FNNs and connect Merchant FNN to the public SUSD Liquidity Hub
  --setup-cusd-faucet   Wire the CUSD issuer key into Cartly .env for the public /faucet endpoint and restart cartly-web
  --status              Show container status, node_info, and channel list for both FNN nodes + Cartly health
  --logs [m|b] [N|-f]   Show logs for merchant (m, default) or buyer (b) node
  --restart             Restart both FNN containers and ensure cartly-web is attached to ${FNN_NET}
  --down                Stop & remove both FNN containers (preserves keys & channel store in ${FNN_DIR})
  --help, -h            Show this help message
EOF
}

ensure_fnn_network() {
  if ! sudo docker network inspect "$FNN_NET" >/dev/null 2>&1; then
    sudo docker network create --driver bridge --subnet "$FNN_SUBNET" "$FNN_NET" >/dev/null
  fi
}

attach_web_to_fnn_net() {
  if sudo docker inspect cartly-web >/dev/null 2>&1; then
    sudo docker network connect "$FNN_NET" cartly-web >/dev/null 2>&1 || true
  fi
}

rpc_call() {
  local ip="$1"
  local method="$2"
  local params="${3:-[]}"
  curl -sSf -X POST "http://${ip}:8227" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"${method}\",\"params\":${params}}"
}

print_node_address() {
  local label="$1"
  local ip="$2"
  local info
  info="$(rpc_call "$ip" "node_info" "[]" 2>/dev/null || true)"
  if [ -z "$info" ]; then
    echo "  ${label}: OFFLINE (${ip}:8227)"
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
  local ip="$2"
  echo -n "Waiting for ${label} RPC on ${ip}:8227..."
  for _ in $(seq 1 30); do
    if rpc_call "$ip" "node_info" "[]" >/dev/null 2>&1; then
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
  local private_ip="$4"

  mkdir -p "${dir}/ckb"
  if [ ! -f "${dir}/ckb/key" ]; then
    openssl rand -hex 32 > "${dir}/ckb/key"
    chmod 600 "${dir}/ckb/key"
    echo "Generated new CKB testnet private key for ${name}"
  fi

  cp "$base_cfg" "${dir}/config.yml"
  python3 - "${dir}/config.yml" "$name" "$private_ip" << 'PYEOF'
import re, sys
path, node_name, private_ip = sys.argv[1], sys.argv[2], sys.argv[3]
txt = open(path, "r", encoding="utf-8").read()
# Bind RPC strictly to the container's RFC1918 private IP (passes fnn v0.10+ private-interface guard without biscuit key)
txt = re.sub(r'listening_addr:\s*"?127\.0\.0\.1:8227"?', f'listening_addr: "{private_ip}:8227"', txt)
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
  local private_ip="$3"
  local p2p_port="$4"
  local env_file="$5"

  sudo docker rm -f "$cname" >/dev/null 2>&1 || true
  sudo docker run -d \
    --name "$cname" \
    --restart unless-stopped \
    --network "$FNN_NET" \
    --ip "$private_ip" \
    -p "${p2p_port}:8228" \
    --env-file "$env_file" \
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

  echo "=== [2/5] Preparing Merchant (${MERCHANT_IP}) & Demo Buyer (${BUYER_IP}) FNN directories ==="
  ensure_fnn_network
  prepare_node_dir "Cartly-Merchant-FNN" "${FNN_DIR}/merchant" "${FNN_DIR}/testnet-base.yml" "$MERCHANT_IP"
  prepare_node_dir "Cartly-Demo-Buyer-FNN" "${FNN_DIR}/buyer" "${FNN_DIR}/testnet-base.yml" "$BUYER_IP"

  echo "=== [3/5] Starting both FNN containers on private Docker subnet ${FNN_SUBNET} ==="
  start_fnn_container "$MERCHANT_CONTAINER" "${FNN_DIR}/merchant" "$MERCHANT_IP" "$MERCHANT_P2P_HOST_PORT" "${FNN_DIR}/.fnn.env"
  start_fnn_container "$BUYER_CONTAINER" "${FNN_DIR}/buyer" "$BUYER_IP" "$BUYER_P2P_HOST_PORT" "${FNN_DIR}/.fnn.env"

  wait_node_rpc "Merchant FNN" "$MERCHANT_IP" || sudo docker logs --tail 30 "$MERCHANT_CONTAINER"
  wait_node_rpc "Demo Buyer FNN" "$BUYER_IP" || sudo docker logs --tail 30 "$BUYER_CONTAINER"

  echo "=== [4/5] Wiring Cartly .env to live FNN containers & restarting web service ==="
  if [ -f "${APP_DIR}/.env" ]; then
    sed -i "s|^MERCHANT_FNN_RPC_URL=.*|MERCHANT_FNN_RPC_URL=http://${MERCHANT_IP}:8227|" "${APP_DIR}/.env"
    sed -i "s|^DEMO_BUYER_FNN_RPC_URL=.*|DEMO_BUYER_FNN_RPC_URL=http://${BUYER_IP}:8227|" "${APP_DIR}/.env"
    (cd "$APP_DIR" && sudo docker compose --env-file .env -f deploy/docker-compose.vps.yml up -d web)
  fi
  attach_web_to_fnn_net

  echo ""
  echo "=== [5/5] Fund both Pudge Testnet addresses at https://faucet.nervos.org/ ==="
  cmd_addresses
  echo ""
  echo "Next step: claim >= 1,000 CKB for each address at https://faucet.nervos.org/ ,"
  echo "then run:  bash ~/cartly/deploy/lightsail-fnn-setup.sh --open-channel"
}

cmd_addresses() {
  print_node_address "Merchant FNN" "$MERCHANT_IP" || true
  print_node_address "Demo Buyer FNN" "$BUYER_IP" || true
}

cmd_open_channel() {
  local ckb_amount="${1:-500}"
  local shannons_hex
  shannons_hex="$(python3 -c 'import sys; print(hex(int(sys.argv[1]) * 100_000_000))' "$ckb_amount")"

  echo "=== Reading Merchant FNN pubkey & peer_id ==="
  local m_info m_pubkey m_peer_id
  m_info="$(rpc_call "$MERCHANT_IP" "node_info" "[]")"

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

  local m_addr="/ip4/${MERCHANT_IP}/tcp/8228/p2p/${m_peer_id}"
  echo "Connecting Demo Buyer FNN -> ${m_addr}..."
  rpc_call "$BUYER_IP" "connect_peer" "[{\"address\":\"${m_addr}\"}]"
  echo ""

  echo "Opening ${ckb_amount} CKB (${shannons_hex} shannons) channel to pubkey ${m_pubkey}..."
  local open_res
  open_res="$(rpc_call "$BUYER_IP" "open_channel" "[{\"pubkey\":\"${m_pubkey}\",\"funding_amount\":\"${shannons_hex}\",\"public\":true}]")"
  echo "$open_res"

  echo ""
  echo "Polling channel status (Pudge confirmation takes ~15-30s)..."
  for i in $(seq 1 20); do
    local chans
    chans="$(rpc_call "$BUYER_IP" "list_channels" "[{\"pubkey\":\"${m_pubkey}\"}]")"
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


cmd_open_udt_channel() {
  local udt_amount="${1:-100}"
  local udt_json="${2:-}"

  if [ -z "$udt_json" ] && [ -f "${APP_DIR}/.env" ]; then
    udt_json="$(grep -E '^FIBER_RUSD_UDT_TYPE_SCRIPT_JSON=' "${APP_DIR}/.env" | head -n1 | cut -d= -f2- | sed -e "s/^'//" -e "s/'$//" -e 's/^"//' -e 's/"$//')"
  fi

  if [ -z "$udt_json" ]; then
    echo "ERROR: Provide UDT type_script JSON as arg 2 or set FIBER_RUSD_UDT_TYPE_SCRIPT_JSON in ${APP_DIR}/.env"
    echo 'Example: bash ~/cartly/deploy/lightsail-fnn-setup.sh --open-udt-channel 100 '''{"code_hash":"0x...","hash_type":"type","args":"0x..."}''''
    exit 1
  fi

  local base_units_hex
  base_units_hex="$(python3 -c 'import sys; print(hex(int(sys.argv[1]) * 100_000_000))' "$udt_amount")"

  echo "=== Reading Merchant FNN pubkey & peer_id ==="
  local m_info m_pubkey m_peer_id
  m_info="$(rpc_call "$MERCHANT_IP" "node_info" "[]")"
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

  if [ -z "$m_pubkey" ]; then
    echo "ERROR: Could not read Merchant FNN pubkey from node_info: $m_info"
    exit 1
  fi

  if [ -n "$m_peer_id" ]; then
    local m_addr="/ip4/${MERCHANT_IP}/tcp/8228/p2p/${m_peer_id}"
    echo "Connecting Demo Buyer FNN -> ${m_addr}..."
    rpc_call "$BUYER_IP" "connect_peer" "[{\"address\":\"${m_addr}\"}]" >/dev/null || true
  else
    echo "Merchant FNN addresses[] empty right after restart; using existing peer connection for pubkey ${m_pubkey}..."
  fi

  local payload
  payload="$(python3 - "$m_pubkey" "$base_units_hex" "$udt_json" << 'PYEOF'
import json, sys
pubkey, amount_hex, udt_raw = sys.argv[1], sys.argv[2], sys.argv[3]
udt_script = json.loads(udt_raw)
for k in ("code_hash", "hash_type", "args"):
    if k not in udt_script:
        raise SystemExit(f"UDT JSON missing required key: {k}")
print(json.dumps([{
    "pubkey": pubkey,
    "funding_amount": amount_hex,
    "funding_udt_type_script": udt_script,
    "public": True,
}]))
PYEOF
)"

  echo "Opening ${udt_amount} RUSD/xUDT (${base_units_hex} base units) channel to pubkey ${m_pubkey}..."
  rpc_call "$BUYER_IP" "open_channel" "$payload"
  echo ""

  if [ -f "${APP_DIR}/.env" ]; then
    python3 - "${APP_DIR}/.env" "$udt_json" << 'PYEOF'
import sys
env_path, udt_json = sys.argv[1], sys.argv[2]
lines = open(env_path, "r", encoding="utf-8").read().splitlines()
updated = False
for i, line in enumerate(lines):
    if line.startswith("FIBER_RUSD_UDT_TYPE_SCRIPT_JSON="):
        lines[i] = f"FIBER_RUSD_UDT_TYPE_SCRIPT_JSON='{udt_json}'"
        updated = True
        break
if not updated:
    lines.append(f"FIBER_RUSD_UDT_TYPE_SCRIPT_JSON='{udt_json}'")
open(env_path, "w", encoding="utf-8").write("\n".join(lines) + "\n")
PYEOF
    echo "Updated FIBER_RUSD_UDT_TYPE_SCRIPT_JSON in ${APP_DIR}/.env. Restarting web container..."
    (cd "$APP_DIR" && sudo docker compose --env-file .env -f deploy/docker-compose.vps.yml up -d web)
    attach_web_to_fnn_net
  fi
}


whitelist_udt_in_config() {
  local cfg_path="$1"
  local udt_name="$2"
  local code_hash="$3"
  local hash_type="$4"
  local args="$5"
  local dep_code_hash="$6"
  local dep_hash_type="$7"
  local dep_args="$8"

  python3 - "$cfg_path" "$udt_name" "$code_hash" "$hash_type" "$args" "$dep_code_hash" "$dep_hash_type" "$dep_args" << 'PYEOF'
import sys

cfg_path, udt_name, code_hash, hash_type, args, dep_ch, dep_ht, dep_args = sys.argv[1:9]
txt = open(cfg_path, "r", encoding="utf-8").read()

if args.lower() in txt.lower():
    print(f"  {cfg_path}: xUDT {args[:14]}... already in udt_whitelist")
    sys.exit(0)

entry = "\n".join([
    f"    - name: {udt_name}",
    "      script:",
    f"        code_hash: {code_hash}",
    f"        hash_type: {hash_type}",
    f"        args: {args}",
    "      cell_deps:",
    "        - type_id:",
    f"            code_hash: {dep_ch}",
    f"            hash_type: {dep_ht}",
    f"            args: {dep_args}",
    "      auto_accept_amount: 0",
]) + "\n"

marker = "  udt_whitelist:\n"
if marker in txt:
    txt = txt.replace(marker, marker + entry, 1)
else:
    raise SystemExit(f"Could not find '  udt_whitelist:' in {cfg_path}")

open(cfg_path, "w", encoding="utf-8").write(txt)
print(f"  {cfg_path}: added {udt_name} ({args[:14]}...) to udt_whitelist")
PYEOF
}

cmd_setup_stablecoin() {
  local mint_amount="${1:-10000}"
  local chan_amount="${2:-5000}"
  local buyer_key_file="${FNN_DIR}/buyer/ckb/key"

  if [ ! -f "$buyer_key_file" ]; then
    echo "ERROR: Buyer FNN key not found at ${buyer_key_file}. Run --init first." >&2
    exit 1
  fi

  if [ ! -f "${FNN_DIR}/.fnn.env" ]; then
    echo "ERROR: ${FNN_DIR}/.fnn.env not found (needed for FIBER_SECRET_KEY_PASSWORD)." >&2
    exit 1
  fi
  # shellcheck disable=SC1091
  source "${FNN_DIR}/.fnn.env"

  local buyer_key_b64
  buyer_key_b64="$(base64 -w0 "$buyer_key_file" 2>/dev/null || base64 "$buyer_key_file" | tr -d '\n')"

  echo "=== [1/4] Issuing Pudge testnet CUSD xUDT stablecoin (${mint_amount} CUSD, 8 decimals) via CCC ==="
  local tmp_issue_env
  tmp_issue_env="$(mktemp)"
  chmod 600 "$tmp_issue_env"
  printf 'ISSUER_KEY_B64=%s\nFIBER_SECRET_KEY_PASSWORD=%s\n' "$buyer_key_b64" "$FIBER_SECRET_KEY_PASSWORD" > "$tmp_issue_env"
  local issue_json
  issue_json="$(sudo docker exec --env-file "$tmp_issue_env" cartly-web npx tsx scripts/issue-testnet-xudt.ts --amount "$mint_amount" --json | tail -n 1)"
  rm -f "$tmp_issue_env"
  echo "Issuance result: ${issue_json}"

  local udt_json code_hash hash_type args dep_ch dep_ht dep_args
  read -r udt_json code_hash hash_type args dep_ch dep_ht dep_args < <(python3 - "$issue_json" << 'PYEOF'
import json, sys
data = json.loads(sys.argv[1])
s = data["udtTypeScript"]
d = data.get("cellDepTypeId") or {
    "code_hash": "0x00000000000000000000000000000000000000000000000000545950455f4944",
    "hash_type": "type",
    "args": "0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae",
}
print(
    json.dumps(s, separators=(",", ":")),
    s["code_hash"],
    s["hash_type"],
    s["args"],
    d["code_hash"],
    d["hash_type"],
    d["args"],
)
PYEOF
)

  echo ""
  echo "=== [2/4] Adding CUSD xUDT to both FNN nodes' udt_whitelist & restarting FNNs ==="
  whitelist_udt_in_config "${FNN_DIR}/merchant/config.yml" "CUSD" "$code_hash" "$hash_type" "$args" "$dep_ch" "$dep_ht" "$dep_args"
  whitelist_udt_in_config "${FNN_DIR}/buyer/config.yml" "CUSD" "$code_hash" "$hash_type" "$args" "$dep_ch" "$dep_ht" "$dep_args"
  cmd_restart

  echo ""
  echo "=== [3/4] Opening ${chan_amount} CUSD xUDT Fiber channel (Buyer FNN -> Merchant FNN) ==="
  cmd_open_udt_channel "$chan_amount" "$udt_json"

  echo ""
  echo "=== [4/4] Polling for UDT CHANNEL_READY (Pudge confirmation takes ~15-30s) ==="
  for i in $(seq 1 20); do
    local chans
    chans="$(rpc_call "$MERCHANT_IP" "list_channels" "[{}]")"
    local summary
    summary="$(echo "$chans" | python3 -c "import sys,json; cs=(json.load(sys.stdin).get('result') or {}).get('channels') or []; print([(c.get('channel_id','')[:10], 'UDT' if c.get('funding_udt_type_script') else 'CKB', (c.get('state') or {}).get('state_name')) for c in cs])")"
    echo "  [${i}/20] ${summary}"
    if echo "$summary" | grep -q "'UDT'.*CHANNEL_READY\|'UDT'.*ChannelReady"; then
      echo ""
      echo "LIVE xUDT STABLECOIN FIBER CHANNEL READY!"
      curl -sS "http://127.0.0.1:${CARTLY_WEB_PORT:-34180}/api/fiber/health" && echo ""
      return 0
    fi
    sleep 3
  done
  echo "UDT channel is still confirming on Pudge. Check status with: bash ~/cartly/deploy/lightsail-fnn-setup.sh --status"
}

cmd_setup_susd() {
  local susd_code_hash="0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb"
  local susd_hash_type="type"
  local susd_args="0x6ff0537e5c2510e58ecf8c82766d42e8ff281c993a90189b85178ba6ee19cdc000000000"
  local dep_ch="0x00000000000000000000000000000000000000000000000000545950455f4944"
  local dep_ht="type"
  local dep_args="0x44ec8b96663e06cc94c8c468a4d46d7d9af69eaf418f6390c9f11bb763dda0ae"
  local susd_hub_addr="/ip4/143.198.77.158/tcp/8228/p2p/QmNb3v9r2ewLpb5LQM2eQz57gR2CZrKgy12SWg3XroEon1"

  echo "=== [1/3] Whitelisting Sapa USD (SUSD) xUDT in Merchant & Buyer FNN configs ==="
  whitelist_udt_in_config "${FNN_DIR}/merchant/config.yml" "SUSD" "$susd_code_hash" "$susd_hash_type" "$susd_args" "$dep_ch" "$dep_ht" "$dep_args"
  whitelist_udt_in_config "${FNN_DIR}/buyer/config.yml" "SUSD" "$susd_code_hash" "$susd_hash_type" "$susd_args" "$dep_ch" "$dep_ht" "$dep_args"
  cmd_restart

  echo ""
  echo "=== [2/3] Connecting Merchant & Buyer FNNs to Public SUSD Fiber Hub ==="
  rpc_call "$MERCHANT_IP" "connect_peer" "[{\"address\":\"${susd_hub_addr}\",\"save\":true}]" >/dev/null || true
  rpc_call "$BUYER_IP" "connect_peer" "[{\"address\":\"${susd_hub_addr}\",\"save\":true}]" >/dev/null || true
  echo "Connected peers to SUSD Hub: ${susd_hub_addr}"

  echo ""
  echo "=== [3/3] Next step: Claim 500 SUSD & Open Inbound Channel ==="
  cmd_addresses
  echo ""
  echo "  1. L1 Faucet (500 SUSD + CKB cell capacity): https://susd.truthixify.dev/"
  echo "  2. Inbound 500 SUSD Fiber Channel Hub:       https://susd.truthixify.dev/hub"
  echo "  3. Or open a local Buyer -> Merchant SUSD channel once funded:"
  echo "     bash ~/cartly/deploy/lightsail-fnn-setup.sh --open-udt-channel 250 '{\"code_hash\":\"${susd_code_hash}\",\"hash_type\":\"type\",\"args\":\"${susd_args}\"}'"
}

cmd_setup_cusd_faucet() {
  local key_file="${FNN_DIR}/buyer/ckb/key"
  local fnn_env="${FNN_DIR}/.fnn.env"
  local app_env="${APP_DIR}/.env"

  if [ ! -f "$key_file" ]; then
    echo "ERROR: CUSD issuer key not found at ${key_file}. Run --init first." >&2
    exit 1
  fi
  if [ ! -f "$fnn_env" ]; then
    echo "ERROR: Fiber env file not found at ${fnn_env}. Run --init first." >&2
    exit 1
  fi
  if [ ! -f "$app_env" ]; then
    echo "ERROR: Cartly app env file not found at ${app_env}." >&2
    exit 1
  fi

  # shellcheck disable=SC1090
  source "$fnn_env"
  if [ -z "${FIBER_SECRET_KEY_PASSWORD:-}" ]; then
    echo "ERROR: FIBER_SECRET_KEY_PASSWORD is empty in ${fnn_env}." >&2
    exit 1
  fi

  local key_b64
  key_b64="$(base64 -w 0 "$key_file" 2>/dev/null || base64 "$key_file" | tr -d '\n')"

  echo "=== [1/3] Writing CUSD_FAUCET_KEY_B64 & FIBER_SECRET_KEY_PASSWORD to ${app_env} ==="
  FNN_KEY_B64="$key_b64" FNN_SECRET_PASS="$FIBER_SECRET_KEY_PASSWORD" python3 - "$app_env" << 'PYEOF'
import os, sys
from pathlib import Path

env_path = Path(sys.argv[1])
key_b64 = os.environ["FNN_KEY_B64"]
password = os.environ["FNN_SECRET_PASS"]

lines = env_path.read_text().splitlines()
updates = {
    "CUSD_FAUCET_KEY_B64": key_b64,
    "FIBER_SECRET_KEY_PASSWORD": password,
}
seen = set()
out = []
for line in lines:
    stripped = line.strip()
    matched = False
    for k, v in updates.items():
        if stripped.startswith(f"{k}="):
            out.append(f"{k}={v}")
            seen.add(k)
            matched = True
            break
    if not matched:
        out.append(line)
for k, v in updates.items():
    if k not in seen:
        out.append(f"{k}={v}")
env_path.write_text("\n".join(out) + "\n")
PYEOF

  echo "=== [2/3] Recreating cartly-web container with CUSD faucet credentials ==="
  (
    cd "$APP_DIR"
    sudo docker compose --env-file .env -f deploy/docker-compose.vps.yml up -d --force-recreate web
  )
  attach_web_to_fnn_net

  echo "=== [3/3] Verifying /api/faucet/cusd ==="
  sleep 4
  curl -sS "http://127.0.0.1:${CARTLY_WEB_PORT:-34180}/api/faucet/cusd" && echo ""
}

cmd_status() {
  echo "=== FNN Containers ==="
  sudo docker ps -a --filter "name=cartly-fnn-" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
  echo ""
  echo "=== Node Info & Testnet Addresses ==="
  cmd_addresses
  echo ""
  echo "=== Merchant Channels ==="
  rpc_call "$MERCHANT_IP" "list_channels" "[{}]" 2>/dev/null || echo "  Merchant FNN unreachable"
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
  attach_web_to_fnn_net
  wait_node_rpc "Merchant FNN" "$MERCHANT_IP"
  wait_node_rpc "Demo Buyer FNN" "$BUYER_IP"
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
  --open-udt-channel|open-udt-channel) cmd_open_udt_channel "${1:-100}" "${2:-}" ;;
  --setup-stablecoin|setup-stablecoin) cmd_setup_stablecoin "${1:-10000}" "${2:-5000}" ;;
  --setup-susd|setup-susd) cmd_setup_susd ;;
  --setup-cusd-faucet|setup-cusd-faucet) cmd_setup_cusd_faucet ;;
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
