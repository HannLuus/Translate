#!/usr/bin/env bash
set -euo pipefail
source /root/supabase-translate/.env
ANON="$ANON_KEY"
EMAIL="${1:-hann.luus@gmail.com}"
PASS="${2:-TranslateHann2026}"
curl -sS -X POST "http://127.0.0.1:8600/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" | head -c 300
echo