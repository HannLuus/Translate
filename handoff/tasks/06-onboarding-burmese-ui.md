# Task 06 — Make it work for strangers: first-run guide, device help, plain errors, Burmese interface

Written by Claude, 15 Dec 2026. Read `handoff/LAUNCH-PLAN.md` (gap #6).

## Why
The app was built for Lucas, who knows which mode to pick and how tab audio works. A stranger who fails in the
first 2 minutes never comes back. Half the paying users will be Myanmar people (they book for a foreign boss
or use it themselves), so the interface needs Burmese.

## Files you MAY change / add
- `App.tsx`, `PlatformSelector.tsx`, `PermissionChecker.tsx`, `AuthScreen.tsx`, `BookingPanel.tsx`,
  `SavedMeetingsPanel.tsx`, `DocumentTranslator.tsx`, `ScenarioProfilePanel.tsx`, landing/legal components
- NEW `src/i18n/` (`en.ts`, `my.ts`, tiny `t()` helper — no heavy library)
- Still forbidden: `audioCapture.ts`, `meetingRecorder.ts`, the `_shared` speech/gemini/tts files.

## Build this
1. **First-run guide** (once, re-openable from a "Help" button): "Where is your meeting?" with 4 big choices
   → Zoom/Teams/Meet on a computer · phone call · people in the same room · a recording file / a document.
   Each choice sets the right existing mode and shows 3 short steps with a picture (e.g. Chrome "Share tab audio"
   checkbox — take real screenshots).
2. **Device check before the first recording**: detect browser + OS. iPhone/iPad Safari or Firefox + tab-audio
   mode → explain it is not possible there and offer microphone mode or "use Chrome/Edge on a computer".
   Mic permission denied → browser-specific fix steps. Run a 3-second mic level test with the existing
   visualizer and say "We can hear you ✓".
3. **Plain error messages**: replace every technical message the user can see ("Vertex …", "HTTP 500",
   "Failed to fetch", stack traces) with plain ones + what to do: network lost → "Connection lost — we keep
   recording and catch up when it's back" (only if the segment queue really does that; it does: durable queue);
   server error → "This part could not be translated; the Burmese text is kept." Keep the technical text in
   console only. Make a list of all user-visible strings you changed in the report.
4. **Burmese interface**: language switch (English / မြန်မာ) in the header and on the landing page, remembered in
   localStorage, default from `navigator.language` (my → Burmese). Translate all UI strings, landing, pricing,
   FAQ, legal summaries (legal full text stays English with a Burmese summary at the top). Use Unicode Burmese +
   Noto Sans Myanmar. Mark the Burmese file `// REVIEW: Thuzar` at the top — Lucas's wife will check wording;
   write natural everyday Burmese, not word-for-word.
5. **Empty states & small polish**: saved meetings empty → explain what gets saved; balance chip tap → purchases;
   a "Send feedback" link (mailto support@vetrojunction.com with app version + browser in the body).
6. **Mobile pass**: every screen at 360×740 — no horizontal scroll, buttons ≥ 44 px, the live transcript readable.

## Test
- Walk through as a new user on desktop Chrome and on a 360 px mobile emulation in both languages; screenshots
  of every guide step + device-check variants (iPhone Safari simulated by user agent).
- Build + tests green.

## Report
`handoff/reports/06-onboarding-burmese-ui.md-REPORT.md`. Commit + push branch. STOP.
