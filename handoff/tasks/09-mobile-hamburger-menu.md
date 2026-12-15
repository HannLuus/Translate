# Task 09 — Mobile hamburger menu (app looks neat and professional)

Written by Claude, 15 Dec 2026. Lucas: *"Create a hamburger menu on the mobile phone, not a lot of buttons there.
It needs to be in a menu, that's how the app looks nice and neat. This way it looks unprofessional."*

## Problem
`App.tsx` `.app__account-bar` shows ~10 buttons in a row (language, Owner Dashboard / Book time, Purchases,
Saved meetings, Help, Device check, Send feedback, Change password, Sign out, + anything task 08 added such as
"How to prepare a meeting"). On a phone they wrap into a wall of buttons.

## Build
1. **Phones and small tablets (≤ 899 px):** the top shows ONLY:
   - the fixed purple balance strip that is already there (`.app__balance-strip` — keep it as it is: balance + "Book time"),
   - one header row: app name/logo on the left, a ☰ hamburger button on the right (44×44 px, `aria-label="Menu"`,
     `aria-expanded`).
   ☰ opens a slide-in panel from the right (or full-width sheet) with ALL the account actions as a clean vertical
   list (icon + label, 48 px rows), grouped:
   - **Account:** user email (small grey), balance line, Book time, Purchases, Change password
   - **Meetings:** Saved meetings, Prepare meeting / How to prepare (if task 08 added it)
   - **Help:** Help, Device check, Send feedback
   - **Language:** the English / မြန်မာ switch
   - **Owner only:** Owner Dashboard
   - **Sign out** at the bottom, separated, in red text
   Close by: ✕ button, tapping the dim backdrop, Escape key, and automatically after choosing an item.
   Lock page scroll while open. Focus moves into the menu and back to ☰ when closed.
2. **Desktop (≥ 900 px):** keep a tidy bar: balance + Book time + Saved meetings + Help visible; everything else
   in a "⋯ More" / account dropdown using the SAME menu component. No row of 10 buttons anywhere.
3. During a running session (`app--session`), the menu must still work but must never cover the Stop button
   or the live translation unexpectedly.
4. All labels use existing i18n keys; any new ones in `en.ts` AND `my.ts` (under `// REVIEW: Thuzar (task 09)`).
   Burmese labels are longer — check nothing is cut off.
5. Same look as the rest of the app (colours, radius, fonts). No new libraries.

## Files you MAY change / add
`App.tsx` (UI only, the account bar), NEW `src/components/AppMenu.tsx`, `App.css`, `i18n/en.ts`, `i18n/my.ts`,
tests. Do not touch auth logic, billing, `_shared/*`, edge functions.

## Test
- Unit test: menu opens/closes (☰, ✕, backdrop, Escape, after item click); owner-only item hidden for normal users.
- Playwright screenshots, logged in, at 390 px, 820 px, 1280 px: closed and open, in English and Burmese, as a
  normal user and as owner (mock profile is fine). No sideways scroll at any width.
- `npm run build` + all tests green.

## Report
`handoff/reports/09-mobile-hamburger-menu.md-REPORT.md` with the screenshots. Commit + push branch
`feature/document-translation`. STOP. Claude reviews and deploys.
