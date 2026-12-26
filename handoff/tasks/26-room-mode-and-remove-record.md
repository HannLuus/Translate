# Task 26 — Remove "Record a meeting", make the in-room (face-to-face) mode really good

Written by Claude, 24 Dec 2026. Lucas: "Recording a meeting should go: a phone can record and the file can be uploaded. But talking to people in the same room is very useful: I sit in a room, Burmese people speak, I am the only English speaker, and I must follow what they say. Make that work correctly." The online-meeting bot cannot help in a room (it only joins online meetings), so the room mode must get the same quality gains the bot path got: sentences cut at natural pauses instead of fixed one-minute windows, fast translation, clear on-screen reading.

## Part A — remove "Record a meeting"
1. Take `record_meeting` out of the mode dropdown (`MODE_SELECT_OPTIONS` in `lib/meetingSetup.ts`) and out of the guide/help text. The upload mode keeps its "minutes only" option (a recording file the user made on a phone and uploads).
2. Old saved meetings made with that mode must still open (keep the type value; remove only the UI to START one). Remove the now-dead `record_meeting` start branch, `getRecordMeetingCapture`, and the recording UI only if nothing else uses them; otherwise leave the code and just make it unreachable. Do not break tests; update them.
3. The upload screen should say in one line, near the file picker: "Record the meeting with your phone's voice recorder, then upload the file here." (en + my).

## Part B — room mode quality (mode `face_to_face`, microphone only)
Today room mode cuts audio into fixed 60-second windows (`captureAudioSegments`, `SEGMENT_MS`), so the English appears about a minute late. The online assistant path cuts each sentence at a natural pause and feels fast. Give the room mode the same behaviour:
1. Use the existing utterance detector (`createUtteranceDetector` in `audioCapture.ts`; the relay has a port in `bot-relay/utteranceDetector.ts`) on the microphone stream, so each spoken sentence is sent to `interpret` as soon as the speaker pauses (about 1.2 s silence, 25 s max), exactly like the self-mic path already does for the user's own voice. Keep the 60 s window code only as a fallback if the detector cannot start.
2. Segment order: results can come back out of order; show them in speaking order (reuse the ordered display helper the app already has).
3. Room tuning: a room is noisier and quieter than a headset. Tune the speech threshold for far-field speech (a phone on a table), still using the adaptive noise floor. Do NOT ship a lower threshold that makes air-con noise trigger segments: test with synthetic noise + speech samples and show numbers in the report.
4. A live level meter while listening and a plain warning when the level stays too low for 10 s: "I can barely hear the room. Move the phone to the middle of the table." (en + my).
5. A short "how to place the phone" tip before Start (en + my): phone in the middle of the table, microphone not covered, not on a cloth, everyone within about 3 metres, one person at a time speaks best.
6. Keep the Burmese + English reading view and the minutes/PDF flow exactly as they are. Billing rule: keep exactly what `interpret` does today for this mode (read the code first). If sending only speech instead of continuous audio changes what a user is charged, do NOT change the rate; describe the difference in the report so Claude can decide.
7. Do not advertise the room mode on the landing page (no copy changes there). Do not touch the online-meeting assistant, the relay, or billing code.

## Tests
`npm run build`, `npx vitest run` (update tests for removed option; add tests for room-mode segmentation: two speakers with a pause give two segments, a long monologue is cut at 25 s, silence gives nothing, out-of-order results are displayed in order, low-level warning appears after 10 s). Playwright smoke check that the mode list no longer shows "Record a meeting" and that room mode starts with a fake microphone stream (screenshots in `handoff/reports/screenshots/`). Never call real Gemini/ElevenLabs/Recall in tests.

## Report
Plain English. Include the measured delay before/after for the room mode (from end of a sentence to English on screen, using the fake-stream test), what you did about noise, and any billing difference. Commit + push the BRANCH (never main), stop.
