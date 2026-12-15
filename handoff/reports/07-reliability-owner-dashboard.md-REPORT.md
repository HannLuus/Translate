# Task 07 Report — Reliability Safety Net, Usage Metering & Owner Dashboard

## What works
1. **Translation safety net & usage metering restored (`origin/merge-live-20261211` merged into `feature/document-translation`)**:
   - Merged `supabase/functions/_shared/gemini.ts`, `supabase/functions/_shared/speech.ts`, and `supabase/functions/_shared/usage.ts` cleanly with zero conflicts, keeping all document translation, billing, trial, landing, payments, and onboarding work.
   - **Real bug caught & fixed in `usage.ts`**: `errorCode()` previously matched `error (\d{3})` before `quota_exceeded`, so ElevenLabs errors like `"ElevenLabs STT error 400: ... quota_exceeded"` returned `http_400` instead of `quota_exceeded` and never triggered the 15-minute pause. Reordered the match so `quota_exceeded` (and other specific codes) win before `error (\d{3})`.
   - **Per-user usage attribution**: Added nullable `usage_events.user_id` (`supabase/migrations/20261215150000_owner_stats.sql`) and wired `AsyncLocalStorage` in `_shared/usage.ts` + `_shared/billing.ts` (`requireUser`) so every `recordUsage(...)` call inside `gemini.ts` and `speech.ts` records `user_id` automatically without touching `interpret/`, `response/`, `speak/`, or `clean-and-summarize/`.

2. **Owner dashboard (`OwnerDashboard.tsx` + `owner-stats`)**:
   - Added SQL views in `supabase/migrations/20261215150000_owner_stats.sql` (service-role only: `owner_stats_users`, `owner_stats_money_monthly`, `owner_stats_daily_usage`, `owner_stats_top_users`, `owner_stats_cost_monthly`).
   - Added `supabase/functions/owner-stats/index.ts` (checks `requireUser` + `isOwner`, returns 401/403 otherwise).
   - Added `my-interpreter/src/components/OwnerDashboard.tsx` and an owner-only **Owner Dashboard** button in `my-interpreter/src/App.tsx` showing:
     - Users (total, new this week, trial-only vs paid)
     - Money this month (hours sold & revenue per method, USD / ZAR / Ks shown separately)
     - Pending Myanmar payments count + link to jump straight to the confirm panel
     - Meeting hours per day (last 30 days) & top 10 users by minutes
     - ElevenLabs credits used vs monthly plan (`ELEVENLABS_PLAN_CREDITS`, default `30000`) with a red warning banner at ≥ 80%, plus estimated cost per meeting hour.

3. **Monthly ElevenLabs low-credit Telegram alert**:
   - Added `alerts_sent` table and `maybeSendElevenLabsLowCreditAlert` in `_shared/notify.ts` (called throttled from `_shared/usage.ts` on ElevenLabs usage and from `owner-stats`).
   - Sends Lucas at most ONE Telegram message per month when ElevenLabs crosses 80% of the plan: `"Meeting Assistant: ElevenLabs at 82 % of the monthly plan — top up before the next big meeting."`

4. **Flaky Vitest test fixed & Telegram link buttons preserved**:
   - Replaced `Math.random` in `my-interpreter/src/__tests__/payments.test.ts` (`pickUniqueKyatAmount` and `generateMyanmarRefCode`) with deterministic seeded PRNGs.
   - Left `TELEGRAM_BUTTON_MODE=link` and `telegram-payment-callback` GET/POST untouched.

## What was tested (real numbers)
- **Deno type-check (`deno check`)**: passed on `owner-stats/index.ts`, `_shared/usage.ts`, `_shared/billing.ts`, `_shared/notify.ts`. (Note: Deno 2.9.6 / TS 6.0.3 flags `Uint8Array<ArrayBufferLike>` vs `BlobPart` in untouched `elevenlabsStt.ts:75` and `groqStt.ts:49`.)
- **Deno guard & owner-stats tests (`deno test --no-check --allow-env`)**: **5 passed, 0 failed** (`guards_test.ts`: Pro `MAX_TOKENS` + empty → Flash fallback with `thinkingBudget: 0`; Flash failure → placeholder line without throwing; ElevenLabs `quota_exceeded` → next call skips ElevenLabs; `owner-stats/index_test.ts`: non-owner 403; 82% alert sends once per month and dedupes via `alerts_sent`).
- **Vitest (`npm test -- --run`)**: **5 consecutive runs, 8/8 test files, 43/43 tests passed** every run.
- **Production build (`npm run build`)**: `tsc -b && vite build` succeeded cleanly.
- **Seeded screenshot**: `handoff/reports/screenshots/task07-owner-dashboard.png` captured via Playwright with mocked/seeded owner data (matching `scripts/seed-owner-dashboard.sql`, never run against live).

## Claude deploy notes
1. **Apply migration** `supabase/migrations/20261215150000_owner_stats.sql` on the live DB (adds `usage_events.user_id`, `alerts_sent`, and the 5 `owner_stats_*` views).
2. **Merge `feature/document-translation` → `main`** (so `main` = live again, resolving B102) and deploy Edge Functions including the new `owner-stats` function + updated `_shared/{gemini,speech,usage,billing,notify}.ts`.
3. **Optional env var**: set `ELEVENLABS_PLAN_CREDITS` (defaults to `30000`) in Edge Function secrets if Lucas is on a different ElevenLabs tier. Keep `TELEGRAM_BUTTON_MODE=link` (default).
4. **Live smoke test**: sign in as owner, click **Owner Dashboard**, verify all cards load and **Confirm Myanmar payments** jump link works.
