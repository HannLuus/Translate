# Task 10 Report — Honest positioning (no face-to-face / live claims)

**Branch:** `feature/document-translation`
**Date:** 2026-12-15

## What now works (plain English)
1. **Honest landing page, auth screen, and SEO meta tags (`i18n/en.ts`, `i18n/my.ts`, `LandingPage.tsx`, `my-interpreter/index.html`)**:
   - Removed all claims of "face-to-face", "in-person", "site visits", "real-time", "live interpretation", and "as they happen".
   - Updated the hero line to explain what the app actually does: *"Burmese → English translation of your Zoom, Teams and Google Meet calls, minute by minute — plus full meeting minutes and your English replies spoken in Burmese."*
   - Updated the "How it works" step 2 to say *"Read the English as the meeting goes (about a minute behind)."*
   - Updated the auth highlight to *"Zoom, Teams, Google Meet — or upload a recording"*, and replaced *"Factory & site visits"* in the audience list with *"Recorded meetings (upload a recording, get transcript + minutes)"*.
   - Added a new FAQ item (**"How fast is the translation?"** → *"About one minute behind the speaker. The app translates in one-minute pieces so nothing is skipped and names come out right. It is made for meetings, not for quick back-and-forth chat."*).
   - Updated `my-interpreter/index.html` title, description, Open Graph, and Twitter meta tags to match.
   - Updated all matching Burmese strings in `my-interpreter/src/i18n/my.ts` under `// REVIEW: Thuzar (task 10)`.
2. **Mode picker & First-run guide inside the app (`PlatformSelector.tsx`, `FirstRunGuide.tsx`)**:
   - Kept the microphone mode working, but moved it **last** in both the mode picker and the first-run guide.
   - Renamed the microphone mode to **"Microphone (phone call on speaker or recording in the room)"** with the note *"About a minute behind — best for listening, not for quick back-and-forth."*
   - Placed **Online Meeting (Tab)** / **Zoom, Teams, or Meet on a computer** **first** and marked it **Recommended**.

## What was tested (real numbers)
- **Banned-phrase grep**:
  `grep -riE "face-to-face|real-time|in-person|site visit|as they happen" my-interpreter/src/landing my-interpreter/src/i18n my-interpreter/index.html` → **0 matches**.
- **Production build**: `cd my-interpreter && npm run build` (`tsc -b && vite build`) → **passed** (0 errors, 2237 modules transformed).
- **Unit tests**: `cd my-interpreter && npm test -- --run` (`vitest run --run`) → **11 test files passed, 56 tests passed** (including a new check in `src/__tests__/onboardingAndI18n.test.ts` verifying 0 banned phrases in `en.ts`, exact `faq10Q`/`faq10A`, `modeDesktopRecommended`, and `modeMicTitle`/`modeMicDesc`, plus 100% EN/MY key parity).
- **390 px mobile screenshots** (Playwright with 15 s / 30 s timeouts and local Supabase route mocks):
  - `handoff/reports/screenshots/task10-landing-hero-390.png`
  - `handoff/reports/screenshots/task10-first-run-guide-390.png`
  - `handoff/reports/screenshots/task10-mode-picker-390.png`

## What is left
- Thuzar to review the Burmese copy marked `// REVIEW: Thuzar (task 10)` in `my-interpreter/src/i18n/my.ts`.
