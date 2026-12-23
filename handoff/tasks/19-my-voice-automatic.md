# Task 19 — "My voice" must just work: automatic, no buttons, no echo

Written by Claude, 23 Dec 2026. Lucas: *"I am part of the meeting but I am not recorded. When I speak, our program ignores me. It needs to be
a SIMPLE solution. Not two buttons to keep tapping: now it's time to speak, tap the speaker on this app and on that app. The sound from
Teams/Zoom is always on, and our app must make sure that when I talk my voice is captured and there is no echo."*

## Root cause Claude found (do not re-investigate, fix it)
`App.tsx` (~line 1687-1800) captures the mic with `captureAudioSegments(micStream, ..., { skipSilent: true })` from `audioCapture.ts`:
1. It cuts the mic into **fixed 60-second windows** and sends a window only after the full minute, so "You" lines arrive up to a minute late.
2. `skipSilent` computes the RMS of the **whole 60 s window** (threshold 0.008). A short sentence in a quiet minute gives a low average
   and the entire window is thrown away as "silence". That is why Lucas is ignored.
3. In "I use this app's mic button" mode the mic track is disabled until a tap (`myVoiceOn=false`), and the UI asks "How do you want to
   mute?" Users should never be asked this. The server (`interpret`, channel `self`, Groq Whisper + filters) is fine; do NOT change it.

## Build
1. **Speech-triggered capture for the "You" channel** (new function `captureSpeechUtterances` in `audioCapture.ts`; leave
   `captureAudioSegments` untouched for the "them" channel). Voice-activity detection on the 16 kHz frames:
   - adaptive noise floor (running low-percentile RMS over the last ~10 s); speech when frame RMS > max(0.012, floor × 3);
   - start an utterance on ~150 ms of speech, include ~300 ms pre-roll;
   - end it after ~1.2 s of silence, or force-end at 25 s (then continue a new one);
   - drop utterances with less than ~0.5 s of actual speech (coughs, clicks);
   - emit each utterance at once, so a "You" line appears about 2-4 s after Lucas stops talking.
   Pure logic must be a separate exported function (e.g. `createUtteranceDetector`) with vitest tests on synthetic PCM
   (silence, 2 s speech in 60 s of quiet, two sentences with a pause, noisy floor, 30 s monologue).
2. **Echo guard that needs no buttons.** Keep `echoCancellation/noiseSuppression/autoGainControl` on. Add: measure the level of the
   meeting-audio ("them", tab-capture) stream in the same time windows; if during an utterance the meeting audio was loud AND the mic level
   is not clearly higher than the speaker-bleed expected (mic RMS < 2.0 × the mic level that was measured while ONLY the meeting audio was
   playing, kept as a running "bleed ratio"), discard the utterance as echo. In plain terms: a voice that is louder than the room's
   leakage is Lucas; leakage is ignored. Keep it conservative: never drop an utterance when the meeting audio is quiet.
   Show a one-line tip once per session when echo drops happen often: "Use a headset for the best results".
3. **Remove the choice.** Delete the "How do you want to mute?" radio group and the `app_button` mode, the 5 s speech-hint monitor, and
   the Alt+M shortcut handling that depends on it. The mic is always listening while the meeting runs (when "Include my voice" is ticked,
   which stays ON by default). Old stored value `mma-self-mute-mode` is ignored.
4. **One calm indicator instead of buttons.** In the meeting screen show a single pill "My voice: listening" with a small live level bar
   (so Lucas SEES it hears him), a green dot while he is speaking, and one tap to "Pause my voice" / "Resume" (for private side talk).
   That is the only control. Also show a small counter in Advanced & diagnostics: utterances heard / sent / dropped (with the reason
   from the server's `fallbackReason`, e.g. `not_english_words`, `whisper_hallucination`, `low_avg_logprob`) so Claude can diagnose.
5. **If Lucas speaks Burmese into the mic by mistake** nothing changes (server drops non-English); do not change the filters.
6. `Include my voice` label and wording in `en.ts`/`my.ts` (mark Burmese `// REVIEW: Thuzar (task 19)`).

## Files you MAY change (exception to README rule 3, this task only)
`audioCapture.ts`, `App.tsx`, `components/*` that render the meeting controls, `i18n/*`, CSS, tests, `types.ts` (SelfMuteMode may be removed).
Do NOT change any file under `supabase/functions`.

## Tests and report
- vitest as above (detector + echo-guard decision function). `rm -rf node_modules/.tmp && npm run build` and `npx vitest run` pass.
- Playwright (`setDefaultTimeout(15000)`, `timeout 600`) with Chromium fake audio device (`--use-fake-device-for-media-stream
  --use-file-for-fake-audio-capture=<wav with speech-like tone bursts>`): start an online meeting, confirm utterances are emitted within
  5 s of each burst and the pill shows listening; confirm nothing is emitted for silence. Screenshots.
- Report `handoff/reports/19-my-voice-automatic.md-REPORT.md`, plain English with real numbers (seconds from speech end to line shown).
  Commit and push branch `feature/document-translation`, never main. Stop.
