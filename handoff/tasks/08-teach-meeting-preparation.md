# Task 08 — Teach people to PREPARE the meeting ("monkey see, monkey do")

Written by Claude, 15 Dec 2026, from Lucas's words: *"people need to be trained how to use the app correctly…
show them monkey see, monkey do, and why it is necessary. The more information the AI has, the more accurate
the assistant is. Otherwise people will say it's just like every other app."*

## Why (put this idea everywhere, in plain words)
The AI only hears sound. It does not know your company, your people, your places or your abbreviations.
Burmese names and abbreviations are the #1 cause of wrong translations. A 2-minute preparation (who is in the
meeting, places/branches, company words, what the meeting is about) makes the difference between a useless
and a useful translation. PROOF we have: `handoff/reference/context-demo.md` (real run, same audio twice:
"Ukraine/Putin/Zelensky" nonsense vs. the correct names + "AMC (Annual Maintenance Contract)").

## What already exists (use it, don't rebuild)
`ScenarioProfilePanel.tsx` ("Prepare meeting (subject, attendees & glossary)" button → modal "Meeting profile —
glossary, attendees & briefing") with: profile name, **People, places & branches** (name, category, role),
**Glossary** (term → meaning), **This meeting — subject**, **Meeting briefing**, and the checkbox
"Use meeting & glossary context". Saved per user (`interpreter_workspace`). Do NOT change how this data is sent
to the AI (no edits to `_shared/*`, `interpret/`, `api.ts` request shapes).

## Files you MAY change / add
`ScenarioProfilePanel.tsx`, `FirstRunGuide.tsx`, `App.tsx` (UI only), NEW `src/components/PrepTutorial.tsx`,
NEW `src/components/PrepCoach.tsx`, NEW `src/lib/exampleProfile.ts`, `i18n/en.ts` + `i18n/my.ts`,
landing components (`LandingPage.tsx`), css, `public/demo/*`, tests.

## Build this
1. **"Why prepare?" card with the real proof** (in the prep modal top, in the first-run guide as a step, and on the
   landing page as a section "Prepare in 2 minutes — get the names right"): side-by-side "Without preparation" /
   "With preparation" English results from `context-demo.md`, a ▶ play button for `public/demo/context-demo.mp3`,
   and the honest line from that file. Short, big text, mobile-first.
2. **Monkey-see-monkey-do tutorial** (`PrepTutorial.tsx`): a step-by-step guided tour that highlights the REAL
   controls one at a time (dim the rest, arrow/spotlight, "Next"), using an EXAMPLE profile it fills in live
   while the user watches (typing animation is fine):
   1) "Name this meeting profile" → "Pathein branch – weekly"  2) "Add the people" → U Kyaw Zin Tun (Operations
   Manager), Daw Khin Thida (Branch manager)  3) "Add places / branches" → Pathein branch  4) "Add your company's
   words" → AMC = Annual Maintenance Contract  5) "What is this meeting about?" → subject + one-line briefing
   6) "Keep 'Use meeting & glossary context' ON"  7) "Now press Start". Each step: 1 sentence WHAT + 1 sentence WHY.
   Then: "Now do your own" → opens an empty profile with the same steps as small numbered hints next to each field.
   Buttons: "Keep the example" / "Clear the example". Re-openable anytime ("How to prepare a meeting" in Help).
   Show it automatically: first time a user opens the prep modal, and from the first-run guide.
3. **Prep coach before Start** (`PrepCoach.tsx`): when the user presses Start and the active profile has
   0 people AND 0 glossary entries AND no subject → a friendly card (not a blocker): "Add 3 names before you start —
   it takes 1 minute and fixes most mistakes" with buttons "Prepare now (1 min)" / "Start anyway". Remember
   "Start anyway" per profile so it doesn't nag every time. Also show a small "Preparation: 2 people · 1 word ·
   subject ✓" status line under the Start button.
4. **Field help inside the modal**: under each section one example line in grey (e.g. People: "Ko Aung Min –
   Finance, Daw Su Su – HR"; Glossary: "PO = purchase order, KPI = target"), and a tip: "Write names the way you
   want them in English (U, Daw, Ko, Ma)". Tips about reusing profiles: "Make one profile per regular meeting
   (weekly ops, board, client X) — it is saved and ready next time."
5. **All new text in English AND Burmese** (`my.ts`, natural everyday Burmese; add the new keys under a
   `// REVIEW: Thuzar (task 08)` comment).

## Test
- Unit tests: coach shows only when all empty; "Start anyway" remembered; tutorial step order; i18n key parity.
- Playwright screenshots at 390 px and 1280 px: each tutorial step, the why-card, the coach card, landing section.
- `npm run build` + all tests green.

## Report
`handoff/reports/08-teach-meeting-preparation.md-REPORT.md`. Commit + push branch `feature/document-translation`. STOP.
(Note: `main` = live now; Claude merges and deploys after review.)
