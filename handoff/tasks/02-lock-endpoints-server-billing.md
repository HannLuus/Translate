# Task 02 — Lock every paid endpoint behind a login, and let the SERVER count the hours

Written by Claude, 15 Dec 2026. Read `handoff/LAUNCH-PLAN.md` first (gaps #1 and #2).
This is the most important task before any marketing. Lucas uses the meeting path DAILY — do not break it.

## The problem (proven 15 Dec)
- `interpret`, `clean-and-summarize`, `response`, `response-audio`, `speak` accept the public anon key as
  `Authorization`. An unsigned curl to `response` returned a translation + MP3. Anyone can burn our
  ElevenLabs/Gemini credit.
- Hours are deducted by the browser AFTER the work (`consumeRecordingSeconds` in `App.tsx` ~line 667,
  RPC `consume_recording_seconds`). Editing the page = free use.

## Files you MAY change in this task
- `supabase/functions/interpret/index.ts`, `clean-and-summarize/index.ts`, `response/index.ts`,
  `response-audio/index.ts`, `speak/index.ts`, `translate-document-page/index.ts` — ONLY the request handling
  (auth, balance, deduction, response codes). Do NOT change the prompts or AI calls.
- NEW `supabase/functions/_shared/billing.ts`
- NEW migration `supabase/migrations/20261215120000_server_billing.sql`
- `my-interpreter/src/api.ts`, `my-interpreter/src/App.tsx`, `my-interpreter/src/lib/supabase.ts`,
  `DocumentTranslator.tsx` — only to send the user token and handle the new 401/402 answers.
- Still forbidden: `_shared/gemini.ts`, `speech.ts`, `tts.ts`, `audioCapture.ts`, `meetingRecorder.ts`.

## Build this
1. **`_shared/billing.ts`**
   - `requireUser(req)` → uses existing `getUserFromRequest` (`_shared/supabaseAuth.ts`); returns user or a
     401 Response `{ error: 'login_required' }`.
   - `isOwner(userId)` → `profiles.is_owner` via `rest()` (service role). Cache per request.
   - `getBalanceSeconds(userId)` and `chargeSeconds(userId, seconds, reason)` → call the new SQL functions below
     with the service role key.
2. **Migration** (new file, never edit the old ones):
   - `public.balance_seconds_for(p_user uuid) returns numeric` — same logic as
     `get_recording_seconds_balance()` but for a given user.
   - `public.charge_seconds_for(p_user uuid, p_seconds numeric, p_reason text) returns jsonb` — same FIFO logic as
     `consume_recording_seconds` (oldest expiry first, `for update` row locks), owner = no charge,
     returns `{ok, seconds_remaining, insufficient}`. Also inserts a row into NEW table
     `public.usage_charges(id, user_id, seconds, reason, created_at)` so Lucas can see who used what.
   - Both functions: `security definer`, `revoke execute ... from public, anon, authenticated`,
     `grant execute ... to service_role`. RLS on `usage_charges`: user can select own rows only.
   - `revoke execute on function public.consume_recording_seconds(numeric) from authenticated;`
     (the browser must no longer be able to "consume" — the server does it).
3. **Every paid function** (the 6 above), at the top after CORS:
   - `requireUser` → 401 if no valid user JWT.
   - Not owner and `getBalanceSeconds <= 0` → **402** `{ error: 'no_balance' }` BEFORE calling any AI.
   - After success, charge:
     - `interpret`: the DECODED audio duration in seconds (PCM samples / sample rate; for ADPCM after decode).
       For `x-interpret-mode: segment` subtract the fixed 5 s overlap (`max(0, secs - 5)`) so customers don't pay
       the overlap twice. Reason `interpret:<mode>`.
     - `translate-document-page`: `DOC_SECONDS_PER_PAGE` env (default 120). Reason `document_page`.
     - `clean-and-summarize`, `response`, `response-audio`, `speak`: no charge (included), but login + balance > 0
       required. Exception: owner always allowed.
   - Add `seconds_remaining` to the JSON reply (null for owner) so the UI can show the live balance.
   - A segment that ran while the balance hit zero still returns its result (never throw away a paid-for
     translation mid-sentence); the NEXT call gets 402.
4. **Frontend**
   - All calls in `api.ts` send `Authorization: Bearer <user access_token>` (not the anon key). Get the token
     from the existing supabase session (`getAccessToken`), refresh if expired (`supabase.auth.getSession()`
     auto-refreshes).
   - Remove the browser-side `consumeRecordingSeconds` call; take the balance from `seconds_remaining` in the
     replies (and `get_recording_seconds_balance` on load).
   - On 402: stop recording cleanly, keep everything already translated on screen, show
     "Your minutes are used up. Buy more to continue." with a button that opens the booking panel.
   - On 401: "Please sign in again." → sign-in screen, keep the current transcript in localStorage first.
   - The durable segment queue (`segmentStore.ts`) must NOT retry 401/402 forever — treat them as final.

## Test (real numbers in the report)
- `deno check` on every changed function; `npm run build` and existing tests in `my-interpreter`.
- Local Supabase OR a written test script (`scripts/test-billing.sh`) that Claude can run against live after deploy:
  1. no token → 401 on all 6 functions; 2. anon key as token → 401; 3. valid user with 0 balance → 402 and NO
  AI call (check timing < 1 s); 4. user with 2 min → one 30 s segment → balance drops ~30 s (25 s in segment mode);
  5. owner → never charged, `seconds_remaining: null`.
- Use a throw-away test user created through the normal sign-up; never touch Lucas's account.
- Screenshot of the "minutes used up" state on desktop + mobile.

## Report
`handoff/reports/02-lock-endpoints-server-billing.md-REPORT.md` — plain English, what you tested, numbers,
and a "Claude deploy notes" section: which files to copy, the migration to run, and how to roll back.
Commit + push branch `feature/document-translation`. STOP.
