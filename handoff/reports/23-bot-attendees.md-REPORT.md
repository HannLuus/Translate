# Task 23 — Bot attendee list

**Branch:** `feature/document-translation`  
**Status:** Built and tested with stand-ins. Ready for Claude review. Not deployed. The new table was **not** applied on the live database. The real Recall API was **not** called.

## What changed

When the meeting bot is in a call, the app now shows a small **In the meeting (N)** strip. Each name has a green dot while that person is still in the call. Tap the strip to expand the list. Matched people show their directory name and position. The timeline uses the same matched name, with the position on a second line.

If someone is not on the people list, one inline line asks: **New person: &lt;name&gt; — add name and position?** with **Add** and **Dismiss**. Add saves them to the account people list and updates the strip and the timeline at once. Dismiss hides that prompt for this meeting only. Nothing pops up over the translation.

A grey line under the strip says: **Two people on one device show as one name.**

The bot itself is never listed. Phone dial-ins stay unmatched and are labelled **Phone caller**.

When the meeting is saved, the attendee list goes into `people_snapshot`, with join and leave times. The minutes start with a block such as **Present: Aye Chan (Branch Manager), Ko Ko (CFO)**. Rejoins count once. The same block is used by the minutes email, download, and saved meetings.

The relay now listens for Recall join / leave / update events on the same websocket as the audio. A person who leaves and comes back keeps one row: earliest join time, `left_at` empty while they are in the call, and the visit times stored.

New migration file (Claude applies it): `supabase/migrations/20261224120000_bot_attendees.sql`.

Burmese UI lines are in `my.ts` and marked `// REVIEW: Thuzar (task 23)`.

## What was tested

Stand-ins only. No real Recall call.

- **deno check:** `bot-start`, `bot-status`, `bot-stop`, `botAttendees.ts`, `clean-and-summarize`, `email-minutes`, `bot-relay/main.ts`, `bot-relay/session.ts` — all passed.
- **deno test:** **22 passed, 0 failed**.
  - Name matching: titles, guest tags, **Ko Ko Lwin** stays **ko ko lwin**, phone numbers unmatched, a single common word never auto-matches, Burmese-script names match only when identical.
  - Bot self-exclusion by the name **Myanmar Meeting Assistant**, platform, and extra data.
  - Join / leave / rejoin keeps one attendee row.
  - Minutes block lists present, left early, and joined late once.
  - `bot-start` still asks Recall for the three participant events plus the audio event.
  - `bot-status` returns attendees only to the owner. A wrong owner still gets 404. In that test **Aye Chan** matched **Branch Manager**, and a phone-number name was labelled **Phone caller**.
  - Relay: join, speak, leave, rejoin wrote **1** `bot_attendees` row for **Aye Chan**. Earliest `joined_at` kept. `left_at` empty after rejoin. **2** visits. The bot participant was not stored. **1** named segment.
  - The older two-speaker relay test still passed: **2** segments, heard 2, sent 2, dropped 0, errors 0.
- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. **2,270** modules. **0** errors.
- **Vitest:** `npx vitest run` → **23 files, 135 tests, 0 failed**. New file `botAttendees.test.ts` has 6 tests.
- **Playwright:** Chromium, stand-in API, `setDefaultTimeout(15000)`, `setDefaultNavigationTimeout(30000)`, each width under `timeout 600`. Preview on `127.0.0.1:4183`, then stopped.
  - **820:** strip showed **In the meeting (2)**, **Aye Chan (Branch Manager)**, unmatched **Ko Ko**, and the grey limit line. After Add with position **CFO**, the prompt went away and the timeline showed **Ko Ko · CFO**. Minutes block: **Present: Aye Chan (Branch Manager), Ko Ko (CFO)**. `bot-start` **1**, status polls **6**, `bot-stop` **1**, minutes **1**, saved meetings **1**, workspace saves **1**.
  - **360:** same checks passed. `bot-start` **1**, status polls **8**, `bot-stop` **1**, minutes **1**, saved meetings **1**, workspace saves **2**.

This machine has Python Playwright, not Node Playwright, so the check ran as `timeout 600 python3 /tmp/task23-check.py`.

## Screenshots

In `handoff/reports/screenshots/`:

- `task23-strip-820.png` / `task23-strip-360.png` — In the meeting (2), unmatched Ko Ko prompt
- `task23-expanded-820.png` / `task23-expanded-360.png` — expanded list with green dots
- `task23-added-820.png` / `task23-added-360.png` — Ko Ko added as CFO
- `task23-minutes-820.png` / `task23-minutes-360.png` — Present block on the minutes

## What is left

Claude to review, apply the additive migration, and deploy from `feature/document-translation`. A real Teams meeting is the remaining live check: admit **Myanmar Meeting Assistant**, confirm the attendee strip, add one unmatched person, and open the minutes. Thuzar still needs to review the new Burmese lines.
