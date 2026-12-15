# Task 11 — Email the minutes, sharper action items, search past meetings

Written by Claude, 15 Dec 2026, after comparing with Read.ai (no Burmese support). Lucas chose exactly these three.
Lucas's decisions — do NOT build: a bot that joins meetings, calendar auto-join, audio/video recording or playback
(Teams already records; we never store audio), Slack/CRM integrations, speaker coaching.

## 1. Email the minutes after the meeting
- In the minutes view of a saved meeting: button **"Email minutes"** → small dialog: recipients (the user's own
  email pre-ticked; plus email addresses — add an OPTIONAL `email` field to the attendee entries in
  `ScenarioProfilePanel` "People" so attendees with an email are listed as tick boxes), optional personal note,
  language: English / English + Burmese original.
- NEW edge function `email-minutes` (`requireUser` from `_shared/billing.ts`; NO charge): loads the saved meeting
  by id, checks `user_id` = caller, renders a clean branded HTML email (subject: "Minutes: <meeting title> — <date>";
  sections Summary, Decisions, Action items, Open questions; transcript as a link back to the app, NOT pasted in full),
  sends with Resend (`RESEND_API_KEY`, `RESEND_FROM_EMAIL` already set; reply-to = the user's email; footer
  "Sent with Myanmar Meeting Assistant — by Vetro Junction" + link to https://meetings.vetrojunction.com/).
- Limits: max 20 recipients per send, max 10 sends per user per hour (store in a new table `minutes_emails`
  (id, user_id, meeting_id, recipients int, created_at) — migration + RLS: owner select only). Validate emails.
  Respect `NOTIFY_DRY_RUN` (log instead of send when 'true').
- Text on the dialog: "Everyone you pick gets the summary, decisions and action items by email."

## 2. Sharper action items
- In `_shared/gemini.ts` `generateMeetingMinutes`: action items become objects
  `{ task: string; owner?: string; due?: string }` — owner taken from the attendee names in the meeting context when
  said, `due` only when a date/day was actually said (never invent). Keep `actionItems: string[]` filled too
  (`"Owner — task (due)"`) for old saved meetings and old clients; add `actionItemsDetailed`.
- Minutes view + email: show action items as a checklist table (Task / Who / When). Old meetings without the new
  field still display.
- Do not raise cost: same model, same single call; only the JSON shape and prompt wording change.

## 3. Search across past meetings
- In "Saved meetings": a search box at the top. Searches title, minutes (summary, decisions, action items) and the
  English + Burmese transcript text of the user's own meetings. Results list: meeting title, date, and the matching
  line with the hit highlighted; tap → opens that meeting scrolled to the segment.
- Implement in Postgres: migration adding a generated `search_text` (or a SQL function) + `pg_trgm` / `ILIKE`
  index on `saved_meetings`, called through an RPC `search_saved_meetings(q text)` with `security invoker` so RLS
  limits it to the caller's rows. Must work for Burmese text (no English-only stemming; trigram/ILIKE is fine).
- No AI call for search (free, fast).

## Files you MAY change / add
`supabase/functions/email-minutes/` (new), `supabase/functions/_shared/gemini.ts` (minutes prompt + JSON shape only),
new migration(s) in `supabase/migrations/`, `my-interpreter/src/services/meetingsDb.ts`, `types.ts`,
the saved-meetings + minutes UI components, `ScenarioProfilePanel.tsx` (attendee email field only), `api.ts`
(new call only), i18n en + my (`// REVIEW: Thuzar (task 11)`), css, tests. Do not touch billing, payments, auth.

## Test
- deno check on the new function; unit tests: recipient validation, rate limit, owner check (other user's meeting → 404),
  action-item parsing with/without owner/due, old string-only minutes still render; search RPC returns only own rows
  (two test users) and finds a Burmese word.
- Playwright screenshots 390 px + 1280 px: email dialog, action-item table, search with a highlighted hit.
- `npm run build` + all tests green. Do NOT apply migrations to the live DB — Claude does that.

## Report
`handoff/reports/11-email-minutes-actions-search.md-REPORT.md` incl. the exact migration file names.
Commit + push branch `feature/document-translation`. STOP.
