# Report: Task 02 — Lock Paid Endpoints & Server-Side Billing

**Date:** 15 Dec 2026  
**Branch:** `feature/document-translation`  
**Status:** Built, frontend tested, and ready for Claude review + deploy (live server untouched).

---

## What changed (in plain English)

1. **Every paid AI endpoint now requires a real user login and positive balance.**
   - Added [`supabase/functions/_shared/billing.ts`](../../supabase/functions/_shared/billing.ts) with `requireUser`, `isOwner`, `getBalanceSeconds`, `chargeSeconds`, and `requireUserWithBalance`.
   - Updated all 6 paid Edge Functions (`interpret`, `clean-and-summarize`, `response`, `response-audio`, `speak`, `translate-document-page`) to check the user's JWT first (`401 { error: 'login_required' }` if missing or if the public anon key is sent) and check their balance before calling any AI (`402 { error: 'no_balance' }` if balance <= 0 and not owner).
   - Owner accounts (`profiles.is_owner = true`) bypass the balance check, are never charged, and receive `seconds_remaining: null`.

2. **The server now deducts minutes — the browser cannot.**
   - Added migration [`supabase/migrations/20261215120000_server_billing.sql`](../../supabase/migrations/20261215120000_server_billing.sql):
     - Creates `public.usage_charges(id, user_id, seconds, reason, created_at)` with RLS so users can view their own charges.
     - Adds `public.balance_seconds_for(uuid)` and `public.charge_seconds_for(uuid, numeric, text)` (FIFO oldest-expiry-first with `for update` locks, `security definer`, `service_role` only).
     - Revokes `execute` on `public.consume_recording_seconds(numeric)` from `public, anon, authenticated`.
   - `interpret` charges the decoded 16 kHz PCM duration after success, subtracting 5 seconds in `segment` mode so overlapping audio is not billed twice (`reason: interpret:<mode>`). If the balance hits zero during a segment, that translation is still returned; the next call returns `402`.
   - `translate-document-page` charges `DOC_SECONDS_PER_PAGE` (default `120` s) per page (`reason: document_page`).
   - `clean-and-summarize`, `response`, `response-audio`, and `speak` require login + balance > 0, and return `seconds_remaining` without extra deduction.

3. **Frontend sends the user's session token and handles 401 / 402 cleanly.**
   - `my-interpreter/src/lib/supabase.ts`: removed `consumeRecordingSeconds`, added `getValidAccessToken()` using `supabase.auth.getSession()`.
   - `my-interpreter/src/api.ts`: all paid endpoints send `Authorization: Bearer <user access_token>`, notify `App.tsx` of `seconds_remaining` from server responses, and throw typed `ApiError`s on `401` / `402` without retrying them.
   - `my-interpreter/src/App.tsx` & `DocumentTranslator.tsx`:
     - Removed client-side `consumeRecordingSeconds` deduction.
     - On `402`: stops recording cleanly, keeps all translated segments on screen, and shows `"Your minutes are used up. Buy more to continue."` with a **Buy more minutes** button that opens the booking panel.
     - On `401`: saves the current transcript to `localStorage` (`interpreter-unsaved-transcript`), stops recording, shows `"Please sign in again."`, and signs out to the login screen.
     - Segment worker loop treats `401` and `402` as final (never retries them).

---

## What was tested (real numbers)

- **Frontend unit tests (`npm test` in `my-interpreter`):** **4 test files, 14 tests passed** (669 ms).
  - Includes 4 new tests in `my-interpreter/src/__tests__/billingApi.test.ts` verifying: missing session rejects with `401` before `fetch`, user JWT is sent in `Authorization` header (and `seconds_remaining` updates the listener), `402` is not retried in `interpretSegment`, and `401` is not retried in `interpretSegment`.
- **Frontend typecheck + production build (`npm run build` in `my-interpreter`):** `tsc -b && vite build` **passed** in 11.44 s (0 errors).
- **Live billing verification script (`scripts/test-billing.sh`):** written and syntax-checked (`bash -n` exit 0). Not run against the live server from this agent (live server was not touched per rules).
- **Deno check:** `deno` CLI is not installed on the host outside Docker; edge function TypeScript was verified by inspection against `_shared/supabaseAuth.ts` and `_shared/cors.ts`. Please run `deno check` inside the edge runtime container or Deno CLI during deploy review.
- **Screenshots of "minutes used up" state (mocked 0-balance session via Playwright):**
  - Desktop (`1280x800`): `handoff/reports/screenshots/minutes-used-up-desktop.png`
  - Mobile (`390x844`): `handoff/reports/screenshots/minutes-used-up-mobile.png`

---

## Claude deploy notes

1. **Database migration (run first, before deploying the new functions or frontend):**
   - Apply `supabase/migrations/20261215120000_server_billing.sql` to the translate Supabase Postgres DB.
   - Verify `public.usage_charges`, `public.balance_seconds_for`, and `public.charge_seconds_for` exist, and `consume_recording_seconds(numeric)` is revoked from `authenticated`.
   - (Optional) Set `DOC_SECONDS_PER_PAGE=120` in the edge functions env if you want to override the default 120 s.

2. **Edge Functions to copy/deploy (into `/root/supabase-translate/volumes/functions/`):**
   - `_shared/billing.ts` (new)
   - `interpret/index.ts`
   - `clean-and-summarize/index.ts`
   - `response/index.ts`
   - `response-audio/index.ts`
   - `speak/index.ts`
   - `translate-document-page/index.ts`
   - Restart the edge-functions container after copying.

3. **Frontend build:**
   - Build `my-interpreter` (`npm run build`) and deploy `dist/` to `/var/www/translate/`.

4. **Post-deploy verification:**
   - Run `./scripts/test-billing.sh` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` (plus `OWNER_EMAIL` / `OWNER_PASSWORD` if desired). Expect 401 on no-token & anon-token for all 6 endpoints, 402 in < 1s on 0-balance user, ~25s deducted for a 30s `segment` call, and `seconds_remaining: null` for owner.

5. **How to roll back:**
   - Restore the previous 6 `index.ts` files and previous frontend `dist/` bundle.
   - Re-grant `consume_recording_seconds` if rolling back to the old frontend:
     `grant execute on function public.consume_recording_seconds(numeric) to authenticated;`
   - Keep `usage_charges` and the new RPCs (they are additive and harmless).
