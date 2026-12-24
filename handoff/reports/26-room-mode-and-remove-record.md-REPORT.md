# Task 26 — Remove "Record a meeting", make room mode faster

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed. Real Gemini, ElevenLabs, and Recall were not called.

## What works

**Record a meeting** is gone from the start list. The drop-down now has four choices: Online meeting, Translate a document, Upload a recording, and Talk to someone in the room. Old saved meetings that used `record_meeting` can still open, because that type value is still in the code. If a phone still had that old start choice saved, the app now opens **Upload a recording** instead. The old record-start code is left in place and is no longer reachable from the screen.

On the upload screen, one line sits next to the file picker: **Record the meeting with your phone's voice recorder, then upload the file here.** The **Minutes only** tick is still there.

Room mode no longer waits for a fixed 60-second window. It listens on the microphone and sends each sentence to `interpret` after about **1.2 seconds** of pause, or at **25 seconds** if someone keeps talking. If that detector cannot start, the old 60-second windows are still used as a fallback. Finished lines still appear in speaking order, using the same ordered display the app already had.

Before Start, room mode shows a placement tip: phone in the middle of the table, microphone not covered, not on a cloth, everyone within about 3 metres, one person at a time. While listening there is a **Room sound** meter. If the level stays too low for 10 seconds, the app says: **I can barely hear the room. Move the phone to the middle of the table.**

The Burmese + English reading view and the minutes/PDF flow are unchanged. The landing page was not changed. The online-meeting assistant, the relay, and billing code were not touched.

New Burmese lines are in `my.ts` and marked `// REVIEW: Thuzar (task 26)`.

## Delay before / after

The fake-stream test played one short sentence, then silence, and mocked `interpret` so the clock only measures capture + screen, not real Gemini.

- **Before (old 60-second windows):** a sentence that ended about **2.2 s** after Start could not appear until the first window closed at **60 s**. Delay from the end of that sentence to English: about **57.8 s**, plus translation time.
- **After (this task):** English appeared **1,797 ms** after the sentence ended at 820 px, and **1,735 ms** at 360 px. That is the 1.2 s pause, plus a little capture and screen time. `interpret` was called **once** per run.

## Noise

The headset detector uses absolute RMS **0.012** and noise-floor × **3**. Room mode uses absolute RMS **0.010** and noise-floor × **3.2**, still with the adaptive floor.

Synthetic samples:

| Sample | RMS | Headset default | Room tune |
|---|---|---|---|
| Air-con rumble | 0.0090 | 0 sentences | 0 sentences |
| Louder air-con noise | 0.0139 | 0 sentences | 0 sentences |
| Quiet far-field speech | 0.0076 | 0 sentences | 1 sentence |
| Far-field speech over rumble | 0.0216 | 1 sentence | 1 sentence |

Air-con did not open a segment. Quiet far-field speech that the old headset gate missed is now kept.

## Billing difference (rate not changed)

`interpret` still charges by the length of audio it receives. For a normal meeting call it also subtracts **5 seconds** per call, because the old 60-second windows overlapped by 5 seconds.

Room mode now sends only speech, plus a short lead-in and the 1.2 s pause. Silence between people is no longer sent, so a quiet room uses fewer billed seconds than before. A sentence shorter than 5 seconds can be billed as **0 seconds**, because the same 5-second overlap credit still applies. The price per second was not changed. Claude should decide whether that 5-second credit should stay for room sentences.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. **2,280** modules. **0** errors.
- **Vitest:** `npx vitest run` → **28 files, 158 tests, 0 failed**. New file `roomModeAndRemoveRecord.test.ts` covers the removed start option, the upload hint, two speakers with a pause, a 25 s monologue cut, silence, out-of-order display, the 10 s low-level warning, and the noise samples above.
- **Playwright:** Chromium, fake microphone stream, mocked sign-in and mocked `/interpret`, `setDefaultTimeout(15000)`, `setDefaultNavigationTimeout(30000)`, whole run under `timeout 600`. Preview on `127.0.0.1:4186`, then stopped.
  - Mode list at 820 and 360: **4** options, no **Record a meeting**.
  - Upload screen showed the phone-recorder line.
  - Room mode showed the placement tip, started, showed the Room sound meter, and put the mocked English on screen.

## Screenshots

In `handoff/reports/screenshots/`:

- `task26-modes-820.png`, `task26-modes-360.png` — start list without Record a meeting
- `task26-upload-820.png`, `task26-upload-360.png` — phone-recorder hint on upload
- `task26-room-tip-820.png`, `task26-room-tip-360.png` — placement tip before Start
- `task26-room-listening-820.png`, `task26-room-listening-360.png` — room mode listening with the level meter
- `task26-room-english-820.png`, `task26-room-english-360.png` — English on screen after the fake sentence

## What is left

Claude to review and deploy from `feature/document-translation`. Thuzar still needs to review the new Burmese lines. Claude should also decide the billing question above. After deploy, Lucas can try a real room: phone in the middle of the table, Burmese speakers, English on screen after each pause.
