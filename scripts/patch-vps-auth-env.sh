#!/usr/bin/env bash
# Patch Translate VPS auth + functions env for working signup and owner.
set -euo pipefail
DIR=/root/supabase-translate
ENV_FILE=$DIR/.env

grep -q '^OWNER_EMAILS=' "$ENV_FILE" || echo 'OWNER_EMAILS=hann.luus@gmail.com' >> "$ENV_FILE"
grep -q '^OWNER_EMAILS=hann' "$ENV_FILE" || sed -i 's/^OWNER_EMAILS=.*/OWNER_EMAILS=hann.luus@gmail.com/' "$ENV_FILE"

python3 <<'PY'
from pathlib import Path
p = Path("/root/supabase-translate/docker-compose.override.yml")
text = p.read_text()
block = """
      GOTRUE_MAILER_AUTOCONFIRM: 'true'
      GOTRUE_SITE_URL: https://app.translate.lucas-dev-server.tech
      GOTRUE_URI_ALLOW_LIST: https://app.translate.lucas-dev-server.tech,https://translate.lucas-dev-server.tech,http://localhost:5173
      GOTRUE_MAILER_EXTERNAL_HOSTS: app.translate.lucas-dev-server.tech,translate.lucas-dev-server.tech
"""
if "GOTRUE_MAILER_AUTOCONFIRM" not in text:
    text = text.replace(
        "      GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE: /auth/v1/verify",
        "      GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE: /auth/v1/verify" + block,
        1,
    )
fn = """
      OWNER_EMAILS: ${OWNER_EMAILS}
"""
if "OWNER_EMAILS:" not in text:
    text = text.replace("      SKIP_PUNCTUATION: '1'", "      SKIP_PUNCTUATION: '1'" + fn, 1)
p.write_text(text)
PY

cd "$DIR"
docker compose -p supabasetranslate up -d --no-deps --force-recreate auth functions
echo patched