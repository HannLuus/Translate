# Task 07 — Bring back the safety net + usage metering, and give Lucas an owner dashboard

Written by Claude, 15 Dec 2026. Read `handoff/LAUNCH-PLAN.md` (gaps #7 and #10).

## Background
On 27 Nov a live meeting broke: ElevenLabs quota ran out, then Gemini 2.5 Pro returned empty output
(MAX_TOKENS — thinking ate the budget), then every segment threw an error. Claude added a safety net
(Pro fails → gemini-2.5-flash with thinkingBudget 0 → else a plain "[Translation unavailable for this part —
see the Burmese text]"), an ElevenLabs 15-minute pause after quota errors, and per-call usage metering
(`_shared/usage.ts` → table `public.usage_events`). A push to main on 11 Dec overwrote all of it. The code
is on branch `origin/merge-live-20261211` (commit 627df8d): it changes only `_shared/gemini.ts`,
`_shared/speech.ts`, `_shared/usage.ts`. The table `usage_events` still exists in the live DB
(columns: id, ts, provider, op, audio_seconds, ok, error_code, detail jsonb).

## Files you MAY change in THIS task (explicit exception to the README rule)
- `_shared/gemini.ts`, `_shared/speech.ts`, NEW/restored `_shared/usage.ts` — ONLY to bring in the
  merge-live-20261211 changes. Do not change prompts or models otherwise.
- NEW function `supabase/functions/owner-stats/index.ts`, NEW `src/components/OwnerDashboard.tsx`,
  `App.tsx` (owner-only button), NEW migration `supabase/migrations/20261215150000_owner_stats.sql`.

## Build this
1. **Merge** `origin/merge-live-20261211` into `feature/document-translation` (`git merge`, resolve by keeping
   BOTH: today's document translation + the safety net + metering). Then add `user_id` to usage rows
   (new nullable column `usage_events.user_id`, passed from the request after task 02's `requireUser`).
2. **Guard tests** (Deno test, mocked fetch): Pro returns MAX_TOKENS + empty → Flash is called; Flash fails →
   the placeholder line is returned, nothing throws; ElevenLabs quota error → next call within 15 min skips it.
3. **Owner dashboard** (owner only, server checks `is_owner`): one screen with
   - users: total, new this week, trial vs paid;
   - money: hours sold and revenue this month per method (USD, ZAR, Ks shown separately);
   - pending Myanmar payments (link to the confirm panel from task 05);
   - usage: meeting hours per day (last 30 days), top 10 users by minutes;
   - cost: ElevenLabs credits used this month vs plan (env `ELEVENLABS_PLAN_CREDITS`, default 30000) and
     estimated cost per meeting hour, with a red warning at 80 % of the plan.
   All numbers from SQL views in the migration (security definer, service role only), fetched via `owner-stats`.
4. **Low-credit alert**: when ElevenLabs credits pass 80 % of the plan, `notify.ts` (task 05) sends Lucas ONE
   Telegram message per month: "Meeting Assistant: ElevenLabs at 82 % of the monthly plan — top up before the next
   big meeting." (dedupe via a small `alerts_sent` table).

## Test
- Merge compiles (`deno check` on all functions), all Deno tests green, `npm run build` green.
- Dashboard screenshot with seeded test data (seed script in `scripts/`, never run against live).

## Report
`handoff/reports/07-reliability-owner-dashboard.md-REPORT.md` + "Claude deploy notes". Commit + push branch.
After this task Claude merges the branch into `main` (so main = live again, B102) — you never push main. STOP.

## Also (added by Claude 15 Dec after task 05 review)
- One vitest test failed ONCE out of 8 runs (35 tests, then 35/35 on 7 re-runs) — find the flaky one (likely random unique-amount / timing) and make it deterministic (seeded random or fake timers).
- Telegram uses URL buttons now (`TELEGRAM_BUTTON_MODE=link`, confirm page in `telegram-payment-callback` GET/POST). Keep it that way — @ClaudeHann_Bot polls, so it cannot get a webhook.
