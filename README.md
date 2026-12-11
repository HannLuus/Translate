# Burmese–English Interpreter PWA

Burmese-to-English meeting interpreter with capture modes: **Record meeting (Teams)**, **Desktop (tab audio)**, **Face-to-Face (mic)**, and **upload from file**.

**Batch segments (default):** audio is captured continuously and closed every ~**3 minutes** (15 s overlap). Each segment is transcribed (ElevenLabs Scribe) and translated as a full passage (Gemini 2.5 Pro), then stitched in the UI — typically a few minutes behind live speech, by design, for better Burmese SOV accuracy. After the meeting, **Generate meeting minutes** builds a chronological record, decisions, and action items.

## Quick start

### Backend (Node)

```bash
cd server
cp .env.example .env
# Edit .env: set GOOGLE_APPLICATION_CREDENTIALS (Vertex AI uses same credentials; optional VERTEX_AI_REGION)
npm start
```

Runs on `http://localhost:3001`.

### Frontend (Vite PWA)

```bash
cd my-interpreter
npm run dev
```

Open `http://localhost:5173`. The dev server proxies `/api` to the backend.

Scenario profiles (glossary and briefing) are stored **per signed-in account** in Postgres (`interpreter_workspace` — migration `20261211140000_interpreter_workspace.sql`), not shared with other users. Legacy browser-only data imports once into the account that signs in first on that browser.

## Deploy (production VPS)

Production API: **https://translate.lucas-dev-server.tech/functions/v1** (self-hosted Supabase edge functions on VPS).

### Primary: SSH / GitHub Actions → VPS

Edge function source lives in `supabase/functions/`. On the VPS it is bind-mounted into the edge-runtime as `/home/deno/functions` from:

`/root/supabase-translate/volumes/functions`

Manual deploy from a machine with SSH access:

```bash
export TRANSLATE_VPS_HOST=ubuntu@72.61.208.230   # or an SSH config Host alias
export TRANSLATE_VPS_SSH_KEY=~/.ssh/id_ed25519   # optional if default key works
./scripts/deploy-vps.sh
./scripts/verify-vps-deploy.sh
```

Pushing to `main` (when `supabase/functions/**` changes) runs `.github/workflows/deploy-supabase.yml`, which SSHs to the VPS and runs the same deploy. Required GitHub secrets:

- `TRANSLATE_VPS_HOST` — e.g. `ubuntu@72.61.208.230`
- `TRANSLATE_VPS_SSH_KEY` — private key whose public half is in `ubuntu` `authorized_keys`

The workflow also raises Kong `functions-v1` timeouts to **300s** if lower (needed for long segment jobs).

**CORS note:** Browser preflight is handled by **Kong** on the VPS, not only `cors.ts` in edge functions. If a new custom header is blocked (e.g. `x-recent-context`), update Kong — see `scripts/patch-kong-cors-on-vps.sh` — then redeploy functions.

### Not used for production: Supabase Cloud CLI deploy

`supabase functions deploy --project-ref …` targets Supabase Cloud. This app’s production API is the VPS above; Cloud tokens in repo secrets are unused by the VPS workflow.

Backend URL and anon key are defined in `my-interpreter/src/api.ts`; override with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel if needed.

**One-time:** If you still have an old Render service for this app, suspend or delete it in the [Render Dashboard](https://dashboard.render.com/) (Render MCP cannot delete or suspend services).

## Accounts, booking, and saved meetings

Sign-in uses **Supabase Auth** on the VPS (email + password; forgot-password via SMTP on the auth container). After signup, users choose payer region (Myanmar vs international), accept the data agreement, and can book recording hours (Myanmar QR + owner confirm, or PayFast/PayPal card). Processed script and minutes are stored in Postgres (`saved_meetings`); no meeting audio is stored.

**Database:** apply `supabase/migrations/20261211120000_accounts_booking_meetings.sql` once on the VPS Postgres container (see `scripts/apply-vps-migration.sh`, or pipe the file over SSH into `supabasetranslate-db-1`).

**Edge functions:** `profile-setup`, `booking-myanmar`, `booking-confirm`, `booking-pending`, `payfast-initiate`, `payfast-notify`, `paypal-create`, `paypal-capture`. Set `OWNER_EMAILS` (comma-separated) on the functions container so those accounts skip billing and can confirm Myanmar payments. International checkout needs PayFast/PayPal env vars — see `secrets.example.txt`.

**Frontend (app host):** build `my-interpreter`, then rsync `dist/` to `/var/www/translate/` on the VPS. Optional build-time `VITE_PAYMENT_QR_*` URLs for Myanmar QR images.

## Environment

- **Supabase Edge Functions:** Set secrets: `GOOGLE_APPLICATION_CREDENTIALS_JSON`, `VERTEX_AI_REGION` (e.g. us-central1). Service account needs Vertex AI User role for Gemini. Optional: `VERTEX_AI_MODEL` / `GEMINI_DEV_MODEL` (default `gemini-2.5-pro`), `ELEVENLABS_API_KEY`, `ELEVENLABS_STT_MODEL=scribe_v2`. For accounts/booking also set `OWNER_EMAILS`, PayFast, and PayPal (see `secrets.example.txt`). After deploy, ensure the VPS reverse proxy read timeout is ≥ **300s** (segment jobs).
- **Local server (optional):** `server/.env` — see `server/.env.example`. Used only for running the Node backend locally (`cd server && npm start`).
- **my-interpreter:** Backend URL is in `my-interpreter/src/api.ts` (`SUPABASE_PROJECT_URL` / `API_BASE`). Override with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel.

## PWA

Build and preview:

```bash
cd my-interpreter
npm run build
npm run preview
```

Install the app from Chrome/Edge on Windows or Android for offline-capable use. For production, add proper PWA icons (e.g. 192×192 and 512×512 PNG) and update `vite.config.ts` manifest if needed.

## Debugging: capturing console from Chrome (outside Cursor)

To capture console and browser log output so you (or a tool) can inspect errors:

1. **Quit Chrome completely** (all windows), then **start Chrome with remote debugging** (in a normal terminal, outside Cursor). If Chrome was already running, it may say "Opening in existing browser session" and the debug port will not be open.
   - **Linux:** `google-chrome --remote-debugging-port=9222`
   - **macOS:** `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9222`
   - **Windows:** `chrome.exe --remote-debugging-port=9222`

2. In that Chrome window, open your app (e.g. `http://localhost:5174` or your Vercel URL) and reproduce the issue.

3. From the repo root: `cd my-interpreter && npm run capture-console`

4. The script attaches to that Chrome, captures console and Log entries for 30 seconds, and writes them to `my-interpreter/console-output.txt` (and prints to stdout). Share or open that file to inspect errors.
