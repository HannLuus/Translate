# Task 22 — Meeting bot (Recall.ai): paste a Teams link, a bot joins, everyone is heard, one conversation

Written by Claude, 24 Dec 2026. Lucas reversed the old "no bot" decision. Reason: today he must share a browser tab, tick "Share tab audio", mute twice (Teams + our app), and his own voice
leaks as echo. With a bot: the app sends a bot into the meeting by link; the bot hears EVERY participant on a SEPARATE audio stream (Teams gives us each person's name); our existing pipeline
translates; one timeline; nothing for the user to share or mute; it keeps working when the user's own internet drops. Tab capture STAYS as the fallback (some companies block bots). Do not remove or change it.

Builds on tasks 17-21 (pull the branch first; main was merged in). Lucas is not a developer; the UI must need no explanation.

## Facts (verified by Claude, 24 Dec 2026 — read the docs before coding: https://docs.recall.ai/llms.txt)
- Region is **Tokyo**. API base: `https://ap-northeast-1.recall.ai/api/v1`. Auth header: `Authorization: Token <key>`. Env on the functions container (Claude sets them, never hard-code):
  `RECALL_API_KEY`, `RECALL_REGION` (=`ap-northeast-1`), `BOT_RELAY_WS_URL` (public `wss://` base of the relay), `BOT_RELAY_SECRET` (random string used to sign per-meeting tokens).
- Create bot: `POST /bot` with `meeting_url`, `bot_name`, and
  `recording_config: { audio_separate_raw: {}, realtime_endpoints: [{ type: "websocket", url: "<wss relay url>?t=<token>", events: ["audio_separate_raw.data"] }] }`.
- Per participant real-time audio arrives over a websocket as JSON `{event:"audio_separate_raw.data", data:{data:{buffer:<base64 PCM 16 kHz mono S16LE>, timestamp:{absolute,relative}, participant:{id,name,is_host,...}}, bot:{id}, recording:{id}}}`.
  A muted participant sends nothing; unmuted-silent sends empty packets. Screen-share audio is NOT included (fine). Up to 16 loudest speakers at once.
- Retrieve bot: `GET /bot/{id}` (status_changes tell: joining_call, in_waiting_room, in_call_not_recording, in_call_recording, call_ended, fatal). Remove bot: `POST /bot/{id}/leave_call`.
- Teams lobby: the default Teams setting is "people in my org and guests", so the bot normally waits in the lobby and **the host must admit it**. Show the user exactly that: "The bot is waiting in the lobby — please admit "Vetro Junction Interpreter" in Teams."
  (Signed-in bots are a later task, not now.)
- A CONNECTED bot costs about US$0.50 per hour of wall-clock, whether or not people talk.

## Build

### 1. Database (NEW migration `20261224100000_bot_meetings.sql`, additive, `if not exists`; Claude applies it)
- `bot_meetings`: `id uuid pk default gen_random_uuid()`, `user_id uuid not null`, `meeting_url text`, `recall_bot_id text`, `status text` (creating / joining / lobby / recording / ended / failed), `status_detail text`,
  `saved_meeting_id uuid null`, `subject text`, `meeting_context text`, `glossary jsonb`, `started_at`, `ended_at`, `billed_seconds int default 0`, `created_at`.
- `bot_segments`: `id bigserial pk`, `bot_meeting_id uuid`, `idx int`, `speaker text`, `participant_id int`, `started_at_rel real`, `burmese text`, `english text`, `created_at`. Unique (`bot_meeting_id`, `idx`).
- RLS: a user may SELECT only their own rows; all writes by service role. Index on (`bot_meeting_id`, `idx`).

### 2. Edge function `bot-start` (new, `supabase/functions/bot-start/`)
- Auth with `requireUserWithBalance` (same as interpret). Body: `{ meetingUrl, subject?, meetingContext?, glossary? }`. Accept only https links that look like Teams / Zoom / Google Meet (`teams.microsoft.com`, `teams.live.com`, `zoom.us`, `meet.google.com`); reject others with a plain message.
- Insert the `bot_meetings` row, build a signed token (`HMAC-SHA256(BOT_RELAY_SECRET, bot_meeting_id)` hex) and call Recall create-bot as above. `bot_name` = **"Vetro Junction Interpreter"**. Save `recall_bot_id`. Return `{ botMeetingId }`.
- Also `bot-stop` (POST `{botMeetingId}`): calls `leave_call`, marks ended. And `bot-status` (GET/POST `{botMeetingId, afterIdx}`): returns `{ status, statusDetail, segments:[{idx,speaker,burmese,english}], secondsBilled }`. While status is not ended/failed it calls Recall `GET /bot/{id}` (cache 5 s per bot) to refresh status. Owner-only.
- Unit tests with a stand-in Recall (no network): bad link, no balance, happy path, wrong owner.

### 3. The relay (new folder `bot-relay/` — a small Deno WebSocket server; Claude installs it as a systemd service behind Caddy)
- Listens on `127.0.0.1:8791`, path `/ws`. Verifies `?t=` token against `BOT_RELAY_SECRET` (reject otherwise). The token identifies the `bot_meeting_id`; load the row to get `user_id`, subject, context, glossary.
- For EACH `participant.id` keep its own utterance detector (port the logic of `createUtteranceDetector` in `my-interpreter/src/audioCapture.ts`: speech start ≈150 ms, 300 ms pre-roll, end after 1.2 s silence, 25 s max, ignore < 0.5 s speech; work on 16 kHz PCM; put the shared logic in a file with unit tests).
- When an utterance ends: encode (use the same IMA-ADPCM codec as the browser, `my-interpreter/src/imaAdpcm.ts`, or plain PCM → WAV if simpler; the `interpret` function must accept it) and call the **existing `interpret` function** with `channel: 'them'`, `mode: 'segment'`, the meeting context + glossary + `recentContext` (last few lines of the whole meeting, from all speakers), and the speaker's NAME in the context so the translation knows who talks.
  Do NOT build a second translation path.
- **Authorisation of that call:** add ONE small, additive branch to `interpret/index.ts` (this file is allowed for this task): if header `X-Bot-Relay-Secret` equals `BOT_RELAY_SECRET` AND body has `botUserId`, act as that user for the balance check but **do not charge per second** (the relay charges wall-clock, see below). Everything else in `interpret` stays unchanged. Test it: no secret → 401 as today.
- Store each result as a `bot_segments` row with the next `idx` (one counter per meeting, assigned in end-of-utterance order), speaker name from Recall (fallback "Participant N"). Drop empty / filtered results exactly like the browser does (reuse the same text filters; also `duplicate_text`).
- Process several utterances in parallel (max 3 in flight per meeting; queue the rest in order). Never block the websocket reading.
- **Billing:** every 60 s while the bot is in the call, charge 60 s to the owner with the existing helper `chargeSecondsSafe` (reason `bot:meeting`); update `billed_seconds`. If the balance reaches 0: send `leave_call`, set status `ended` with detail "Your hours ran out", and the app shows that. At the end charge the remainder (minimum 1 minute total).
- On websocket close without `call_ended`, Recall reconnects; accept a new connection for the same token and carry on (keep detector state per participant for 30 s).
- Log counts only (utterances heard / sent / dropped / errors), never audio or text.

### 4. App (frontend)
- In the meeting setup (task 17 wizard) add ONE new choice at the first step of "Online meeting": **"How should I listen?"** with two big equal options: **"Send the bot (recommended)"** — a field "Paste the Teams / Zoom / Meet link", and **"I will share my screen"** (today's flow, unchanged). Default = bot when a link is pasted.
- Start with the bot: call `bot-start`, then show ONE calm status line that changes by itself: "Sending the bot…" → "The bot is waiting in the lobby — please admit "Vetro Junction Interpreter" in Teams" (big, with a small picture-free hint) → "Listening — 4 people". Poll `bot-status` every 2 s with `afterIdx`.
- Segments appear in the SAME meeting view the browser uses today, as one timeline, with the speaker's real name instead of You/Them. The user's own voice is just another participant (the bot hears him from the meeting). Hide the "My voice" pill and the Share/Reconnect controls in bot mode; keep the diagnostics.
- A **Stop** button (calls `bot-stop`) and automatic handling when the status becomes ended/failed (show the reason in plain words: "The host did not admit the bot", "The meeting has ended", "Your hours ran out", "This meeting does not allow bots — use screen sharing instead" with ONE button that switches to the screen-share flow).
- If the user's own internet drops, nothing is lost: the bot keeps working on the server. When the app comes back it re-polls `afterIdx=0` and rebuilds the timeline. (Reuse the task-21 offline banner text.)
- Saved meetings: the existing save flow works from the bot segments (build `segments` as the app does today: `burmese`, `english`, `speaker`, `segmentIndex`) and sets `bot_meetings.saved_meeting_id`. Minutes, email-minutes and Continue work as for normal meetings. A bot meeting can be saved when ended or when the user taps Stop.
- Add a small notice in the setup: "Everyone in the meeting will see "Vetro Junction Interpreter" join. Tell them it is the interpreter." (one line, plain).
- Add the English UI strings in the existing i18n files; mark Burmese ones `// REVIEW: Thuzar (task 22)`.

### 5. Out of scope (later)
Calendar auto-join, forwarded-invite auto-join (the invite inbox exists: next task), signed-in bots, Zoom/Meet polish.

## Tests (no real meeting needed — Claude and Lucas do the real Teams test)
- Unit: utterance detector on 16 kHz PCM; token sign/verify; `bot-start` validation; `interpret` bot branch auth; billing every 60 s with a fake clock.
- Relay integration: start the relay locally, open a websocket with a valid token, send a recorded sentence as base64 PCM in Recall's JSON format for TWO participants speaking at different times, with `interpret` and Supabase replaced by local stand-ins; assert two `bot_segments` with the right speaker names and order.
- Frontend: `npm run build`, `npx vitest run`, plus a Playwright check (stand-in API) of the bot setup flow and the status line changes. Screenshots into `handoff/reports/screenshots/`.
- `deno check` every changed function; `deno test` for the new shared files.
- Never hard-code the Recall key; never log it. Everything runs with stand-ins: do NOT call the real Recall API from tests.

## Report
Plain English: what works, what you tested (real numbers), what is left. List the env vars Claude must set, the exact way to start the relay (`deno run ...`), and its port. Commit + push the BRANCH (never main), stop.
