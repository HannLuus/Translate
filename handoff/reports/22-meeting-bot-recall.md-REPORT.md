# Task 22 — Meeting bot (Recall.ai)

**Branch:** `feature/document-translation`  
**Status:** Built and tested with stand-ins. Ready for Claude review. Not deployed. The new tables were **not** applied on the live database. The real Recall API was **not** called.

## What changed

For an online meeting the first setup step now asks **How should I listen?** with two equal buttons: **Send the bot (recommended)** and **I will share my screen**. Pasting a Teams / Zoom / Meet link selects the bot. The old tab-share flow is still there as the fallback.

When the bot is used, the app calls `bot-start`. One status line then changes by itself: **Sending the bot…** → **The bot is waiting in the lobby — please admit "Vetro Junction Interpreter" in Teams** → **Listening — 2 people**. Lines appear in the same meeting view, with each person’s real name. **My voice** and **Reconnect** stay hidden in bot mode. **Advanced & diagnostics** stays. **Stop** calls `bot-stop`. If the meeting does not allow bots, one button switches to screen sharing.

If the user’s own internet drops, the bot keeps working on the server. When the app comes back it asks for the lines again from the start and rebuilds the timeline. The task-21 offline banner is reused.

A Deno relay (`bot-relay/`) receives each person’s audio from Recall, cuts it into sentences, and sends those sentences to the existing `interpret` function. It does not build a second translation path. The relay charges wall-clock time (60 seconds every 60 seconds, at least 1 minute). `interpret` does not charge per second for those bot calls.

Saved meetings keep the speaker name on each line, so minutes, email, and Continue still work.

Burmese UI lines are in `my.ts` and marked `// REVIEW: Thuzar (task 22)`.

New migration file (Claude applies it): `supabase/migrations/20261224100000_bot_meetings.sql` — `bot_meetings` and `bot_segments`, with read-own-rows security.

## What you must set (Claude)

On the functions container, never hard-code:

- `RECALL_API_KEY`
- `RECALL_REGION` = `ap-northeast-1`
- `BOT_RELAY_WS_URL` — public `wss://` base of the relay
- `BOT_RELAY_SECRET` — random string used to sign per-meeting tokens

The relay also needs the same `BOT_RELAY_SECRET`, plus `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_ANON_KEY` (or `INTERPRET_URL`). Optional: `RECALL_API_KEY`, `RECALL_REGION`, `BOT_RELAY_PORT`.

Start the relay:

```
cd /root/projects/translate-agy
deno run --allow-net --allow-env --allow-read bot-relay/main.ts
```

It listens on **`127.0.0.1:8791`**, path **`/ws`**. Put Caddy in front so Recall can reach `wss://…/ws/?t=…`.

## What was tested

- **deno check:** `bot-start`, `bot-stop`, `bot-status`, `interpret`, `bot-relay/main.ts` — all passed.
- **deno test:** **14 passed, 0 failed**.
  - Token sign/verify, URL allow-list, websocket URL shape, interpret bot-branch auth (no secret stays on the normal login path; wrong secret is 401).
  - `bot-start`: bad link → 400; no balance → 402; happy path returns a meeting id and creates a Recall bot named **Vetro Junction Interpreter**; wrong owner on `bot-status` → 404; `bot-stop` marks ended.
  - Utterance detector on 16 kHz PCM: a 900 ms sentence is kept; a 200 ms click is ignored.
  - Billing with a fake clock: 60 s at 60 s and again at 120 s, then 15 s remainder (135 s total). A 12 s call still bills the 1-minute minimum.
  - Relay integration: local websocket, two participants (**Aye Chan**, then **Ko Ko**), stand-in `interpret` and database. Result: **2** `bot_segments`, idx **1** then **2**, names in that order. Counts: heard 2, sent 2, dropped 0, errors 0.
- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. **2,268** modules. **0** errors.
- **Vitest:** `npx vitest run` → **22 files, 128 tests, 0 failed**. New file `meetingBot.test.ts` has 6 tests.
- **Playwright:** Chromium, stand-in API, `setDefaultTimeout(15000)`, each width under `timeout 600`.
  - **820** and **360**: wizard step 1 showed the two listen buttons and the link field. After Start: **Sending the bot…** (shown once), then the lobby line (shown once), then **Listening — 2 people** (shown once). Timeline showed **Aye Chan** and **Ko Ko**. `bot-start` calls: **1**. Status polls: **5**. `bot-stop` calls: **1**. Saved meetings: **1**.

This machine has Python Playwright, not Node Playwright, so the check ran as `timeout 600 python3 /tmp/task22-check.py`.

## Screenshots

In `handoff/reports/screenshots/`:

- `task22-wizard-820.png` / `task22-wizard-360.png` — first setup step with the listen choice and pasted link
- `task22-setup-820.png` / `task22-setup-360.png` — main screen ready to send the bot
- `task22-sending-820.png` / `task22-sending-360.png` — Sending the bot…
- `task22-lobby-820.png` / `task22-lobby-360.png` — lobby admit line
- `task22-listening-820.png` / `task22-listening-360.png` — Listening — 2 people, named timeline

## What is left

Claude to review, apply the additive migration, set the four env vars, install the relay as a service behind Caddy, and deploy from `feature/document-translation`. A real Teams meeting (admit the bot from the lobby) is the remaining live check. Thuzar still needs to review the new Burmese lines. Calendar auto-join, signed-in bots, and Zoom/Meet polish are later tasks.
