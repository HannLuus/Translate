# Task 21 — Bad internet: never lose audio, reconnect in one tap, and stitch several sessions into ONE meeting

Written by Claude, 23 Dec 2026. Lucas: *"Our internet is sometimes not good and I have to switch from one network to another in a meeting. Then Teams ends.
Can our app wait/reconnect so the meeting carries on? And if not, when I have 2-4 sessions of the same meeting, stitch them together so we get ONE set of
meeting minutes."* Teams itself is Microsoft's (the user rejoins with the same link); this task is about OUR side. Keep it simple: no extra buttons the user must remember.
Builds on tasks 17-20 (already on the branch; pull first). Do not change `supabase/functions`.

## Build
1. **Network drop must not lose or burn audio.** Listen to `window` `offline`/`online` events (and failed fetches).
   - While offline: keep capturing mic and meeting audio into the durable store (`segmentStore.ts`), pause the upload workers, and do NOT count
     failed attempts toward `MAX_SEGMENT_ATTEMPTS` (offline failures are not real failures).
   - Show ONE calm banner: "Connection lost. Your audio is being kept safe and will be translated when the internet is back." with the number of
     minutes waiting. On `online`: the banner turns into "Back online — catching up…" and the queue drains automatically (2 workers as now).
   - Same when the network SWITCHES (wifi → mobile): treat the first failed request after a switch as transient; retry with back-off (2, 5, 10, 20 s, then every 30 s while the session is open).
2. **One-tap reconnect when capture ends.** Today `onStall` (App.tsx ~1692) stops everything and says "tap Start and share again". Change: when the
   tab share ends (`track_ended`) or the audio context is suspended, KEEP the session, the saved meeting, the queue and the transcript; stop only the
   capture and show a big button **"Reconnect — choose the Teams tab again"**. One tap restarts capture (new `getDisplayMedia` + mic) inside the SAME session
   and the SAME saved meeting; a line "— Reconnected 14:32 —" is added to the transcript. Also restart the mic capture if its track ended.
   Auto-try to resume the audio context silently first; show the button only if that fails.
3. **Stitching: "Continue this meeting".**
   - In **Saved meetings**, every meeting gets a **Continue** button: it opens the meeting setup with the same subject/briefing/people and, on Start, appends to the
     SAME saved meeting (same `savedMeetingId`, segments appended, a divider line "— Session 2 · 14:40 —" added).
   - When the user presses Start and the last saved meeting was updated less than 3 hours ago, ask ONE question with two big equal buttons:
     **"Continue "<subject>"?"** [Continue it] [Start a new meeting]. Default highlighted = Continue when the subject matches or the gap is < 30 min.
     Remember nothing else; no extra settings.
   - Tabs/fields: store a `sessions` array on the saved meeting (start, end, reason: normal / reconnected / continued) — additive jsonb column
     `saved_meetings.sessions` via a NEW migration file (`20261223130000_saved_meetings_sessions.sql`, additive, `if not exists`; Claude applies it).
4. **One set of minutes.** Minutes, action items, email-minutes and search must be built from ALL segments of the saved meeting in time order, across sessions,
   as one document: "Meeting minutes — 3 sessions (11:00-11:20, 11:25-11:50, 12:05-12:30)". Duplicates at the join (overlap) are removed with the existing text-merge logic.
   Billing/usage stays per recorded second (no change).
5. i18n in `en.ts` / `my.ts`, Burmese lines marked `// REVIEW: Thuzar (task 21)`. Plain short words.
6. Add one line to the help text: "If the internet drops: your audio is kept. If Teams ends, rejoin with the same link, then tap Reconnect here."

## Tests and report
- vitest: offline attempts not counted; queue drains after `online`; stall keeps the session; continue appends to the same meeting id with a divider;
  minutes builder merges 3 sessions in order and removes join-overlap duplicates.
- Playwright (15 s timeouts, `timeout 600`): simulate `context.setOffline(true)` for 20 s during a mocked meeting → banner shows, nothing lost, queue drains after
  `setOffline(false)`; end the fake tab track → Reconnect button appears and works; start → Continue prompt → one saved meeting with 2 sessions. Screenshots 360 and 820 wide.
- `rm -rf node_modules/.tmp && npm run build`, `npx vitest run` pass. Report `handoff/reports/21-survive-bad-internet.md-REPORT.md`, plain English, real numbers.
  Commit, push branch `feature/document-translation`, never main. Do not run migrations live. Stop.
