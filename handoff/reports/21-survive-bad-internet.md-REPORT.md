# Task 21 — Bad internet: keep audio, reconnect, stitch sessions

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed. No edge function was changed. The new `sessions` column was **not** applied on the live database.

## What changed

If the internet drops in a meeting, the app keeps recording and holds the audio. A calm banner says: “Connection lost. Your audio is being kept safe and will be translated when the internet is back.” with the minutes waiting. Upload workers pause. A failed try while offline does **not** count toward the 4-try limit. When the internet comes back, the banner says “Back online — catching up…” and the same 2 workers drain the queue. A wifi-to-mobile switch is treated the same way: retry after 2, 5, 10, 20 seconds, then every 30 seconds while the meeting is open.

If Teams sharing ends, the meeting stays open. The saved meeting, the queue and the transcript stay. Only capture stops. A big button **Reconnect — choose the Teams tab again** appears. One tap starts capture again in the same meeting and adds a line such as “— Reconnected 14:32 —”. If the phone pauses the audio engine, the app first tries to start it again on the same share; the button shows only if that fails. If the microphone for “my voice” stops, the app starts the mic again.

Saved meetings now have a **Continue** button. It opens meeting setup with the same subject and people. On Start, lines are added to the **same** saved meeting, with a divider “— Session 2 · 14:40 —”. If you press Start and the last saved meeting was updated less than 3 hours ago, the app asks once: Continue “subject”? with two equal buttons, **Continue it** and **Start a new meeting**. Continue is highlighted when the subject matches or the gap is under 30 minutes.

Minutes, search and email minutes use every line of that saved meeting, in time order. Duplicate lines at the join are removed with the existing text-merge. Billing is still per recorded second.

Help text now says: “If the internet drops: your audio is kept. If Teams ends, rejoin with the same link, then tap Reconnect here.”

Burmese UI lines are in `my.ts` and marked `// REVIEW: Thuzar (task 21)`.

New migration file (Claude applies it): `supabase/migrations/20261223130000_saved_meetings_sessions.sql` — additive `sessions` jsonb on `saved_meetings`. The app still saves meetings if that column is not there yet.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. 2,265 modules. 0 errors.
- **Vitest:** `npx vitest run` → **21 files, 122 tests, 0 failed**. New file `surviveBadInternet.test.ts` has 6 tests: offline/network failures are not counted; backoff is 2, 5, 10, 20 then 30 seconds; the queue waits and then drains after online; stall keeps session, saved meeting, queue and transcript; continue keeps the same meeting id and adds a Session 2 divider; minutes from 3 sessions stay in order and drop the repeated join lines.
- **Playwright:** Chromium fake microphone and fake tab share, `setDefaultTimeout(15000)`, each width under `timeout 600`. Mocked sign-in and mocked `/interpret`.
  - Offline 20 seconds at **820** and **360**: banner showed “Connection lost… **1 min waiting**.” Stop stayed on screen. After going back online the banner became “Back online — catching up…”. Interpret calls: **1**. The line **The generator is ready for tomorrow.** appeared.
  - Tab share ended at **820** and **360**: Reconnect button appeared. After one tap, `getDisplayMedia` had been called **2** times and the transcript contained **Reconnected**.
  - Start with a meeting saved minutes earlier at **820** and **360**: prompt “Continue "Fuel meeting"?”. After Continue it: **1** saved meeting, **2** sessions (`normal`, `continued`), **2** stored segments.

This machine has Python Playwright, not Node Playwright, so the check ran as `timeout 600 python3 /tmp/task21-check.py`.

## Screenshots

In `handoff/reports/screenshots/`:

- `task21-offline-820.png` / `task21-offline-360.png` — connection-lost banner, meeting still recording
- `task21-online-820.png` / `task21-online-360.png` — after the internet returned, the meeting line is on screen
- `task21-reconnect-820.png` / `task21-reconnect-360.png` — Reconnect button after the tab share ended
- `task21-continue-820.png` / `task21-continue-360.png` — Continue “Fuel meeting”? with two equal buttons

## What is left

Claude to review, apply the additive `sessions` migration, and deploy from `feature/document-translation`. A real meeting with a short internet drop, and a real Teams re-share after Reconnect, are the remaining live checks. Thuzar still needs to review the new Burmese lines.
