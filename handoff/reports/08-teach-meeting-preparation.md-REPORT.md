# Task 08 Report — Teach people to prepare the meeting ("monkey see, monkey do")

**Branch:** `feature/document-translation`
**Date:** 2026-12-15
**Note:** Task 08's implementation was already in the tree (and committed alongside task 13); it was verified, layout-fixed, tested, and reported in **Task 08b**.

## What now works (plain English)
1. **"Why prepare?" proof card everywhere (`WhyPrepareCard` in `PrepTutorial.tsx`)**:
   - Appears at the top of the meeting preparation modal, inside the First-Run Guide ("Before you start: prepare in 2 minutes" with "Show real example"), and on the landing page (`#prepare-proof`: *"Prepare in 2 minutes — get the names right"*).
   - Shows the real side-by-side **Without preparation** vs **With preparation** English results from `handoff/reference/context-demo.md`, a **Play Burmese audio** button for `/demo/context-demo.mp3`, and the honest note (*"Real test with a computer voice, which is harder to understand than a person. Same recording, run twice."*).
2. **Monkey-see-monkey-do guided tour (`PrepTutorial.tsx`, `ScenarioProfilePanel.tsx`, `exampleProfile.ts`)**:
   - Auto-opens the first time a user opens the meeting preparation modal, and can be re-opened anytime from the First-Run Guide (*"How to prepare a meeting (2-min tour)"*) or inside the modal (*"How to prepare a meeting"*).
   - Walks through all 7 steps in order with a spotlight and "What + Why" card while live-filling the Pathein branch example (`Pathein branch – weekly`, `U Kyaw Zin Tun`, `Daw Khin Thida`, `Pathein branch`, `AMC = Annual Maintenance Contract`, subject & briefing, keeping context ON, pressing Start).
   - Ends with **Now do your own** (opens a blank profile with numbered hints next to each field), **Keep the example**, and **Clear the example**.
3. **Friendly Prep Coach & status line (`PrepCoach.tsx`, `App.tsx`)**:
   - Shows a live status line under Start (*"Preparation: 0 people · 0 words · no subject"*).
   - If the user presses Start with 0 people/places, 0 glossary words, and no subject, shows a non-blocking reminder (*"Add 3 names before you start — it takes 1 minute and fixes most mistakes"*) with **Prepare now (1 min)** and **Start anyway** (remembered per profile).
   - Fixed `.app__controls` in `App.css` (`flex-direction: column`) so the Start button, status line, and PrepCoach stack cleanly vertically on both mobile (390 px) and desktop (1280 px).
4. **Field examples & Burmese translations (`ScenarioProfilePanel.tsx`, `i18n/en.ts`, `i18n/my.ts`)**:
   - Added grey example lines and tips under People, Glossary, Subject, Briefing, and Profile reuse.
   - All new strings are translated into English and Burmese (marked `// REVIEW: Thuzar (task 08)`).

## What was tested (real numbers)
- **Unit tests**: `cd my-interpreter && npm test` (`vitest run`) → **10 test files passed, 52 tests passed** (including 6 tests in `src/__tests__/prepMeeting.test.ts` covering PrepCoach empty/dismiss logic, tutorial step order, example profile, and 100% EN/MY i18n key parity).
- **Production build**: `cd my-interpreter && npm run build` (`tsc -b && vite build`) → **passed** (0 errors, 2236 modules transformed).
- **Playwright UI check (with 15s/30s timeouts and 120s hard limit)**:
  - Tested both **1280x844** and **390x844** against `vite preview` (with local Supabase route mocks, no live server touched):
    - Landing `#prepare-proof` card visible
    - `/app` PrepStatusLine + PrepCoach on empty Start
    - All 7 PrepTutorial steps (1 → 7)
    - "Now do your own" empty profile with numbered hints → modal close
    - Help → FirstRunGuide → "Before you start: prepare in 2 minutes" proof card → reopen 2-min tour
  - Result: **0 page errors** on both 1280 px and 390 px.
  - Screenshots saved in `handoff/reports/screenshots/task08-*-1280.png` and `task08-*-390.png`.

## What is left
- Thuzar to review the Burmese strings marked `// REVIEW: Thuzar (task 08)` in `my-interpreter/src/i18n/my.ts`.
