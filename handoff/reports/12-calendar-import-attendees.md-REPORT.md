# Task 12 Report — Pick a meeting from your Outlook / Google calendar → names + emails filled in

**Branch:** `feature/document-translation`  
**Date:** 2026-12-15  
**Migration file:** `supabase/migrations/20261215170000_calendar_links.sql`

## What now works (plain English)

### 1. Import from calendar (Outlook, Google Calendar, or `.ics` invite)
- **Prepare meeting (`ScenarioProfilePanel.tsx`, `CalendarImport.tsx`)**: Added a new top section **"Import from calendar"** with:
  - **Connect Outlook / Microsoft 365** button (shown when server reports Microsoft is configured; read-only scopes `offline_access openid email User.Read Calendars.Read`).
  - **Connect Google Calendar** button (shown when server reports Google is configured; read-only scope `openid email https://www.googleapis.com/auth/calendar.events.readonly`).
  - **Upload `.ics` invite** (file picker, drag-and-drop, or **Paste invite** textarea) — works immediately with no sign-in and no app approvals.
  - Privacy consent line next to the buttons and in `legal/LegalPages.tsx` (plus Microsoft and Google Calendar added to the third-party processors list).
- **Next 14 days meeting list**: Shows upcoming meetings (today first) with title, day/time, and attendee count.
- **Review screen (`"Added X people and the agenda"`)**:
  - Lets the user choose **Fill active profile** or **Create new profile**, edit the meeting subject and agenda (Teams/Zoom/Google Meet boilerplate stripped, capped at 1,000 chars), and keeps the clickable **Meeting link**.
  - Lets the user untick anyone before saving.
  - Attendee emails are saved into `DirectoryEntry.email` so **Email minutes** (task 11) has them ticked automatically.

### 2. Names, honorifics, Burmese spellings & companies
- **Email-to-name guessing (`my-interpreter/src/lib/burmeseNames.ts`)**: When an invite has no display name, splits `.`, `_`, `-` and known Burmese name syllables (e.g. `kyaw.zintun@` / `kyaw_zin_tun@` / `kyawzintun@` → `Kyaw Zin Tun`) and marks them **"guessed from email"**.
- **Honorific chips**: Quick `U`, `Daw`, `Ko`, `Ma` chips per person on the review screen (while keeping any `U`/`Daw`/`Ko`/`Ma`/`Saya`/`Sayama` the user types).
- **Burmese script spellings**:
  - After picking a meeting, one uncharged call to `calendar` (`op: 'names'`, max 60 names, `gemini-2.5-flash` with `thinkingBudget: 0`) fetches Burmese script spellings (e.g. `Kyaw Zin Tun` → `ကျော်ဇင်ထွန်း`).
  - Also added **"Add Burmese spellings"** button in "People, places & branches" for names typed by hand.
  - `directoryEntriesToText` (`my-interpreter/src/lib/directoryFormat.ts`) now sends `"U Kyaw Zin Tun (ဦးကျော်ဇင်ထွန်း) — role"` in `meetingContext`.
- **Company names from email domains**: Extracts company names (e.g. `@yoma.com.mm` → `Yoma`, skipping `gmail.com`, `outlook.com`, `yahoo.com`, `hotmail.com`, etc.) into a `"Companies in this meeting: …"` place line.
- **Deduplication**: Re-importing the same email keeps the user's existing edits.

### 3. Edge function `calendar` & database migration
- **Migration `supabase/migrations/20261215170000_calendar_links.sql`**:
  - Creates `public.calendar_links` (`id`, `user_id`, `provider`, `account_email`, `enc_tokens`, `created_at`, `updated_at`, unique `(user_id, provider)`).
  - RLS: owner `select` and `delete` only; `enc_tokens` revoked from `anon` and `authenticated`; exposes `public.calendar_links_public` view (`security_invoker = true`) without tokens.
- **Edge function (`supabase/functions/calendar/index.ts`, `lib.ts`, `supabase/functions/_shared/calendar/*`)**:
  - `requireUser` on all POST ops, no balance charge.
  - `status`, `start` (signed 10-min HMAC state bound to `user_id`), `GET /callback` (AES-GCM encrypts tokens with `CAL_TOKEN_KEY`, redirects to `${APP_PUBLIC_URL}/?cal=ok`), `events` (14 days, refreshes expired access tokens, strips boilerplate/rooms/self), `disconnect` (deletes link + revokes at Google), `names` (max 60 names, no charge).

## What was tested (real numbers)
- **Unit tests (`cd my-interpreter && npm test`)**: **13 test files passed, 71 tests passed** (0 failed). Includes 6 new tests in `src/__tests__/calendarImport.test.ts` covering:
  - Stand-in HTTP fake Microsoft Graph + Google Calendar OAuth & events (`start`, `callback`, `status` never returning tokens, other user isolation, `events` room/self/boilerplate stripping, `names` AI stand-in & >60 guard, `disconnect` + Google revoke)
  - Outlook & Google `.ics` samples with 5 attendees + room/resource removal
  - Zoom/Teams/Meet boilerplate stripping & 1,000-char cap
  - 5 email shapes (`kyaw.zintun@`, `kyaw_zin_tun@`, `kyawzintun@`, `aungminhtet@`, `john.doe@`), honorific chips, and `directoryEntriesToText` Burmese format
  - Company extraction skipping free-mail domains & attendee deduplication
  - Migration RLS & `enc_tokens` column restriction checks
- **Production build (`cd my-interpreter && npm run build`)**: `tsc -b && vite build` **passed** (0 errors, 2248 modules transformed).
- **Playwright verification (1280×800 & 390×844, local preview + mocked calendar/Supabase routes, 15s/30s timeouts)**:
  - `handoff/reports/screenshots/task12-import-list-1280.png` & `task12-import-list-390.png`
  - `handoff/reports/screenshots/task12-review-1280.png` & `task12-review-390.png`
  - `handoff/reports/screenshots/task12-filled-1280.png` & `task12-filled-390.png`
- **Not run**: `deno check` could not be run because `deno` is not installed on this machine (`deno: command not found`).

## What Claude must set before going live
1. **Apply migration**: `supabase/migrations/20261215170000_calendar_links.sql`
2. **Deploy edge function**: `supabase/functions/calendar`
3. **Environment variables (secrets) on Supabase Edge Functions**:
   - `CAL_TOKEN_KEY` — random 32+ char secret for AES-GCM token encryption & OAuth state HMAC
   - `APP_PUBLIC_URL` — e.g. `https://translate.lucas-dev-server.tech`
   - `SUPABASE_PUBLIC_URL` — public Supabase API URL used to build the redirect URI
   - `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT` (optional, defaults to `common`)
   - `GOOGLE_CAL_CLIENT_ID`, `GOOGLE_CAL_CLIENT_SECRET`
   - `VERTEX_AI_API_KEY` (already set; used for `op: 'names'`)
4. **OAuth Redirect URI to register in Microsoft Entra & Google Cloud Console**:
   - `${SUPABASE_PUBLIC_URL}/functions/v1/calendar/callback`
5. **Thuzar**: Review new Burmese UI strings marked `// REVIEW: Thuzar (task 12)` in `my-interpreter/src/i18n/my.ts`.
