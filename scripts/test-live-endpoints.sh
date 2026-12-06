#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-https://cartly.incepture.dev}"
TEST_EMAIL="${2:-}"
COOKIE_JAR="$(mktemp)"
trap 'rm -f "$COOKIE_JAR"' EXIT

if [ -z "$TEST_EMAIL" ]; then
  echo "Usage: bash scripts/test-live-endpoints.sh <BASE_URL> <YOUR_REAL_EMAIL>"
  echo "Example: bash scripts/test-live-endpoints.sh https://cartly.incepture.dev you@example.com"
  exit 1
fi

PASS=0
FAIL=0
check() {
  local label="$1"
  local cond="$2"
  if eval "$cond"; then
    echo "  [PASS] $label"
    PASS=$((PASS + 1))
  else
    echo "  [FAIL] $label"
    FAIL=$((FAIL + 1))
  fi
}

RAND="$(date +%s)"
TEST_WALLET="0x$(openssl rand -hex 20)"
EMAIL_USER="${TEST_EMAIL%@*}"
EMAIL_DOMAIN="${TEST_EMAIL#*@}"
MERCHANT_EMAIL="${EMAIL_USER}+cartly${RAND}@${EMAIL_DOMAIN}"

echo "=== Cartly Full Live Endpoint + Resend Email E2E Suite ==="
echo "Target:         $BASE_URL"
echo "Merchant email: $MERCHANT_EMAIL (plus-addressed to $TEST_EMAIL)"
echo "Buyer email:    $TEST_EMAIL"
echo ""

echo "1. GET /api/fiber/health"
HEALTH="$(curl -sS "$BASE_URL/api/fiber/health")"
check "Fiber health returns JSON" 'echo "$HEALTH" | grep -q "merchantNode"'

echo "2. POST /api/auth/signup (triggers Welcome email via Resend)"
SIGNUP="$(curl -sS -c "$COOKIE_JAR" -X POST "$BASE_URL/api/auth/signup" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"E2E Test Store ${RAND}\",\"email\":\"${MERCHANT_EMAIL}\",\"password\":\"CartlyTest123!\"}")"
check "Signup authenticated=true" 'echo "$SIGNUP" | grep -q "\"authenticated\":true"'

echo "3. GET /api/auth/session"
SESS="$(curl -sS -b "$COOKIE_JAR" "$BASE_URL/api/auth/session")"
check "Session reflects new merchant" 'echo "$SESS" | grep -q "E2E Test Store"'

echo "4. POST /api/products BEFORE payout wallet -> must return 400 WALLET_REQUIRED"
GATE_CODE="$(curl -sS -o /tmp/gate.json -w "%{http_code}" -b "$COOKIE_JAR" -X POST "$BASE_URL/api/products" \
  -H "Content-Type: application/json" \
  -d '{"type":"PHYSICAL","title":"Blocked Tee","description":"Should fail without wallet","priceDisplay":"5.00","asset":"RUSD","stockCount":5}')"
check "Wallet gate blocks product creation (HTTP 400)" '[ "$GATE_CODE" = "400" ]'
check "Wallet gate returns WALLET_REQUIRED" 'grep -q "WALLET_REQUIRED" /tmp/gate.json'

echo "5. POST /api/auth/wallet (bind payout wallet to email merchant)"
BIND="$(curl -sS -b "$COOKIE_JAR" -c "$COOKIE_JAR" -X POST "$BASE_URL/api/auth/wallet" \
  -H "Content-Type: application/json" \
  -d "{\"walletAddress\":\"${TEST_WALLET}\",\"bindToCurrent\":true}")"
check "Wallet bound to merchant" 'echo "$BIND" | grep -qi "$TEST_WALLET"'

echo "6. PATCH /api/settings (verify notifyOnSale toggle)"
SET_RES="$(curl -sS -b "$COOKIE_JAR" -X PATCH "$BASE_URL/api/settings" \
  -H "Content-Type: application/json" \
  -d '{"notifyOnSale":true}')"
check "Settings updated notifyOnSale=true" 'echo "$SET_RES" | grep -q "\"notifyOnSale\":true"'

echo "7. POST /api/products (create DIGITAL + PHYSICAL products)"
TMP_FILE="$(mktemp)"
echo "Cartly E2E encrypted test payload ${RAND}" > "$TMP_FILE"
DIG_PROD="$(curl -sS -b "$COOKIE_JAR" -X POST "$BASE_URL/api/products" \
  -F "type=DIGITAL" \
  -F "title=E2E Digital Guide ${RAND}" \
  -F "description=Encrypted Fiber digital download test" \
  -F "priceDisplay=1.50" \
  -F "asset=CKB" \
  -F "file=@${TMP_FILE};filename=guide.txt;type=text/plain")"
rm -f "$TMP_FILE"
DIG_SLUG="$(echo "$DIG_PROD" | python3 -c "import sys,json; print(json.load(sys.stdin)['product']['slug'])")"
check "DIGITAL product created with product-name slug ($DIG_SLUG)" 'echo "$DIG_SLUG" | grep -q "e2e-digital-guide"'

PHY_PROD="$(curl -sS -b "$COOKIE_JAR" -X POST "$BASE_URL/api/products" \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"PHYSICAL\",\"title\":\"E2E Studio Tee ${RAND}\",\"description\":\"Physical shipping test\",\"priceDisplay\":\"2.00\",\"asset\":\"CKB\",\"stockCount\":10}")"
PHY_SLUG="$(echo "$PHY_PROD" | python3 -c "import sys,json; print(json.load(sys.stdin)['product']['slug'])")"
check "PHYSICAL product created with product-name slug ($PHY_SLUG)" 'echo "$PHY_SLUG" | grep -q "e2e-studio-tee"'

echo "8. Checkout validation: DIGITAL without email must fail (HTTP 400)"
BAD_DIG_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/checkout/${DIG_SLUG}/orders" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ordkey_baddig_${RAND}_001" \
  -d '{}')"
check "DIGITAL without name/email rejected (HTTP 400)" '[ "$BAD_DIG_CODE" = "400" ]'

echo "9. Checkout DIGITAL with name + email -> pay -> verify PAID + Receipt/Sale emails"
DIG_ORD="$(curl -sS -X POST "$BASE_URL/api/checkout/${DIG_SLUG}/orders" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ordkey_dig_${RAND}_001" \
  -d "{\"buyerName\":\"Alice Buyer\",\"buyerEmail\":\"${TEST_EMAIL}\"}")"
DIG_ORDER_ID="$(echo "$DIG_ORD" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('orderId',''))")"
if [ -z "$DIG_ORDER_ID" ]; then echo "  RAW DIG_ORD RESPONSE: $DIG_ORD"; fi
check "DIGITAL order created ($DIG_ORDER_ID)" '[ -n "$DIG_ORDER_ID" ]'

PAY_KEY="paykey_dig_${RAND}_001"
PAY1="$(curl -sS -X POST "$BASE_URL/api/demo-wallet/pay" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ${PAY_KEY}" \
  -d "{\"orderId\":\"${DIG_ORDER_ID}\"}")"
PAY2="$(curl -sS -X POST "$BASE_URL/api/demo-wallet/pay" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ${PAY_KEY}" \
  -d "{\"orderId\":\"${DIG_ORDER_ID}\"}")"
check "Demo wallet pay succeeded" 'echo "$PAY1" | grep -q "$DIG_ORDER_ID"'
check "Retry with same Idempotency-Key reused safely" 'echo "$PAY2" | grep -q "\"idempotencyReused\":true"'

echo "  Pay1 response: $PAY1"
DIG_STATUS=""
for _ in $(seq 1 12); do
  DIG_STATUS="$(curl -sS "$BASE_URL/api/orders/${DIG_ORDER_ID}/status")"
  if echo "$DIG_STATUS" | grep -q '"status":"PAID"'; then break; fi
  sleep 0.5
done
if ! echo "$DIG_STATUS" | grep -q '"status":"PAID"'; then echo "  RAW DIG_STATUS: $DIG_STATUS"; fi
check "DIGITAL order settled PAID + digitalUnlock present" 'echo "$DIG_STATUS" | grep -q "\"status\":\"PAID\"" && echo "$DIG_STATUS" | grep -q "digitalUnlock"'

echo "10. Checkout PHYSICAL with validated shipping -> pay -> mark shipped (triggers Shipping email)"
PHY_ORD="$(curl -sS -X POST "$BASE_URL/api/checkout/${PHY_SLUG}/orders" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ordkey_phy_${RAND}_001" \
  -d "{\"buyerName\":\"Bob Buyer\",\"buyerEmail\":\"${TEST_EMAIL}\",\"shippingAddress\":{\"line1\":\"123 Victoria Island Way\",\"city\":\"Lagos\",\"postalCode\":\"101241\",\"country\":\"Nigeria\"}}")"
PHY_ORDER_ID="$(echo "$PHY_ORD" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('orderId',''))")"
if [ -z "$PHY_ORDER_ID" ]; then echo "  RAW PHY_ORD RESPONSE: $PHY_ORD"; fi
curl -sS -X POST "$BASE_URL/api/demo-wallet/pay" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: paykey_phy_${RAND}_001" \
  -d "{\"orderId\":\"${PHY_ORDER_ID}\"}" >/dev/null
PHY_STATUS=""
for _ in $(seq 1 12); do
  PHY_STATUS="$(curl -sS "$BASE_URL/api/orders/${PHY_ORDER_ID}/status")"
  if echo "$PHY_STATUS" | grep -q '"status":"PAID"'; then break; fi
  sleep 0.5
done
if ! echo "$PHY_STATUS" | grep -q '"status":"PAID"'; then echo "  RAW PHY_STATUS: $PHY_STATUS"; fi
check "PHYSICAL order settled PAID" 'echo "$PHY_STATUS" | grep -q "\"status\":\"PAID\""'

FULFILL="$(curl -sS -b "$COOKIE_JAR" -X POST "$BASE_URL/api/orders/${PHY_ORDER_ID}/fulfill" \
  -H "Content-Type: application/json" \
  -d '{"trackingNumber":"DHL-CARTLY-9988"}')"
check "PHYSICAL order marked SHIPPED" 'echo "$FULFILL" | grep -q "\"fulfillmentStatus\":\"SHIPPED\""'

echo "11. Verify EmailLog in GET /api/settings"
sleep 2
FINAL_SETTINGS="$(curl -sS -b "$COOKIE_JAR" "$BASE_URL/api/settings")"
echo "$FINAL_SETTINGS" | python3 -c "
import sys, json
d = json.load(sys.stdin)
print('  Email provider configured:', d.get('emailProvider', {}).get('configured'))
print('  From:', d.get('emailProvider', {}).get('fromAddress'))
for log in d.get('emailLogs', []):
    print(f\"  - [{log['status']}] {log['template']} -> {log['toEmail']} | {log['subject']} (id={log.get('providerId')})\")
"

echo ""
echo "=== Summary: ${PASS} passed, ${FAIL} failed ==="
[ "$FAIL" -eq 0 ]
