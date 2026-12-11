#!/usr/bin/env bash
set -euo pipefail
ENV_FILE=/root/supabase-translate/.env
EMAIL="${1:?email}"
PASS="${2:?password}"
SR=$(grep -E '^SUPABASE_SERVICE_ROLE_KEY=' "$ENV_FILE" | cut -d= -f2-)
ANON=$(grep -E '^ANON_KEY=' "$ENV_FILE" | cut -d= -f2-)
USER_ID=$(curl -sS -G "http://127.0.0.1:8600/auth/v1/admin/users" \
  -H "apikey: $ANON" -H "Authorization: Bearer $SR" \
  --data-urlencode "email=$EMAIL" \
  | python3 -c "import sys,json; u=json.load(sys.stdin).get('users') or []; print(u[0]['id'] if u else '')")
[[ -n "$USER_ID" ]] || { echo "user not found"; exit 1; }
curl -sS -X PUT "http://127.0.0.1:8600/auth/v1/admin/users/$USER_ID" \
  -H "apikey: $ANON" -H "Authorization: Bearer $SR" -H "Content-Type: application/json" \
  -d "{\"password\":\"$PASS\",\"email_confirm\":true}" \
  | python3 -c "import sys,json; d=json.load(sys.stdin); print('reset', d.get('email', d))"