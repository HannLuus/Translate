# Task 03 Report — Free Trial (30 minutes) + Email Confirmation

**Status:** Ready for Claude review & deploy (branch `feature/document-translation`)

## Plain-English Summary

New users now have to confirm their email address before they can sign in and receive their one-time **30-minute free trial**:

1. **Check-your-email screen after sign-up** (`my-interpreter/src/components/AuthScreen.tsx`)
   - Signing up sends a confirmation link that brings the user back to the current site (`window.location.origin + '/'`) and logs them in on this device.
   - Instead of bouncing back to the login form, the user sees:
     > *We sent a link to \<email\>. Open it on this device to finish.*
   - Includes a **Resend email** button (with a 60-second cooldown timer) and **Wrong email? Go back** to fix typos.
   - If someone tries to sign in before confirming their email, they are guided back to the confirmation screen so they can resend the link.
   - Their chosen payment region and data-agreement checkbox are remembered in `localStorage` so when they open the confirmation link on the same device, the final setup screen (`CompleteProfile.tsx`) is already pre-filled.

2. **Server-side 30-minute trial grant** (`supabase/functions/_shared/trial.ts`, `supabase/functions/profile-setup/index.ts`, `supabase/migrations/20261215130000_trial.sql`)
   - Only when a user's profile is **first created** AND `auth.users.email_confirmed_at` is confirmed (verified via GoTrue admin API), the server grants a **30-minute (`TRIAL_SECONDS`, default `1800`)** active `hour_grants` row (`payment_method = 'trial'`, `amount_currency = 'USD'`, `amount_value = 0`, valid for 30 days).
   - **One trial per email, ever:** `public.trial_claims` stores the normalized email (`email_normalized` primary key, no cascade delete so it survives account deletion). Gmail and `googlemail.com` addresses have dots and `+tag` stripped and are canonicalized to `gmail.com`, so `a.b+1@gmail.com` and `ab@googlemail.com` cannot claim a second trial.
   - Existing accounts (Lucas) already have a `profiles` row and are untouched.

3. **Trial welcome card & balance display** (`my-interpreter/src/App.tsx`, `my-interpreter/src/lib/supabase.ts`)
   - First-time trial users see a one-time dismissible welcome banner:
     > *Welcome! You have 30 free minutes. Try it in your next meeting.*
   - While on a trial, the top-right balance chip shows **`Trial · 30 min left`** (updating as minutes are used).
   - When the trial reaches 0 minutes, the Task 02 `402` flow triggers and shows *"Your minutes are used up. Buy more to continue."* with the **Buy more minutes** button.

## What Was Tested

- **Unit tests (`cd my-interpreter && npm test`):** 5 test files, **17 passed (17)** (`trial.test.ts` covers Gmail dot/`+tag`/`googlemail.com` normalization, non-Gmail preservation, and default `TRIAL_SECONDS = 1800`; `billingApi.test.ts` + document tests all pass).
- **Production build (`cd my-interpreter && npm run build`):** `tsc -b && vite build` succeeded with 0 TypeScript errors.
- **Playwright UI screenshots (mocked Supabase responses against local `vite preview`, no live server touched):**
  - `handoff/reports/screenshots/trial-check-email.png` — Check your email screen with Resend + Wrong email? Go back
  - `handoff/reports/screenshots/trial-welcome-and-chip.png` — One-time welcome banner + `Trial · 30 min left` balance chip
  - `handoff/reports/screenshots/trial-ended-402.png` — `Time left: 0 min` + `Your minutes are used up. Buy more to continue.` + `Buy more minutes`
- **Not tested live (by rule — AGY never touches live server):** Live GoTrue email delivery with `GOTRUE_MAILER_AUTOCONFIRM=false`, live `20261215130000_trial.sql` migration, and live `profile-setup` edge function call.

## Claude Deploy Notes

1. **Apply database migration:**
   - Run `supabase/migrations/20261215130000_trial.sql` against the translate Postgres DB (adds `'trial'` to `hour_grants_payment_method_check` and creates `public.trial_claims` with RLS enabled).
2. **Edge functions:**
   - Deploy `supabase/functions/profile-setup/index.ts` and `supabase/functions/_shared/trial.ts`.
   - Optional env var on edge functions: `TRIAL_SECONDS=1800` (defaults to `1800` if omitted).
3. **GoTrue email confirmation:**
   - Flip `GOTRUE_MAILER_AUTOCONFIRM=false` in `/root/supabase-translate/docker-compose.override.yml` and restart the `auth` container.
   - Ensure `GOTRUE_URI_ALLOW_LIST` / `ADDITIONAL_REDIRECT_URLS` allows `https://app.translate.lucas-dev-server.tech/*` (and `https://meetings.vetrojunction.com/*` when added).
4. **Frontend:**
   - Build and deploy `my-interpreter/`.
5. **Post-deploy smoke test:**
   - Sign up with a throw-away email → verify unconfirmed login is blocked / `402` if calling paid endpoints → click email link → confirm `CompleteProfile` grants `1800` seconds once → test a dotted/`+tag` Gmail alias gets no second trial.
