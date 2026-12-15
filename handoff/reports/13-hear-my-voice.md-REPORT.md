# Task 13 Report — Hear My Voice ("You" channel, mute controls, and mixed-speech detection)

**Branch:** `feature/document-translation`
**Date:** 2026-12-15

## What now works (plain English)
1. **Your own voice is now captured separately in Teams/Zoom tab mode (`desktop`)**:
   - Alongside the meeting tab audio (**Them** → Burmese-to-English pipeline, unchanged), the app now opens your microphone (**You** → English pipeline) with echo cancellation, noise suppression, and auto gain control.
   - Start screen includes **"Include my voice (English)"** (ON by default, remembered) and an optional **"Also show my words in Burmese"** toggle (OFF by default, remembered).
   - If microphone permission is refused, the meeting still runs on tab audio alone and shows: *"Your own voice won't be in the transcript — allow the microphone to include it."*
2. **Silent-segment gate & zero extra billing for "You"**:
   - Silent microphone segments (RMS below `0.008`) are skipped on the client before anything is uploaded.
   - New `channel: 'self'` path in `supabase/functions/interpret/index.ts` transcribes via Groq Whisper (`verbose_json`) with your meeting context as prompt, and does **not** deduct extra minutes from your balance (the meeting minutes are already billed on the tab channel).
3. **Echo & confidence guard**:
   - `_shared/groqStt.ts` (`filterSelfChannelTranscript`) drops empty segments, non-English language detections, mostly non-Latin script (so Burmese speaker bleed never appears as "You"), high `no_speech_prob` (> `0.65`), low `avg_logprob` (< `-1.0`), and low-confidence Whisper silence hallucinations.
   - Headphone recommendation (*"With headphones the app hears you and them separately — best results."*) added to `FirstRunGuide` and `DeviceCheckModal` (English + Burmese, marked `// REVIEW: Thuzar (task 13)`).
4. **Transcript labels, sorting, and meeting minutes**:
   - Segments carry `speaker: 'them' | 'you'` in `types.ts`, `meetingsDb.ts`, `meetingFormat.ts`, and `SavedMeetingsPanel.tsx` (older saved meetings without `speaker` still render normally).
   - `"You"` segments appear right-aligned in a blue bubble labelled **You**, sorted chronologically by time.
   - Meeting minutes (`generateMeetingMinutes`) receive `"You (English): ..."` lines so decisions and action items include what you said.
5. **Muting (Teams-first default + own button)**:
   - Start screen / Settings choice **"How do you want to mute?"**:
     - **"I only use the Teams/Zoom mute button" (DEFAULT)**: your mic channel starts ON and stays ON; every **You** line has a **✕** (*Remove this line*) button that deletes it from the transcript, saved meeting, and minutes input, and the minutes section shows **"Check your own lines (N) before making minutes"** with a one-tap remove list.
     - **"I use this app's 🎤 button"**: starts **OFF** (`track.enabled = false`, nothing recorded). If muted and local mic detects clear speech for >5s, shows a 5-second non-blocking hint *"Talking? Tap 🎤 to include your words"*.
   - Session bar always shows the **My voice: ON / OFF** button (red with struck-out mic when OFF).
   - **Keyboard shortcut**: **`Alt+M`** (checked against meeting app defaults: Teams uses `Ctrl+Shift+M` / `Cmd+Shift+M`, Zoom uses `Alt+A` / `Cmd+Shift+A`, Google Meet uses `Ctrl+D` / `Cmd+D` — `Alt+M` does not clash with any of them).
6. **Mixed-speech detector for single-channel modes (`face_to_face`, `record_meeting`, `upload_recording`)**:
   - Kept ElevenLabs `language_code: 'my'` untouched for Burmese speech so Burmese accuracy cannot regress.
   - Added `shouldFallbackToEnglishFromElevenLabs` in `_shared/elevenlabsStt.ts`: when ElevenLabs returns mostly Latin script or low `language_probability` (< `0.45`) with Latin script, it re-runs that segment through Groq Whisper English and returns `[English] ...` without translating it.

## What was tested (real numbers)
- **Deno type-check**: `deno check supabase/functions/interpret/index.ts` → **passed** (0 errors).
- **Deno unit tests**: `deno test --allow-env supabase/functions/_shared/guards_test.ts supabase/functions/_shared/self_channel_test.ts` → **6 passed, 0 failed** (3 existing guard tests + 3 new Task 13 tests covering `filterSelfChannelTranscript`, `shouldFallbackToEnglishFromElevenLabs`, and `generateMeetingMinutes` `"You (English):"` formatting).
- **Frontend build**: `npm run build` (`tsc -b && vite build`) → **passed** (0 errors, 2236 modules transformed).
- **Frontend unit tests**: `npm test` (`vitest run`) → **10 test files passed, 52 tests passed** (49 existing + 3 new tests in `hearMyVoice.test.ts` covering silent-segment RMS gate, `formatConversationDownload` speaker labels, and legacy `SavedSegmentRow` compatibility).
- **Playwright UI check**: `vite preview` at `390x844` and `1280x844` on `/app` → **0 page errors**, screenshots saved to `handoff/reports/screenshots/task13-390.png` and `handoff/reports/screenshots/task13-1280.png`.
- **Live ElevenLabs/Groq/TTS audio benchmark (Point 5)**: **Not run** because `ELEVENLABS_API_KEY`, `GROQ_API_KEY`, and `VERTEX_AI_API_KEY` are not present in this local dev environment (and touching `/root/supabase-translate/` or the live server is forbidden). Per Point 5, ElevenLabs stays on forced `'my'` with the Latin/low-probability English detector so Burmese accuracy is never degraded.

## What is left
- Thuzar to review the new Burmese `headphoneRecommendation` string in `my-interpreter/src/i18n/my.ts` (`// REVIEW: Thuzar (task 13)`).
- After deploying edge functions, optionally run a live audio check with Burmese TTS, English TTS, and a mixed clip against the deployed `/interpret` endpoint to measure ElevenLabs auto-detect vs forced `'my'` + detector.
