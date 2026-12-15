# Task 10 — Stop advertising face-to-face and "live"; say honestly "about a minute behind"

Written by Claude, 15 Dec 2026. Lucas: *"Our app works with a delay of one to two minutes from Burmese to English.
Face-to-face is not really going to work for a meeting. It's something you can use, but not advertise. Don't hammer on it."*
Fact: `audioCapture.ts` SEGMENT_MS = 60 000 (+5 s overlap) → English appears ~1–2 min after it is said.
The website (vetrojunction.com/meeting-assistant/) was already rewritten by Claude — match its wording.

## Change (text only — the microphone mode STAYS in the app, it just isn't sold)
1. Landing / pricing / signup / auth text (`i18n/en.ts` + `i18n/my.ts`, landing components): remove "face-to-face",
   "in-person", "site visits", "real-time", "live interpretation", "as they happen".
   - Hero line → "Burmese → English translation of your Zoom, Teams and Google Meet calls, minute by minute — plus full
     meeting minutes and your English replies spoken in Burmese."
   - `authHighlight1Text` → "Zoom, Teams, Google Meet — or upload a recording"
   - `audience4` ('Factory & site visits') → replace with "Recorded meetings" (upload a recording, get transcript + minutes).
   - Any "how it works" step: "Read the English as the meeting goes (about a minute behind)".
   - Add one FAQ: "How fast is the translation?" → "About one minute behind the speaker. The app translates in
     one-minute pieces so nothing is skipped and names come out right. It is made for meetings, not for quick back-and-forth chat."
2. Inside the app: keep the mic mode, but in the mode picker / first-run guide put it LAST, label it
   "Microphone (phone call on speaker or recording in the room)", with the small note "About a minute behind — best for
   listening, not for quick back-and-forth." Online meeting (tab) mode first and marked "Recommended".
3. SEO/meta tags in `index.html` of the app: same wording, no "live"/"real-time"/"face-to-face".
4. Burmese: update matching keys in `my.ts` under `// REVIEW: Thuzar (task 10)`.

## Files you MAY change
`i18n/en.ts`, `i18n/my.ts`, `src/landing/*`, `FirstRunGuide.tsx`, the mode-picker part of `App.tsx` (UI text/order only),
`my-interpreter/index.html` meta tags, tests. Nothing else.

## Test
`grep -riE "face-to-face|real-time|in-person|site visit|as they happen" my-interpreter/src/landing my-interpreter/src/i18n my-interpreter/index.html`
→ nothing (except the REVIEW comment). Build + all tests green. Screenshots of landing hero + mode picker at 390 px.

## Report
`handoff/reports/10-honest-positioning-no-face-to-face.md-REPORT.md`. Commit + push branch `feature/document-translation`. STOP.
