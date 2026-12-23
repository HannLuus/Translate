# Task 20 — One conversation, and proper echo rejection

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed. No edge function was changed.

## What changed

Your voice is now part of the same conversation as the other person. There is no “You” versus “Them” split.

- Microphone lines and meeting-audio lines sit in **one list**, same style, ordered by time. The blue “You” bubble, the “You” tag, and the separate “Check your own lines” box are gone. Saved meetings and downloads also show the lines without a “You:” prefix. The app still remembers internally which line came from the mic, but that is not shown.
- English lines stay English. Burmese meeting lines still show their English translation, as before.
- **Include my voice** and the **My voice: listening** pill from task 19 are unchanged.

Speaker bleed is rejected in two steps, before a wrong line can appear as you:

1. **Sound check.** The tab audio is the digital copy of what the laptop speakers play. For each mic utterance the app compares the 20 ms loudness envelopes of the mic and the tab, looking at delays from 0 to 400 ms. If the best match is above 0.55 **and** the tab was active for more than half the utterance, the mic clip is treated as the other person coming out of the speakers and is **not sent**. If the tab is quiet, nothing is dropped. If you talk in the gaps while the other person is quiet, the clip is kept.
2. **Text check.** After the server returns a mic line, the English is compared with meeting-audio English from the last 90 seconds. A near-duplicate (word overlap above 0.7, at least 5 words) is dropped and not shown.

**Advanced & diagnostics** still shows heard / sent / dropped, and now names the new drop reasons `speaker_bleed` and `duplicate_text` next to the old ones (`echo`, `too_short`, `paused`, and the server reasons).

No wording change was needed, so the language files were left as they were.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. 2,262 modules. 0 errors.
- **Vitest:** `npx vitest run` → **20 files, 116 tests, 0 failed**. New file `oneConversationAndEcho.test.ts` has 8 tests: pure bleed (delayed 120 ms, quieter copy + room noise) is dropped; user alone is kept; user over a quiet tab is kept; both talking with gaps is kept; near-duplicate English is dropped; a different sentence and a short phrase are kept; a meeting line older than 90 s is ignored.
- **Playwright:** Chromium fake microphone, `setDefaultTimeout(15000)`, whole run under `timeout 600`. Mocked sign-in and mocked `/interpret`.
  - Same speech on the mic and on the fake tab, tab delayed **120 ms**: **heard 2 / sent 0 / dropped 2**, both drops `speaker_bleed`. No mic line on screen. Server self-channel calls: **0**.
  - Mic-only burst with silent tab audio: **heard 1 / sent 1 / dropped 0**. The line **I can hear you clearly.** appeared with no You label.
  - After the first ~1-minute meeting window, the meeting line **The generator is ready for tomorrow.** appeared in the **same list**, still with no You/Them tag.
  - Phone width 360×740: one list, no sideways scroll.

This machine has Python Playwright, not Node Playwright, so the check ran as `timeout 600 python3 /tmp/task20-check.py`.

## Screenshots

In `handoff/reports/screenshots/`:

- `task20-bleed-820.png` — delayed speaker copy dropped; diagnostics heard 2 / sent 0 / dropped 2
- `task20-mic-only-820.png` — mic line in the plain list, no You tag
- `task20-one-list-820.png` — mic line and meeting line together, same style
- `task20-one-list-360.png` — same list on a phone-width screen

## What is left

Claude to review and deploy from `feature/document-translation`. A real Teams/Zoom meeting with laptop speakers (not headphones) is the remaining live check that the other person’s voice is no longer labelled as you.
