# Task 13 — The user's own English voice is "invisible" → capture it, label it, keep it  (PRIORITY: run before 09–12)

Written by Claude, 15 Dec 2026. Lucas: *"It translates and transcribes everything that is Burmese. But when I start
talking in the meeting, it's as if it does not recognise me or does not hear me. In our own app I am invisible."*

## Root cause (Claude verified in code)
1. **Main mode `desktop` (tab capture) records ONLY the Teams/Zoom/Meet tab** (`audioCapture.ts getCaptureStream`
   → `getDisplayMedia`). Teams/Zoom never play your own voice back to you, so the user's voice is never in the audio.
   Only `record_meeting` mixes the mic in (`getRecordMeetingCapture`).
2. **Speech-to-text is locked to Burmese**: `_shared/elevenlabsStt.ts` sends `language_code: 'my'`. Any English that
   does reach it (user's mic in `record_meeting`/mic mode, or a Burmese colleague answering in English) is forced into
   Burmese-sounding text and then lost/garbled by the Burmese→English step.

## Fix — TWO CHANNELS, the user's voice labelled "You"
1. **Capture both in tab mode**: in `desktop` mode also open the microphone (echoCancellation/noiseSuppression/AGC on),
   but DO NOT mix it into the tab audio. Keep two streams:
   - **Them** = tab audio → existing Burmese pipeline (unchanged).
   - **You** = mic → new English pipeline.
   A toggle on the start screen "Include my voice (English)" — default ON; remembered. If the mic is refused, carry on
   with tab only and show one plain line "Your own voice won't be in the transcript — allow the microphone to include it."
2. **English pipeline for the "You" channel**: segment the mic stream the same way (`captureAudioSegments`, same
   SEGMENT_MS) but **skip silent segments** (RMS gate — don't send silence; the user is silent most of the meeting) →
   new server op in `interpret` (body `channel: 'self'`) → Groq Whisper English (`_shared/groqStt.ts`, already used by
   Response mode, cheap) with the meeting context as prompt → returns `{ english }`. No Burmese translation needed by
   default (optional setting "Also show my words in Burmese" → existing English→Burmese translate, OFF by default).
   Billing: the "You" channel is NOT charged extra (the meeting minutes are already being charged on the tab channel);
   only if the user runs mic-only does it charge as today.
3. **Echo guard**: if the user is on speakers, the mic also hears the Burmese speakers. In the self channel, drop a
   segment when Whisper's result is mostly non-English / low confidence (no_speech_prob / avg_logprob from
   `verbose_json`) — never show Burmese gibberish as "You". Recommend headphones in the first-run guide/device check
   ("With headphones the app hears you and them separately — best results").
4. **Transcript shows who spoke**: segments get `speaker: 'them' | 'you'` (types.ts `TranslationSegment`, saved
   segments, `meetingFormat`). UI: "You" segments right-aligned / different colour, labelled "You"; sorted by time
   with the others. Minutes (`generateMeetingMinutes`) receive both, with "You (English): …" lines, so decisions and
   action items include what the user said. Old saved meetings without `speaker` still render.
5. **Mic-only mode / `record_meeting` / uploads (one mixed channel)**: switch ElevenLabs from forced `'my'` to
   **auto-detect** ONLY IF tests show Burmese accuracy does not drop; otherwise keep `'my'` and add a cheap detector:
   when ElevenLabs returns `language_probability` low or the text is mostly Latin script, re-run that segment through
   Groq English and keep it as English ("[English] …") instead of translating it. Test BOTH with real audio
   (Burmese TTS from the `speak` function; English TTS; a mixed clip) and write the numbers in the report.
   Never change Burmese accuracy for the worse — the Burmese path is the product.

## ★ Muting (Lucas, 15 Dec): "I keep my mic muted in Teams/Zoom until it is my turn to speak"
Teams/Zoom mute does NOT mute the computer's microphone — the browser still hears the user. So without care, things the
user says while muted (side remarks to someone in the room, a phone call) would land in the transcript and the minutes.
We cannot read Teams/Zoom's mute state from the browser. So:
1. **Own mute button in the session bar**: big, always visible "🎤 My voice: ON / OFF" (OFF = red, struck-out mic).
   While OFF the self channel records nothing at all (track.enabled = false — not just "not sent").
   Keyboard shortcut **Ctrl+Shift+M** (doesn't clash with Teams Ctrl+Shift+M? → CHECK: Teams uses Ctrl+Shift+M for mute.
   Use **Alt+M** instead, or whatever does not clash with Teams/Zoom/Meet defaults — list the checked shortcuts in the report).
2. **ONE button is the goal (Lucas, 15 Dec: "you need to click two buttons… I'm already struggling to find the button").**
   A web page cannot press Teams/Zoom's mute button, so give the user a one-time choice (first run + Settings),
   question "How do you want to mute?":
   - **"I only use the Teams/Zoom mute button" (DEFAULT)** → our mic channel is ALWAYS on; the user never touches our
     🎤. Because side remarks said while muted in Teams may then be captured, every "You" line in the transcript gets a
     small ✕ "Remove this line" (removed lines are not saved and never go into the minutes), and the minutes screen
     shows "Check your own lines (N) before making minutes" with a one-tap list of the user's lines to keep/remove.
   - **"I use this app's 🎤 button"** → behaviour as in point 1, starts OFF.
   The 🎤 button and shortcut exist in both modes (in the default mode it simply starts ON).
3. **Gentle reminder** (only in "app button" mode): if "My voice" is OFF and the mic hears clear English speech close to the mic for >5 s
   (local level + voice detection only, nothing sent), show a small non-blocking hint "Talking? Tap 🎤 to include your words"
   for 5 s. Never auto-switch it on.
4. The silent-segment gate stays, so ON-but-quiet costs nothing.
Tests: default mode = always ON; OFF → no self segments + track disabled; shortcut toggles; ✕ removes a You line from saved segments and minutes input; hint only in app-button mode.
Do NOT try to control Teams/Zoom mute (Teams local device API is being retired for some controls, needs admin + desktop pairing — parked by Claude).

## Files you MAY change
`audioCapture.ts`, `App.tsx` (session start/segments/transcript UI), `types.ts`, `lib/meetingFormat.ts`, `api.ts`
(new call), `services/meetingsDb.ts` (speaker field), `supabase/functions/interpret/` (self channel op),
`_shared/groqStt.ts` (verbose_json + confidence), `_shared/elevenlabsStt.ts` (language handling per point 5),
`_shared/gemini.ts` (minutes input lines only), FirstRunGuide/DeviceCheck text, i18n en + my (`// REVIEW: Thuzar (task 13)`), css, tests.
Do not touch billing tables/SQL, payments, auth.

## Test
- Unit: silent-segment gate; self-channel drop rule (non-English/low confidence); speaker labels saved + loaded;
  minutes input contains "You (English)" lines; old meetings render.
- Live-function test with real audio clips (Burmese TTS, English TTS, mixed): report accuracy before/after for point 5.
- Playwright 390 + 1280: start screen toggle, transcript with "You" bubbles.
- deno check, `npm run build`, all tests green.

## Report
`handoff/reports/13-hear-my-voice.md-REPORT.md`. Commit + push branch `feature/document-translation`. STOP.
