# Task 17 — Simple layout: one default mode with a drop-down, a screen that adapts, and a one-step-at-a-time meeting setup

Written by Claude, 23 Dec 2026, from Lucas's own words: *"Make the layout very simple for people. There must be one default,
and if people want something else they choose it from a drop down. The screen must adapt to the choice. ... The online meeting is
the most common thing. People must go through a few steps, one by one in a popup, and it must explain WHY. ... The popups must
not be different sizes. You cannot miss a step if you do it like this: I've done this step, move to the next."*

Today `PlatformSelector.tsx` shows 5 big buttons (desktop, upload, record, document, face-to-face) and `ScenarioProfilePanel.tsx`
(831 lines) shows one big "Prepare meeting" modal with everything at once (profile, attendees, glossary, briefing). Replace
the front door with the design below. Do not change any speech/translation/payment logic: only layout, flow and wording.

## Files you MAY change
`App.tsx`, `components/PlatformSelector.tsx`, `components/ScenarioProfilePanel.tsx`, `components/FirstRunGuide.tsx`,
`components/PrepTutorial.tsx`, `components/CalendarImport.tsx` (only to reuse it inside a step), `App.css`/`index.css`,
`i18n/en.ts`, `i18n/my.ts`, `lib/exampleProfile.ts`, and NEW files (e.g. `components/MeetingSetupWizard.tsx`,
`components/WizardShell.tsx`, `components/ModeSelect.tsx`) plus tests. Keep `types.ts` `CaptureMode` values as they are.

## Part A — One default mode, a drop-down for the others
1. The default is **Online meeting** (`desktop` mode). Everything else sits behind ONE drop-down (native `<select>` styled, large
   tap target, works on a tablet) labelled "What do you want to do?":
   - Online meeting (Teams / Zoom / Google Meet) — default
   - Translate a document
   - Upload a recording
   - Record a meeting for minutes only
   - Talk to someone in the room (my microphone)
   Keep today's stored-mode preference (`MODE_STORAGE_KEY`), but a brand-new user always starts on Online meeting.
   Remove the five big buttons.
2. **The screen adapts to the choice** and shows ONLY what belongs to it (no leftovers from other modes):
   - Online meeting: the 3-step setup (Part B), then the Start button, the "choose the Teams tab and tick Share tab audio" hint, and "Include my voice".
   - Translate a document: ONLY the drag-and-drop box (and the page count / cost line it already has). No meeting subject, no glossary, no briefing.
   - Upload a recording: ONLY the file drop box + the "minutes only" option + Start. No tab-audio hint.
   - Record for minutes only: ONLY a Start/Stop and the status line.
   - Talk in the room: ONLY the microphone Start and a one-line tip.
   Meeting subject / briefing / attendees apply to online meetings, uploads and minutes-only recordings (they improve names);
   they do NOT show for document translation.
3. Mobile first: it must be clean on a phone and a tablet (360 px wide up). No horizontal scroll.

## Part B — Online meeting: three popups, one step at a time, ALL THE SAME SIZE
Build ONE reusable `WizardShell` component: a centred modal with a FIXED size (e.g. `width: min(560px, 94vw); height: min(640px, 88vh)`),
a header showing "Step 1 of 3", the title, a short **"Why this matters"** box (2–3 plain sentences), the body (scrolls inside if long),
and a fixed footer with **Back** and **Next / Done**. Every step uses this same shell so the popup never changes size.
**Next stays disabled until the step is done** (that is how a step cannot be missed). Closing with ✕ keeps what was entered
and returns to the main screen; the Start button stays disabled until the 3 steps are completed for THIS meeting
(step 0, the one-time business step, is only once).

**Step 0 — one time only: "Tell us about your business"** (shown the first time the user starts an online meeting; remember with a
user pref like `mma-business-setup-done`; editable later from the menu "My business & glossary"):
- A large text box: "Describe your business in up to 1,000 words" with a live word counter. Minimum ~30 words to continue
  (a "Skip for now" link is allowed but warns once that names and terms will be less accurate).
- Why: "The interpreter learns what your business does, so words like 'inverter', 'Kyat loan' or a township name come out right."
- Show a short example the user can tap to copy (a made-up Myanmar company, e.g. a solar installer or a small bank branch).
- Below it: **Permanent glossary** — people and terms that are ALWAYS in your meetings (names, places, product words), each with a
  Burmese spelling or meaning. Reuse the existing glossary editing code; this is the permanent list, saved to the account.
- The text is saved on the account and used as background in every meeting (put it into the profile the app already sends as context;
  do not change the edge functions — if a field is needed, reuse the existing profile `briefing`/`background` field and tell Claude in the report).

**Step 1 of 3 — Meeting subject.** One field: "What is this meeting about?" Why: "The subject tells the interpreter which words to expect."
Tap-to-fill chips for the last 5 subjects. Next needs at least 3 characters.

**Step 2 of 3 — Meeting briefing.** A text box: "Who is meeting, what must be decided, anything unusual?" with a hint example and a
Why box. Next needs at least 10 words OR a tick "Nothing special to add" (so it is never silently skipped).

**Step 3 of 3 — Who is in the meeting.** Add attendees: name (English), Burmese spelling, role. Three ways, shown as simple buttons:
(a) "Forward the invitation to meetings@vetrojunction.com" (reuse `InviteHelpModal` text/links), (b) "Import from my calendar"
(reuse `CalendarImport`), (c) "Add by hand". People from the permanent glossary can be ticked. Why: "Names are the hardest part of Burmese.
Spelling them correctly here fixes them in the minutes." Done needs at least one person OR a tick "Just me / not sure yet".
Done closes the wizard and enables Start.

The wizard opens automatically when the user presses Start on an online meeting whose 3 steps are not complete. A small
"Edit meeting details" link on the main screen reopens it at step 1. A returning user opening the same meeting again sees the
values pre-filled and can press Next three times quickly.

## Part C — Wording, languages, tests
- All new text through i18n in `en.ts` and `my.ts`. Mark every new Burmese string `// REVIEW: Thuzar (task 17)`.
  Keep sentences short, plain, no jargon. Why-boxes are required on every step.
- The "before-and-after demo" (`WhyPrepareCard`) may be reused inside a Why box, collapsed by default. Do not remove it.
- Tests (vitest): mode default is `desktop`; the select lists 5 options; document mode hides the meeting steps; Next is disabled until each
  step's rule is met; the shell has the same size class for all steps; Step 0 only shows when the pref is unset; 1,000-word counter.
- Playwright check at 360×740 and 820×1180 (setDefaultTimeout 15000, `timeout 600 node …`): screenshots of the main screen in each
  mode and of each wizard step; assert the modal's bounding box is identical on all steps.
- `rm -rf node_modules/.tmp && npm run build` and `npx vitest run` must pass.

## Report
`handoff/reports/17-simple-layout-and-meeting-steps.md-REPORT.md` — plain English: what changed, what you tested, screenshots
paths, anything you had to reuse or could not do. Commit and push the branch `feature/document-translation`, never main. Stop.
