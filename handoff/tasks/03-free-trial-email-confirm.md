# Task 03 — Free trial (30 minutes) + email confirmation for new sign-ups

Written by Claude, 15 Dec 2026. Needs task 02 done (server counts the minutes). Read `handoff/LAUNCH-PLAN.md`.

## Why
Nobody buys a Burmese interpreter before trying it. A trial with auto-confirmed emails gets abused with fake
addresses, so the trial is given only after the email is confirmed.
Claude switches the server setting `GOTRUE_MAILER_AUTOCONFIRM` to `false` when deploying this task — your code
must handle "check your email" properly. Mail is sent from `no-reply@lucas-dev-server.tech` (works, tested 12 Dec).

## Files you MAY change
- `AuthScreen.tsx`, `CompleteProfile.tsx`, `App.tsx` (auth flow parts), `lib/supabase.ts`
- `supabase/functions/profile-setup/index.ts`
- NEW migration `supabase/migrations/20261215130000_trial.sql`
- NEW `supabase/functions/_shared/trial.ts`

## Build this
1. **Sign-up screen**: after "Create account" show a clear screen: "We sent a link to <email>. Open it on this
   device to finish." + "Resend email" (rate limited: once per 60 s) + "Wrong email? Go back".
   The confirm link returns to `https://<current host>/` and logs the user in (redirect URL from
   `window.location.origin`, not hard-coded).
2. **Trial grant (server only)** in `profile-setup` when the profile is first created AND
   `auth.users.email_confirmed_at` is not null: insert an `hour_grants` row
   `{hours_purchased: TRIAL_SECONDS/3600, seconds_remaining: TRIAL_SECONDS, status:'active',
   payment_method:'trial', amount_currency:'USD', amount_value:0, expires_at: now()+30 days}`.
   - Migration: allow `'trial'` in the `payment_method` check constraint; new table
     `public.trial_claims(email_normalized text primary key, user_id, created_at)` — normalize = lower-case,
     strip dots and `+tag` for gmail.com/googlemail.com. One trial per normalized email, ever (survives account
     deletion).
   - `TRIAL_SECONDS` env, default 1800.
3. **Show it**: after first login a one-time welcome card: "You have 30 free minutes. Try it in your next
   meeting." Balance chip shows "Trial · 28 min left". When the trial ends → the 402 screen from task 02 with
   the pack prices.
4. Existing accounts (only Lucas today) are untouched.

## Test
- Sign up with a throw-away address you can read (or check `auth.users.confirmation_token` path in a local
  stack): unconfirmed → no trial, cannot use paid endpoints (402); confirmed → exactly 1800 s once.
- Same gmail with dots/+tag → no second trial. Build + tests pass. Screenshots of the 3 new screens.

## Report
`handoff/reports/03-free-trial-email-confirm.md-REPORT.md` + "Claude deploy notes" (migration, env
`TRIAL_SECONDS`, flip `GOTRUE_MAILER_AUTOCONFIRM=false` in /root/supabase-translate/docker-compose.override.yml,
restart auth). Commit + push branch. STOP.
