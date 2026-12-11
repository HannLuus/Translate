#!/usr/bin/env bash
# Apply supabase/migrations SQL on the Translate VPS Postgres container.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIGRATION="${1:-$ROOT/supabase/migrations/20261211120000_accounts_booking_meetings.sql}"
HOST="${TRANSLATE_VPS_HOST:-translate-vps}"

if [[ ! -f "$MIGRATION" ]]; then
  echo "Missing migration: $MIGRATION" >&2
  exit 1
fi

echo "==> Applying $(basename "$MIGRATION") on VPS"
ssh -o BatchMode=yes "$HOST" "sudo docker exec -i supabasetranslate-db-1 psql -U postgres -d postgres" < "$MIGRATION"
echo "==> Done"