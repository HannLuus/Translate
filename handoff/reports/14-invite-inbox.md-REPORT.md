# Task 14 Report — "Send us your invitation": forward a meeting invite to meetings@vetrojunction.com

**Branch:** `feature/document-translation`  
**Date:** 2026-12-16  
**Migration file:** `supabase/migrations/20261216120000_invite_inbox.sql`

## What now works (plain English)

### 1. Inbound email edge function (`supabase/functions/invite-inbox`)
- **Webhook verification & deduplication**: Checks Svix headers (`svix-id`, `svix-timestamp`, `svix-signature`, 5-minute window) and returns `401` on invalid/missing signatures. Deduplicates on `email_id`.
- **Safety & loop guards**: Ignores mail not addressed to `INVITE_INBOX_ADDRESS` (default `meetings@vetrojunction.com`), ignores our own outgoing address, `mailer-daemon`/`postmaster`, auto-replies (`Auto-Submitted`, `X-Autoreply`, `Precedence: auto_reply/junk`, out-of-office subjects), and emails failing the spoofing guard (`Authentication-Results` with `dmarc=fail` or both `spf=fail` and `dkim=fail`).
- **Resend Receiving API**: Fetches `GET /emails/receiving/{email_id}` and downloads the raw MIME from `raw.download_url` with custom `User-Agent: MyanmarMeetingAssistant/1.0`.
- **MIME & invite parsing**:
  1. Checks `text/calendar` or `.ics` attachments (including inside `message/rfc822` forwards) using `_shared/calendar/ics.ts`. Handles `METHOD:CANCEL` / `STATUS:CANCELLED` by marking the stored meeting `cancelled`.
  2. Falls back to forwarded header-block parsing (`From:`, `Sent:`/`Date:`/`When:`, `To:`, `Cc:`, `Subject:`, Gmail/Outlook forward dividers, and Burmese Outlook labels).
  3. Strips Teams/Zoom/Google Meet boilerplate via `stripInviteBoilerplate()` and filters rooms, bots, and `meetings@vetrojunction.com` via `filterMeetingPeople()`.
- **Known vs. unknown sender**:
  - **Known sender** (matched against `auth.users.email` via `find_user_id_by_email` or `inbox_addresses`): upserts into `inbox_meetings`. Updates with the same `ical_uid` refresh the meeting details while preserving the user's `status` (`new` / `used`). Sends a short bilingual ("Got it") confirmation reply via `_shared/notify.ts` (`from: Myanmar Meeting Assistant <meetings@vetrojunction.com>`).
  - **Unknown sender**: stores the parsed invite in `inbox_pending` (7-day expiry, hashed token) and replies at most once per address per day (`inbox_reply_throttle`) with a `/?link-inbox=<token>` link.
- **60-day cleanup**: Both a SQL function `public.cleanup_old_inbox_invites()` (ready for `pg_cron` if desired) and a daily throttled cleanup call inside `handleInviteInbox` delete unused (`status = 'new'`) invitations older than 60 days and expired pending tokens.

### 2. App UI: "Send us your invitation" & "From your invitations" (`CalendarImport.tsx`)
- Added **"Send us your invitation"** as the first block inside **Prepare meeting → Import from calendar**:
  - Large readable `meetings@vetrojunction.com` with **Copy** button and mobile **Open my email** (`mailto:`) button.
  - One-line explanation + **"How?"** link opening the full help modal.
  - **"From your invitations"** list (upcoming first, newest first, showing title, day/time, attendee count, and relative received time).
  - Tapping an invitation runs the same `openReview` → `onApply` flow as `.ics` upload (untick attendees, `U`/`Daw`/`Ko`/`Ma` chips, Burmese spellings) and marks it `used`. Cancelled invitations are greyed out with **"Cancelled by the organizer"**. `✕` deletes an invitation.
  - Polls every 20 seconds while the panel is open and shows a toast (`"New invitation: …"`) when a new invite arrives.

### 3. Account addresses & link flow (`AppMenu.tsx`, `InviteAddressesModal.tsx`, `App.tsx`, `RootRouter.tsx`)
- **Account → "My email addresses for invitations"**: shows the primary account email (fixed) plus linked addresses with `✕` to remove, and an **"Add another address"** form that sends a confirmation link using the same `/?link-inbox=<token>` flow.
- **`/?link-inbox=<token>`**: if signed out, preserves the token across sign-in, then calls `op: 'link'`, verifies the address into `inbox_addresses`, moves waiting pending invites into `inbox_meetings`, and displays a plain confirmation banner.

### 4. Help, teaching, privacy & Burmese i18n
- **`InviteHelpModal.tsx`**:
  - **Why**: plain explanation + embedded `WhyPrepareCard` audio demo player (`handoff/reference/context-demo.md`).
  - **What happens next**: 3-step strip.
  - **How**: step-by-step cards for Outlook (Windows/Mac), Outlook on the web / new Outlook, Outlook phone app, Teams calendar, Gmail / Google Calendar, Zoom / other, plus the organizer attendee warning.
  - **Privacy** & **5 FAQ entries**.
- **`legal/LegalPages.tsx`**: added the forwarded-invitations privacy bullet and 60-day auto-deletion notice.
- **`FirstRunGuide.tsx` & `PrepTutorial.tsx`**: added the forwarding tip.
- **`i18n/en.ts` & `i18n/my.ts`**: full English + Burmese translations (`// REVIEW: Thuzar (task 14)`).

## What was tested (real numbers)
- **Vitest (`cd my-interpreter && npm test -- --run`)**: **14 test files passed, 75 tests passed** (0 failed).
  - `src/__tests__/inviteInbox.test.ts` (4 tests): Svix signature verification (good / bad / >5 min drift), all 7 MIME fixtures in `supabase/functions/invite-inbox/fixtures/` (Outlook `text/calendar`, Gmail `invite.ics`, header-only forward, same-UID update preserving `used` status, `METHOD:CANCEL`, auto-reply ignored, `dmarc=fail` ignored, unknown sender pending + `op: 'link'`), frontend `sortInboxMeetings` → `inboxMeetingToCalendarEvent` → `apply` path, and migration RLS checks.
  - Existing 13 test files (including 100% `en`/`my` i18n key parity and honest-positioning checks) all passed.
- **Clean production build (`cd my-interpreter && rm -rf node_modules/.tmp && npm run build`)**: `tsc -b && vite build` **passed** (0 errors, 2251 modules transformed).
- **Playwright verification** (1280×800 desktop & 390×844 mobile, local `vite preview` + mocked routes, `15s`/`30s` timeouts):
  - `handoff/reports/screenshots/task14-link-result-1280.png` & `task14-link-result-390.png`
  - `handoff/reports/screenshots/task14-inbox-block-1280.png` & `task14-inbox-block-390.png`
  - `handoff/reports/screenshots/task14-help-1280.png` & `task14-help-390.png`
- **Not run**: `deno test` / `deno check` could not be run directly because `deno` is not installed on this host (`deno: command not found`). The Deno test file `supabase/functions/invite-inbox/index_test.ts` is included and all `invite-inbox/lib.ts` logic was executed through Vitest.

## What Claude must set before going live
1. **Apply migration**: `supabase/migrations/20261216120000_invite_inbox.sql`
2. **Deploy edge function**: `supabase/functions/invite-inbox` (and updated `_shared/notify.ts`)
3. **Environment variables (secrets) on Supabase Edge Functions**:
   - `RESEND_INBOUND_KEY`
   - `RESEND_INBOUND_WEBHOOK_SECRET` (`whsec_…`)
   - `INVITE_INBOX_ADDRESS` (default `meetings@vetrojunction.com`)
   - `APP_PUBLIC_URL` (e.g. `https://translate.lucas-dev-server.tech`)
   - `RESEND_API_KEY` (already used by `_shared/notify.ts` for outgoing replies)
4. **Resend webhook**: point `email.received` for `vetrojunction.com` to `${SUPABASE_PUBLIC_URL}/functions/v1/invite-inbox`.
5. **Thuzar**: review new Burmese strings marked `// REVIEW: Thuzar (task 14)` in `my-interpreter/src/i18n/my.ts`.
