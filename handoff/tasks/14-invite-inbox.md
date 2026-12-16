# Task 14 — "Send us your invitation": forward a meeting invite to meetings@vetrojunction.com

Written by Claude, 16 Dec 2026. This idea came from Lucas.

Outlook connect (task 12) needs Microsoft approval, and some companies' IT blocks it. **Every** meeting invitation
email already carries the title, time, agenda and the full attendee list (names + emails), whatever the calendar:
Outlook, Teams, Google, Zoom. So the customer **forwards the invitation to `meetings@vetrojunction.com`** (or adds
that address as an attendee). Our server reads it, and the meeting waits in their app with every name filled in.
This is not a bot. Nothing joins the call; we only read the invitation email.

Lucas (16 Dec): *"You also need to have clear instructions around this so that everybody knows ... what this is
all about ... so we don't have issues of people not understanding the purpose. Clear step-by-step instructions and
an explanation of why this is important."* **The help and teaching part (C) carries as much weight as the code.**

## Plumbing (Claude sets this up; you only code against it)
- Resend receives mail for vetrojunction.com and calls a webhook (event `email.received`, Svix-signed) at
  `${SUPABASE_PUBLIC_URL}/functions/v1/invite-inbox`.
- The webhook body has `data.email_id`, `data.from`, `data.to[]`, `data.subject`. To get the full message:
  `GET https://api.resend.com/emails/receiving/{email_id}` (Bearer `RESEND_INBOUND_KEY`). That returns
  `raw.download_url`; download the raw MIME from it.
- ⚠ **Every request to api.resend.com AND the raw download must send a custom `User-Agent`**
  (e.g. `MyanmarMeetingAssistant/1.0`). Cloudflare answers the default agent with 403 "error code: 1010".
- Env: `RESEND_INBOUND_KEY`, `RESEND_INBOUND_WEBHOOK_SECRET` (Svix `whsec_…`),
  `INVITE_INBOX_ADDRESS` (default `meetings@vetrojunction.com`). Sending replies uses the existing `_shared/notify.ts`
  Resend path, with the from address set to `Myanmar Meeting Assistant <meetings@vetrojunction.com>`.
- Reference implementation (Svix check, receiving API, MIME parse, User-Agent), in Python:
  `/root/vetro-mail-forward/forwarder.py`. Read it, don't import it.

## A. Edge function `invite-inbox` (new folder; no charge to the user)
1. Verify the Svix signature (`svix-id`, `svix-timestamp`, `svix-signature`; reject a timestamp more than 5 minutes
   old). If it fails, return 401. Answer 200 quickly. Dedupe on `email_id` (unique column), so a retry does nothing.
2. Ignore mail that is not addressed to `INVITE_INBOX_ADDRESS` (the same Resend account gets other domains' mail).
   Ignore our own outgoing address (loop guard), mailer-daemon and auto-replies (`Auto-Submitted` other than `no`,
   `X-Autoreply`, out-of-office subjects).
3. Parse the raw MIME. In this order:
   a. a `text/calendar` part, or an `.ics` attachment, including inside a forwarded `message/rfc822` part
      → reuse `_shared/calendar/ics.ts` (ORGANIZER/ATTENDEE with CN names). If an invite is CANCELLED
      (`METHOD:CANCEL`), mark the stored meeting as cancelled;
   b. no calendar part: parse the forwarded header block in the body
      ("From: / Sent: / To: / Cc: / Subject:", plus Gmail's "---------- Forwarded message ---------" and
      Outlook's "-----Original Message-----"; English, and Burmese Outlook labels if easy) → names + emails;
   c. then `stripInviteBoilerplate()` from `_shared/calendar/invite.ts` for the agenda and join link.
   Drop rooms/resources and `meetings@vetrojunction.com` itself from the people (reuse the invite.ts filters).
4. **Who is the customer?** Match the sender (`From`, lower-case) against `auth.users.email`, then against the new
   table `inbox_addresses` (user_id, email unique, verified_at). When the sender added us as an ATTENDEE, the
   organizer is the sender, so the same match works.
   - **Spoofing guard:** read the raw `Authentication-Results` header. If it shows `dmarc=fail`, or both
     `spf=fail` and `dkim=fail`, store nothing and stop.
5. **Known sender:** upsert into the new table `inbox_meetings` (id, user_id, email_id unique, ical_uid, received_at,
   title, starts_at, ends_at, organizer jsonb, people jsonb [{name,email,guessed}], agenda, join_url, status
   `new|used|cancelled`, from_email). The same `ical_uid` arriving again (an organizer's update) **updates** the row
   and keeps the user's status. RLS: owner can select, update `status`, and delete. Only the service role inserts.
   Then send a short reply to the sender (en + my in one mail, plain): *"Got it: 'Weekly sync', Thu 18 Dec 10:00,
   7 people. Open Myanmar Meeting Assistant → Prepare meeting → From your invitations."*
6. **Unknown sender:** store it in `inbox_pending` (email_id, from_email, parsed json, token hash, expires in
   7 days) and reply once per address per day: *"We received your meeting invitation, but this email address is not
   linked to a Myanmar Meeting Assistant account. Tap here to link it (sign in first): <link>"* → `APP_PUBLIC_URL`
   `/?link-inbox=<token>`. When a signed-in user opens that link, the app calls the function with `op:'link'`
   (POST, `requireUser`). The function adds the address to `inbox_addresses` (verified, because the link went to that
   mailbox) and moves the pending invite into `inbox_meetings`. Never reveal anything about accounts to an unknown
   sender beyond that text.
7. POST `op:'list'` / `op:'mark'` / `op:'delete'` with `requireUser`, for the app (or use the tables directly via
   RLS; your choice, but keep the tokens and pending rows server-only).
8. Migration in `supabase/migrations/` (new timestamp), with RLS and grants as in `20261215170000_calendar_links.sql`.
   Claude applies it to live.

## B. In the app
1. **Prepare meeting → "Import from calendar"** (task 12 section): a new FIRST block, **"Send us your invitation"**:
   - the address `meetings@vetrojunction.com`, big and readable, with a **Copy** button, and on phones a
     **mailto** button ("Open my email");
   - one line of why (see C1) and a "How?" link that opens the help section;
   - **"From your invitations"** list: newest first, upcoming meetings on top (title, day/time, N people,
     "received 5 min ago"). Tapping one runs the SAME path as an .ics upload (`onApply` in `CalendarImport.tsx`,
     including the review screen with untick, U/Daw/Ko/Ma chips and Burmese spellings) and marks it `used`.
     Cancelled ones are greyed out with "Cancelled by the organizer". Swipe/✕ deletes.
   - It refreshes when the panel opens and every 20 s while open (no realtime needed). When a new one arrives while
     the panel is open, show a small toast: "New invitation: Weekly sync (7 people)".
2. **Account → "My email addresses for invitations"**: the account email (fixed) plus linked addresses, each with ✕
   to remove. "Add another address" sends a link email to that address (same token flow as A6).
3. Handle `/?link-inbox=<token>`: if not signed in, sign in first and then continue; show the result in plain words
   ("Done: invitations from kyaw@company.com now arrive in your account. 1 invitation was waiting and has been added.").

## C. Clear instructions: why, how, where (Lucas's main point)
Use the same teaching style as task 08 (`PrepTutorial.tsx`, `PrepCoach.tsx`, `FirstRunGuide.tsx`): short, concrete,
"monkey see, monkey do".
1. **Why (show it everywhere the feature appears, one or two sentences):**
   "Burmese names are the hardest part of translation. When the app knows who is in the meeting, it writes
   U Kyaw Zin Tun correctly instead of guessing. Forwarding the invitation gives the app every name in 10 seconds,
   with nothing to type." In the help, link the existing proof (`handoff/reference/context-demo.md`, the same
   Burmese audio heard as "Ukraine/Putin" without context vs. the right names with context; there is already a
   demo player from task 08; reuse it).
2. **How: numbered steps, one card per mail program**, each 3–4 steps with the exact button names:
   - **Outlook (Windows/Mac app):** open the meeting in your calendar → **Forward** (in the meeting's toolbar;
     for a meeting you organize: **⋯ → Forward**) → type `meetings@vetrojunction.com` → **Send**.
   - **Outlook on the web / new Outlook:** open the meeting → **⋯** → **Forward** → address → **Send**.
   - **Outlook phone app:** open the invitation email → **⋯** → **Forward** → address → send.
   - **Teams calendar:** Teams meetings live in Outlook, so use the Outlook steps (say this plainly).
   - **Gmail / Google Calendar:** open the invitation EMAIL in Gmail → **Forward** → address → **Send**
     (forwarding from inside Google Calendar works too: event → **⋯** → **Options → Forward**? Only include menu names you
     have verified in Google's or Microsoft's own help pages; if unsure, describe the invitation-email route only).
   - **Zoom / anything else:** forward the invitation email.
   - **Second way (organizers):** add `meetings@vetrojunction.com` as an attendee when you create the meeting.
     ⚠ Say clearly: **everyone in the meeting will then see "meetings@vetrojunction.com" in the attendee list**.
     If you don't want that, forward instead. Forwarding is the recommended way.
3. **What happens next** (a 3-picture strip or 3 numbered lines): you forward → within a minute you get a
   "Got it" email → in the app, Prepare meeting → From your invitations → tap the meeting → check the names → Save.
4. **Privacy (short, honest, in the help AND `legal/LegalPages.tsx`):** "We only read the invitation you send us:
   title, time, agenda, names and email addresses. We use it only to prepare YOUR meeting. We never email the other
   attendees, never join the meeting, and never share or sell the information. Delete an invitation in the app any
   time; unused invitations are deleted after 60 days." → build that 60-day cleanup (a daily cleanup in the
   function on each call is fine, or a SQL function Claude can schedule; say which in the report).
5. **Questions people will ask** (FAQ entries): "Will the other people know?" (No, not when you forward.) / "I sent
   it from my work email, but my account uses Gmail" (link it, B2) / "Nothing arrived" (check the address; the "Got it"
   email comes within a minute; check spam) / "Does it record the meeting?" (No.) / "Can I do this for a meeting I'm
   only invited to?" (Yes, forward it.)
6. Add a step to the first-run guide / meeting-prep tutorial: "Tip: forward your meeting invitation to
   meetings@vetrojunction.com and the names fill themselves in."
7. Everything in en + my (`// REVIEW: Thuzar (task 14)`). Burmese: keep the address and button names (Forward,
   Send) in English, because that is what people see in their mail app.

## Tests (report real numbers)
- Deno tests for: Svix check (good / bad / old timestamp), MIME fixtures in `supabase/functions/invite-inbox/fixtures/`:
  an Outlook forward with a text/calendar part, a Gmail forward with an invite.ics attachment, a forward with no
  calendar part (header block only), a CANCEL, an update with the same UID, an auto-reply (ignored), a dmarc=fail
  mail (ignored), an unknown sender (pending + reply). Use a stand-in for the Resend API (no network in tests).
- vitest for the app list → apply path. `npm run build` must pass from a clean state (`rm -rf node_modules/.tmp`
  first; tsc results were wrong last time because of a stale cache).
- Screenshots (phone + desktop): the "Send us your invitation" block, the list, the help cards, the link-address result.
- Follow the README no-hang rules.

## Files you MAY change (this task only)
`CalendarImport.tsx`, `App.tsx` (small), `PrepTutorial.tsx`, `PrepCoach.tsx`, `FirstRunGuide.tsx`, the help pages,
`legal/LegalPages.tsx`, `i18n/en.ts`, `i18n/my.ts`, `_shared/notify.ts` (only to allow a from-address override),
plus new files.

## Never
Push to main, touch the live server or DB, create Resend webhooks/domains/keys, or change DNS. Claude does those.
