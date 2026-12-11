#!/usr/bin/env bash
# Create or replace a confirmed test user on the Translate VPS (GoTrue admin).
set -euo pipefail
ENV_FILE="${TRANSLATE_ENV_FILE:-/root/supabase-translate/.env}"
EMAIL="${1:-interpreter-ui-test@vetro-talent.com}"
PASS="${2:-TranslateUiTest-2026!}"

SR=$(grep -E '^SUPABASE_SERVICE_ROLE_KEY=' "$ENV_FILE" | cut -d= -f2-)
ANON=$(grep -E '^ANON_KEY=' "$ENV_FILE" | cut -d= -f2-)
BASE="http://127.0.0.1:8600/auth/v1/admin/users"

EXISTING=$(curl -sS -G "$BASE" \
  -H "apikey: $ANON" \
  -H "Authorization: Bearer $SR" \
  --data-urlencode "email=$EMAIL" | python3 -c "import sys,json; d=json.load(sys.stdin); u=d.get('users') or []; print(u[0]['id'] if u else '')")

if [[ -n "$EXISTING" ]]; then
  curl -sS -X DELETE "$BASE/$EXISTING" \
    -H "apikey: $ANON" \
    -H "Authorization: Bearer $SR" >/dev/null
fi

RESP=$(curl -sS -X POST "$BASE" \
  -H "apikey: $ANON" \
  -H "Authorization: Bearer $SR" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"email_confirm\":true}")

if python3 -c "import sys,json; d=json.load(sys.stdin); print('ok', d.get('email'), (d.get('id') or '')[:8]) or True" <<<"$RESP" 2>/dev/null; then
  :
else
  echo "$RESP" | head -c 400
  exit 1
fi