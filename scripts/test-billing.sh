#!/usr/bin/env bash
set -euo pipefail

# Billing & Auth verification script for all 6 paid Edge Functions.
# Usage:
#   SUPABASE_URL=https://translate.lucas-dev-server.tech \
#   SUPABASE_ANON_KEY=... \
#   SUPABASE_SERVICE_ROLE_KEY=... \
#   ./scripts/test-billing.sh
#
# Optional: OWNER_EMAIL=... OWNER_PASSWORD=... to also verify owner bypass.

SUPABASE_URL="${SUPABASE_URL:-https://translate.lucas-dev-server.tech}"
SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM}"
SERVICE_ROLE_KEY="${SUPABASE_SERVICE_ROLE_KEY:-}"

FN_BASE="${SUPABASE_URL%/}/functions/v1"
AUTH_BASE="${SUPABASE_URL%/}/auth/v1"
REST_BASE="${SUPABASE_URL%/}/rest/v1"

ENDPOINTS=(
  "interpret"
  "clean-and-summarize"
  "response"
  "response-audio"
  "speak"
  "translate-document-page"
)

PASS=0
FAIL=0
TEST_UID=""

cleanup() {
  if [[ -n "$TEST_UID" && -n "$SERVICE_ROLE_KEY" ]]; then
    curl -s -o /dev/null -X DELETE \
      -H "apikey: $SERVICE_ROLE_KEY" \
      -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
      "$AUTH_BASE/admin/users/$TEST_UID" || true
  fi
}
trap cleanup EXIT

assert_status() {
  local label="$1"
  local expected="$2"
  local actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    echo "PASS: $label (HTTP $actual)"
    PASS=$((PASS + 1))
  else
    echo "FAIL: $label (expected HTTP $expected, got HTTP $actual)"
    FAIL=$((FAIL + 1))
  fi
}

payload_for() {
  case "$1" in
    interpret)
      # 1s of 16kHz PCM silence in base64 (16000 * 2 = 32000 zero bytes)
      python3 -c 'import base64,json; print(json.dumps({"audioBase64": base64.b64encode(b"\x00"*32000).decode(), "mode": "segment"}))'
      ;;
    clean-and-summarize)
      echo '{"transcript":"Hello world"}'
      ;;
    response)
      echo '{"text":"Hello"}'
      ;;
    response-audio)
      echo 'raw-audio-placeholder'
      ;;
    speak)
      echo '{"text":"Hello","language":"en-US"}'
      ;;
    translate-document-page)
      echo '{"image_base64":"AAAA","mime":"image/jpeg"}'
      ;;
  esac
}

content_type_for() {
  if [[ "$1" == "response-audio" ]]; then
    echo "application/octet-stream"
  else
    echo "application/json"
  fi
}

echo "=== 1. No Authorization header -> 401 on all 6 endpoints ==="
for ep in "${ENDPOINTS[@]}"; do
  ct="$(content_type_for "$ep")"
  body="$(payload_for "$ep")"
  code=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Content-Type: $ct" \
    -d "$body" \
    "$FN_BASE/$ep")
  assert_status "no-token $ep" "401" "$code"
done

echo "=== 2. Anon key as Bearer token -> 401 on all 6 endpoints ==="
for ep in "${ENDPOINTS[@]}"; do
  ct="$(content_type_for "$ep")"
  body="$(payload_for "$ep")"
  code=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
    -H "Content-Type: $ct" \
    -d "$body" \
    "$FN_BASE/$ep")
  assert_status "anon-token $ep" "401" "$code"
done

echo "=== 3. Throw-away user with 0 balance -> 402 & < 1s ==="
TEST_EMAIL="billing-test-$(date +%s)-$RANDOM@example.com"
TEST_PASS="TestPass!$(date +%s)Aa"

SIGNUP_RES=$(curl -s -X POST \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASS\"}" \
  "$AUTH_BASE/signup")

TEST_TOKEN=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("access_token") or "")' <<<"$SIGNUP_RES")
TEST_UID=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print((d.get("user") or {}).get("id") or "")' <<<"$SIGNUP_RES")

if [[ -z "$TEST_TOKEN" && -n "$SERVICE_ROLE_KEY" && -n "$TEST_UID" ]]; then
  # If email confirmation is on, confirm throw-away user via admin API then sign in.
  curl -s -o /dev/null -X PUT \
    -H "apikey: $SERVICE_ROLE_KEY" \
    -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
    -H "Content-Type: application/json" \
    -d '{"email_confirm":true}' \
    "$AUTH_BASE/admin/users/$TEST_UID"
  LOGIN_RES=$(curl -s -X POST \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASS\"}" \
    "$AUTH_BASE/token?grant_type=password")
  TEST_TOKEN=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("access_token") or "")' <<<"$LOGIN_RES")
fi

if [[ -z "$TEST_TOKEN" ]]; then
  echo "SKIP: Could not obtain access_token for throw-away user (provide SUPABASE_SERVICE_ROLE_KEY if autoconfirm is off)."
else
  for ep in "${ENDPOINTS[@]}"; do
    ct="$(content_type_for "$ep")"
    body="$(payload_for "$ep")"
    out=$(curl -s -o /dev/null -w "%{http_code} %{time_total}" -X POST \
      -H "apikey: $SUPABASE_ANON_KEY" \
      -H "Authorization: Bearer $TEST_TOKEN" \
      -H "Content-Type: $ct" \
      -d "$body" \
      "$FN_BASE/$ep")
    code="${out%% *}"
    elapsed="${out#* }"
    assert_status "zero-balance $ep" "402" "$code"
    fast=$(python3 -c "print('yes' if float('$elapsed') < 1.0 else 'no')")
    if [[ "$fast" == "yes" ]]; then
      echo "PASS: zero-balance $ep timing ${elapsed}s < 1.0s"
      PASS=$((PASS + 1))
    else
      echo "FAIL: zero-balance $ep timing ${elapsed}s >= 1.0s"
      FAIL=$((FAIL + 1))
    fi
  done

  if [[ -n "$SERVICE_ROLE_KEY" && -n "$TEST_UID" ]]; then
    echo "=== 4. Grant 120s -> 30s segment in segment mode -> balance drops ~25s ==="
    curl -s -o /dev/null -X POST \
      -H "apikey: $SERVICE_ROLE_KEY" \
      -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
      -H "Content-Type: application/json" \
      -d "{\"user_id\":\"$TEST_UID\",\"hours_purchased\":0.033,\"seconds_remaining\":120,\"status\":\"active\",\"payment_method\":\"paypal\",\"amount_currency\":\"USD\",\"amount_value\":0.24,\"expires_at\":\"2027-12-31T00:00:00Z\",\"activated_at\":\"2026-01-01T00:00:00Z\"}" \
      "$REST_BASE/hour_grants"

    SEG_BODY=$(python3 -c 'import base64,json; print(json.dumps({"audioBase64": base64.b64encode(b"\x00"*(30*32000)).decode(), "mode": "segment"}))')
    SEG_RES=$(curl -s -X POST \
      -H "apikey: $SUPABASE_ANON_KEY" \
      -H "Authorization: Bearer $TEST_TOKEN" \
      -H "Content-Type: application/json" \
      -d "$SEG_BODY" \
      "$FN_BASE/interpret")
    REM=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("seconds_remaining"))' <<<"$SEG_RES")
    echo "segment mode seconds_remaining=$REM (expected ~95)"
    OK_REM=$(python3 -c "v=float('$REM'); print('yes' if 94.0 <= v <= 96.0 else 'no')" 2>/dev/null || echo "no")
    if [[ "$OK_REM" == "yes" ]]; then
      echo "PASS: balance dropped from 120s to ${REM}s (25s charged for 30s segment)"
      PASS=$((PASS + 1))
    else
      echo "FAIL: unexpected seconds_remaining=$REM"
      FAIL=$((FAIL + 1))
    fi
  else
    echo "SKIP: Step 4 requires SUPABASE_SERVICE_ROLE_KEY to seed 120s grant."
  fi
fi

if [[ -n "${OWNER_EMAIL:-}" && -n "${OWNER_PASSWORD:-}" ]]; then
  echo "=== 5. Owner bypass -> seconds_remaining is null ==="
  OWNER_RES=$(curl -s -X POST \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$OWNER_EMAIL\",\"password\":\"$OWNER_PASSWORD\"}" \
    "$AUTH_BASE/token?grant_type=password")
  OWNER_TOKEN=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("access_token") or "")' <<<"$OWNER_RES")
  RESP=$(curl -s -X POST \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $OWNER_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"text":"Hello"}' \
    "$FN_BASE/response")
  OWNER_REM=$(python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); print(d.get("seconds_remaining"))' <<<"$RESP")
  if [[ "$OWNER_REM" == "None" ]]; then
    echo "PASS: owner seconds_remaining is null"
    PASS=$((PASS + 1))
  else
    echo "FAIL: owner seconds_remaining=$OWNER_REM (expected None/null)"
    FAIL=$((FAIL + 1))
  fi
fi

echo "Summary: $PASS passed, $FAIL failed"
[[ "$FAIL" -eq 0 ]]
