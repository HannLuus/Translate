#!/usr/bin/env bash
# Provision owner email on VPS: OWNER_EMAILS, create/confirm user, profile row.
set -euo pipefail
ENV_FILE="${TRANSLATE_ENV_FILE:-/root/supabase-translate/.env}"
EMAIL="${1:?email required}"
PASS="${2:?password required}"
REGION="${3:-myanmar}"

grep -q '^OWNER_EMAILS=' "$ENV_FILE" && \
  sed -i "s/^OWNER_EMAILS=.*/OWNER_EMAILS=${EMAIL}/" "$ENV_FILE" || \
  echo "OWNER_EMAILS=${EMAIL}" >> "$ENV_FILE"

SR=$(grep -E '^SUPABASE_SERVICE_ROLE_KEY=' "$ENV_FILE" | cut -d= -f2-)
ANON=$(grep -E '^ANON_KEY=' "$ENV_FILE" | cut -d= -f2-)
ADMIN="http://127.0.0.1:8600/auth/v1/admin/users"

EXISTING=$(curl -sS -G "$ADMIN" \
  -H "apikey: $ANON" -H "Authorization: Bearer $SR" \
  --data-urlencode "email=$EMAIL" \
  | python3 -c "import sys,json; u=(json.load(sys.stdin).get('users') or []); print(u[0]['id'] if u else '')")

if [[ -n "$EXISTING" ]]; then
  curl -sS -X DELETE "$ADMIN/$EXISTING" -H "apikey: $ANON" -H "Authorization: Bearer $SR" >/dev/null
fi

USER_JSON=$(curl -sS -X POST "$ADMIN" \
  -H "apikey: $ANON" -H "Authorization: Bearer $SR" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"email_confirm\":true}")
USER_ID=$(python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('id',''))" <<<"$USER_JSON")
if [[ -z "$USER_ID" ]]; then
  echo "auth create failed: $USER_JSON" >&2
  exit 1
fi

NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
curl -sS -X POST "http://127.0.0.1:8600/rest/v1/profiles" \
  -H "apikey: $SR" -H "Authorization: Bearer $SR" -H "Content-Type: application/json" -H "Prefer: resolution=merge-duplicates" \
  -d "{\"id\":\"$USER_ID\",\"payer_region\":\"$REGION\",\"is_owner\":true,\"agreement_accepted_at\":\"$NOW\"}" >/dev/null

# Reload functions env for OWNER_EMAILS
cd /root/supabase-translate
docker compose -p supabasetranslate up -d --no-deps functions >/dev/null 2>&1 \
  || docker compose -p supabasetranslate restart functions

echo "ok user=$USER_ID email=$EMAIL"