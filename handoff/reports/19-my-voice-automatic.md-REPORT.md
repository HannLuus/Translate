# Task 19 — My voice must just work

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed. No edge function was changed.

## What changed

Your voice in an online meeting is now captured automatically. There is no mute-mode choice and no second button to tap.

- The mic stays on for the whole meeting when **Include my voice** is ticked (still ON by default). The old **How do you want to mute?** radios, the 5-second “Talking? Tap 🎤” hint, and Alt+M are gone. An old stored `mma-self-mute-mode` value is ignored.
- The “You” channel no longer waits for a 60-second window. Speech starts an utterance after about 150 ms, keeps 300 ms of audio from just before you started, and sends it about 1.2 s after you stop talking. A cough or click under 0.5 s is dropped. A long talk is cut at 25 s and a new utterance continues.
- The old bug is fixed: a short sentence in a quiet minute is no longer thrown away because the average of the whole minute looked silent.
- Echo guard needs no buttons. Browser echo cancel / noise suppress / auto gain stay on. If the meeting audio is loud and the mic is not clearly louder than the learned speaker-bleed (less than 2× that bleed level), the utterance is dropped as echo. If the meeting audio is quiet, nothing is dropped. After 3 echo drops in one session the app shows **Use a headset for the best results**.
- During the meeting there is one pill: **My voice: listening**, a live level bar, a green dot while you speak, and one tap **Pause my voice** / **Resume**.
- **Advanced & diagnostics** shows utterances heard / sent / dropped, with the drop reason (`echo`, `too_short`, `paused`, or the server’s `fallbackReason` such as `not_english_words`).
- If you speak Burmese into the mic, the server still drops it. Those filters were not changed.
- New English and Burmese wording is in the language files. New Burmese lines are marked `// REVIEW: Thuzar (task 19)`.

The “them” channel still uses the old 60-second `captureAudioSegments` path.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. 2,260 modules. 0 errors.
- **Vitest:** `npx vitest run` → **19 files, 108 tests, 0 failed**. New file `myVoiceAutomatic.test.ts` has 11 tests: silence emits nothing; 2 s of speech inside 60 s of quiet is kept as 1 utterance; two sentences with a pause become 2 utterances; speech above a noisy floor is kept; a 30 s monologue is force-ended at 25 s and continues; a 0.2 s click is dropped; echo guard keeps quiet meetings, drops leakage, keeps a louder voice, and stays conservative until bleed is measured.
- **Playwright:** Chromium fake microphone, `setDefaultTimeout(15000)`, whole run under `timeout 600`. Mocked sign-in and mocked `/interpret` (so the check does not need the live server). Tab share was stubbed with silent meeting audio so the online meeting could start; the mic used `--use-fake-device-for-media-stream` and a WAV of two speech-like tone bursts.
  - Start screen no longer shows the mute-mode choice.
  - After Start, the pill showed **My voice: listening**.
  - Burst 1 ended at 3.0 s. First utterance emitted **1.51 s** after speech end. The You line **I can hear you clearly.** appeared **1.56 s** after speech end.
  - Burst 2 ended at 7.5 s. Second utterance emitted **1.64 s** after speech end.
  - Diagnostics: **My voice: heard 2 / sent 2 / dropped 0**.
  - Silence WAV for 6 s: **heard 0**, no You line.
  - Pill also showed at 360×740 with no sideways scroll.

This machine has Python Playwright, not Node Playwright, so the check ran as `timeout 600 python3 /tmp/task19-check.py`.

The 1.5 s figure is capture + mocked interpret on this VPS. A live Groq round-trip will add the server time on top. The old path could wait up to 60 s, or drop the sentence entirely.

## Screenshots

In `handoff/reports/screenshots/`:

- `task19-start-820.png` — Include my voice, no mute-mode radios
- `task19-listening-820.png`, `task19-listening-360.png` — listening pill
- `task19-after-burst1-820.png` — first You line
- `task19-diag-820.png` — heard 2 / sent 2 / dropped 0
- `task19-silence-820.png` — listening, empty transcript

## What is left

Claude to review and deploy from `feature/document-translation`. Thuzar to review the Burmese lines marked `// REVIEW: Thuzar (task 19)`. A real Teams/Zoom meeting with speakers (not headphones) is the remaining live echo check.
