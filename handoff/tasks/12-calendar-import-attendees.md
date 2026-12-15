# Task 12 — Pick a meeting from your Outlook / Google calendar → names + emails filled in

Written by Claude, 15 Dec 2026. Lucas: *"In Team Tasks we can already add calendars. Reuse that here, so when we add
the Outlook calendar we immediately have all the people in the meeting and their email addresses from the invitation."*

## Why
Preparation (task 08) is what makes Burmese names come out right, and emailing minutes (task 11) needs attendee emails.
A booked meeting invitation already holds BOTH. One tap should fill the meeting profile.

## Reuse (copy, don't import across repos)
Team Tasks already does this, tested and live: `/root/team-tasks/functions/calsync/providers.ts`
(Google Calendar + Microsoft Graph: `toEv()` gives title, notes, start/end, organizer, attendees [name+email, rooms
removed], join link) and `/root/team-tasks/functions/calsync/ics.ts` (.ics parsing incl. ORGANIZER/ATTENDEE),
plus the OAuth start/callback + AES-GCM token storage in `calsync/index.ts`. Copy the needed parts into
`supabase/functions/_shared/calendar/` and keep the same style. READ-ONLY here: we never write to anyone's calendar.

## Build
1. **Three ways to bring a meeting in** — in "Prepare meeting" a new top section **"Import from calendar"**:
   a. **Connect Outlook / Microsoft 365** (Microsoft Graph, delegated scopes `offline_access openid email User.Read
      Calendars.Read` — READ only). Env `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_TENANT` (default `common`).
   b. **Connect Google Calendar** (scope `openid email https://www.googleapis.com/auth/calendar.events.readonly`).
      Env `GOOGLE_CAL_CLIENT_ID`, `GOOGLE_CAL_CLIENT_SECRET`.
   c. **Upload or paste an invitation** (.ics file from Outlook/Gmail "download invite", or drag the invite in) —
      works with NO sign-in and NO approvals; parse in the browser or a small function using the copied ics parser.
   Buttons for a/b only show when the server says that provider is configured (status call), so the app works
   before the keys exist.
2. **Meeting list:** after connecting, show the next 14 days of meetings (title, day/time, number of people), today first.
   Tap one → fills the ACTIVE meeting profile (or creates a new profile named after the meeting):
   subject = meeting title; People = organizer + attendees (name, email; role blank; skip rooms/resources and the
   user's own address); briefing = first 1 000 chars of the invite text (agenda), with Teams/Zoom boilerplate
   ("Join on your computer…", dial-in numbers, meeting IDs, passcodes) stripped; keep the join link as a clickable
   link in the profile. Show what was added ("Added 6 people and the agenda") and let the user untick anything before saving.
   Attendee emails go into the email field from task 11, so "Email minutes" has them ticked automatically.
3. **Edge function `calendar`** (`requireUser`; no charge):
   `status` → {google, microsoft, linked:[{provider, account}]}; `start` → OAuth URL (state = signed, 10-min, bound to user);
   GET callback → stores tokens AES-GCM encrypted (`CAL_TOKEN_KEY`) in new table `calendar_links`
   (id, user_id, provider, account_email, enc_tokens, created_at, updated_at; RLS: owner select/delete only, no token
   column readable by the client — expose via a view without tokens) → redirects to `${APP_PUBLIC_URL}/?cal=ok`;
   `events` → next 14 days (refresh token when needed); `disconnect` → deletes the link (and revokes at Google).
   Redirect URI: `${SUPABASE_PUBLIC_URL}/functions/v1/calendar/callback`.
4. **Privacy text** (consent line next to the buttons, and in `legal/LegalPages.tsx` privacy section):
   "We only READ your meetings to fill in names, emails and the agenda for the meeting you pick. We never change your
   calendar and you can disconnect at any time." Add Microsoft and Google calendar to the processors list.
5. i18n en + my (`// REVIEW: Thuzar (task 12)`).

## ★ Names are the main prize (Lucas, 15 Dec): "the names of the people make the translation much more accurate"
The People list is already sent to the AI with every segment (`directoryEntriesToText` in `App.tsx` → `meetingContext`).
So the import must get the BEST possible name for every attendee — not just the email:
1. Use the display name from the invitation (e.g. "Kyaw Zin Tun", "Daw Khin Thida").
2. When there is no display name, build one from the email: `kyaw.zintun@x.com` / `kyaw_zin_tun@` / `kyawzintun@`
   → "Kyaw Zin Tun" (split on . _ - and known Burmese name syllables: Kyaw, Zin, Tun, Aung, Min, Htet, Hlaing, Khin,
   Thida, Su, Myat, Thu, Zar, Win, Naing, Oo, Phyo, Thet, Hnin, Wai, Yan, Lin, Soe, Moe, Nyein, Ei, Mya, Myo, Htun,
   Thant, Pyae, Sandar, Nandar, Hein, Zaw, Kyi, Maung … keep the list in one file, easy to extend). Mark these as
   "guessed from email" so the user can fix them in the review screen.
3. Keep honorifics the user types (U, Daw, Ko, Ma, Saya, Sayama) — the review screen offers a quick U/Daw/Ko/Ma chip per person.
4. **Burmese spelling for each name:** after import, ONE cheap AI call (same Gemini setup, no thinking, short prompt,
   not charged to the user) returns the Burmese-script spelling of each name ("Kyaw Zin Tun" → "ကျော်ဇင်ထွန်း").
   Store it with the person; `directoryEntriesToText` then sends "U Kyaw Zin Tun (ဦးကျော်ဇင်ထွန်း) — role" so the
   AI can match what it HEARS in Burmese to the right English spelling. The user can correct it. Also do this for
   names typed by hand (button "Add Burmese spellings").
5. Company names from the email domains (e.g. @yoma.com.mm → "Yoma") go in as one glossary/place line
   ("Companies in this meeting: …"), skipping gmail/outlook/yahoo/hotmail.
6. Dedupe people across imports (same email = same person; keep the user's edits).

Tests for 2 (5 email shapes), 4 (fake AI stand-in; format of the context line), 5 (free-mail domains skipped), 6.

## Files you MAY change / add
`supabase/functions/calendar/` (new) (its `names` op does the Burmese-spelling call, `requireUser`, max 60 names, no charge), `supabase/functions/_shared/calendar/` (new), new migration, `ScenarioProfilePanel.tsx`,
NEW `src/components/CalendarImport.tsx`, `src/services/*` (new calls), `types.ts`, `legal/LegalPages.tsx`, i18n, css, tests.
Do not touch billing, payments, auth, other functions.

## Test (no real Google/Microsoft needed)
- Stand-in fake Graph + Google APIs (same trick as Team Tasks tests: all provider URLs come from env —
  `MS_GRAPH`, `MS_AUTH_URL`, `MS_TOKEN_URL`, `GOOGLE_API`, …) for OAuth + events; unit tests for invite boilerplate
  stripping, room/self removal, .ics parsing (Outlook + Google samples with 5 attendees), token never returned to client,
  other user's link not visible.
- Playwright 390 + 1280: import section, meeting list, "Added 6 people" review screen, filled profile.
- deno check, `npm run build`, all tests green. Do NOT apply migrations live; do NOT register any Google/Microsoft app.

## Report
`handoff/reports/12-calendar-import-attendees.md-REPORT.md` incl. migration names and the exact env vars + redirect URI
Claude must set. Commit + push branch `feature/document-translation`. STOP.
