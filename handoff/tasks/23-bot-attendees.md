# Task 23 — Bot attendee list: who is in the meeting, matched to our people list, in the minutes

Written by Claude, 24 Dec 2026. Lucas: "the bot is in the meeting — can it bring the attendees, and note who is speaking, so the conversation is recorded correctly?"
Speaker names per line already work (task 22, one audio stream per participant). This task adds the ATTENDEE LIST. Builds on task 22 (branch is current). Read `handoff/tasks/22-meeting-bot-recall.md` and its report first.

## Facts (Recall docs, verified 24 Dec 2026)
- Real-time events over the SAME websocket/endpoint config: add to `realtime_endpoints[].events`: `participant_events.join`, `participant_events.leave`, `participant_events.update`.
  Payload: `{event, data:{data:{participant:{id,name,is_host,platform,extra_data,email}, timestamp:{absolute,relative}}, bot:{id}, recording:{id}}}`. Names are the Teams display names. Phone dial-ins appear as a number. Two people on one device appear as ONE participant.
- The bot itself is also a participant: never list it.

## Build
1. **Capture.** In `bot-start` add the three events to the endpoint. In the relay (`bot-relay/session.ts`) handle them: keep a per-meeting attendee map (participant id → name, is_host, first joined, last left, still in call). Write to a NEW additive table `bot_attendees` (migration `20261224120000_bot_attendees.sql`, `if not exists`; Claude applies it): `bot_meeting_id`, `participant_id int`, `name`, `is_host`, `joined_at`, `left_at null`, primary key (`bot_meeting_id`,`participant_id`); RLS select-own like `bot_segments`. A person who leaves and rejoins keeps ONE row (update `left_at` to null; keep the earliest `joined_at`; also keep the list of join/leave times in a `visits jsonb`).
2. **Ignore the bot.** Skip a participant whose name equals the bot name ("Myanmar Meeting Assistant") or whose `platform`/extra data marks it as a bot, if Recall gives that.
3. **Serve it.** `bot-status` also returns `attendees: [{participantId, name, isHost, joinedAt, leftAt, matchedPersonId|null, position|null}]`. Matching (server side, new shared file with unit tests): normalise (lower-case, trim, strip titles Mr/Mrs/U/Daw/Ko/Ma/Dr, strip "(Guest)"/"(External)", collapse spaces, remove digits-only names) and match against the owner's `interpreter_workspace.people_directory` (task 18): exact normalised name, else every word of the shorter name appears in the longer (min 2 words), else unmatched. Never auto-match on a single common word. A phone-number name is `unmatched` and labelled "Phone caller".
4. **App.** Show a small, calm **"In the meeting (5)"** strip on the bot meeting screen: names (with position when matched), a green dot while present. Tap = expands. For each UNMATCHED person one inline line: "New person: <name> — add name and position?" with two fields and ONE **Add** button (same compulsory name+position rules as `PeopleManager`, department derived as in task 18). Adding saves to the account people directory, and the meeting's attendee list updates at once. A **Dismiss** link hides the prompt for that meeting (not forever). Never block or interrupt the translation view; never pop a dialog.
   - The timeline speaker labels use the matched directory name (and position in a tooltip/second line) when matched, otherwise the Teams name.
5. **Minutes and saved meeting.** When a bot meeting is saved, store the attendee list in the existing `people_snapshot` shape (so existing screens and the minutes email already show it) PLUS arrival/leave times. The minutes get a first block: "Present: Name (Position), … · Left early: Name 11:40 · Joined late: Name 11:12". Use the existing minutes pipeline (`clean-and-summarize`, `email-minutes`); change them only additively. Duplicates/rejoins count once.
6. **Honest limits in the UI** (one small grey line under the strip, plain): "Two people on one device show as one name."

## Tests (stand-ins only; never call the real Recall API)
- Unit: name normalisation + matching (titles, guest tags, single-word names, phone numbers, Burmese-script names equal only when identical), attendee map join/leave/rejoin, bot self-exclusion.
- Relay: extend `relay_integration_test.ts` — join, speak, leave, rejoin events produce the right `bot_attendees` rows.
- Function: `bot-status` returns attendees only to the owner.
- Frontend: `npm run build`, `npx vitest run`, a Playwright check (stand-in API) for the strip, the unmatched prompt + Add, and the minutes block. Screenshots into `handoff/reports/screenshots/`.
- `deno check` changed functions; `deno test` for new shared files.

## Report
Plain English; what works, what you tested (real numbers), what is left. Commit + push the BRANCH (never main), stop.
