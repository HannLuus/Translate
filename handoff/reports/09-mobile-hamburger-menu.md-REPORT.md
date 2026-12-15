# Task 09 Report — Mobile hamburger menu (app looks neat and professional)

**Branch:** `feature/document-translation`
**Date:** 2026-12-15

## What now works (plain English)
1. **Clean mobile & small-tablet header (≤ 899 px) (`AppMenu.tsx`, `App.tsx`, `App.css`)**:
   - The fixed purple balance strip at the top (`.app__balance-strip` with balance + **Book time**) stays as it was.
   - Directly below it is a single clean header row: the app name/version/status on the left and a single **44 × 44 px ☰ Menu** button on the right (`aria-label="Menu"`, `aria-expanded`).
   - Tapping **☰** opens a slide-in menu drawer from the right with all actions arranged as 48 px icon + label rows in clear groups:
     - **Account:** user email (small grey), balance line, Book time, Purchases, Change password
     - **Meetings:** Saved meetings, How to prepare a meeting
     - **Help:** Help, Check mic & device, Send feedback
     - **Language:** English / မြန်မာ switch
     - **Owner:** Owner Dashboard (shown **only** to owner accounts, hidden from normal users)
     - **Sign out** at the bottom, separated, in red text
   - Closes via the **✕** button, tapping the dim backdrop, pressing **Escape**, or automatically after choosing an item.
   - Locks page scroll while open on mobile, moves keyboard focus into the menu when opened, and returns focus to **☰** when closed.
2. **Tidy desktop bar (≥ 900 px)**:
   - Shows only balance (or **Owner — unlimited**), **Book time**, **Saved meetings**, **Help**, and a **⋯ More** dropdown button using the same `AppMenu` component. No 10-button row anywhere.
3. **Safe during active sessions (`app--session`)**:
   - The menu is unmounted when closed so it never covers the **Stop** button or live translation, and closes immediately when an action is selected.
4. **English & Burmese translations (`i18n/en.ts`, `i18n/my.ts`)**:
   - Added all menu group and action labels in both English and Burmese (marked `// REVIEW: Thuzar (task 09)`), with line-wrapping so longer Burmese labels are not cut off.

## What was tested (real numbers)
- **Production build**: `cd my-interpreter && npm run build` (`tsc -b && vite build`) → **passed** (0 errors, 2237 modules transformed).
- **Unit tests**: `cd my-interpreter && npm test` (`vitest run`) → **11 test files passed, 55 tests passed** (including `src/__tests__/appMenu.test.ts` verifying closed-state accessibility attributes, owner-only item visibility, and 100% EN/MY i18n key parity).
- **Playwright UI & interaction checks (15 s / 30 s timeouts, 600 s hard limit, local Supabase route mocks)**:
  - Verified on **390 × 844** mobile: ☰ button ≥ 44 × 44 px, desktop bar hidden, `aria-expanded` toggles, body scroll locked while open, focus moves into menu on open, **Owner Dashboard** hidden for normal users and visible for owner, closes via **✕** (focus returns to ☰), backdrop tap, **Escape** (focus returns to ☰), and auto-closes on item click (**Saved meetings** opens modal).
  - Verified **0 page errors** and **0 horizontal overflow** (`scrollWidth <= innerWidth`) across **390 px**, **820 px**, and **1280 px** in **English** and **Burmese**, **closed** and **open**, for both **normal user** and **owner**.
  - Screenshots saved in `handoff/reports/screenshots/`:
    - `task09-390-en-user-closed.png`, `task09-390-en-user-open.png`
    - `task09-390-my-user-closed.png`, `task09-390-my-user-open.png`
    - `task09-390-en-owner-closed.png`, `task09-390-en-owner-open.png`
    - `task09-820-en-user-closed.png`, `task09-820-en-user-open.png`
    - `task09-820-my-user-closed.png`, `task09-820-my-user-open.png`
    - `task09-820-en-owner-closed.png`, `task09-820-en-owner-open.png`
    - `task09-1280-en-user-closed.png`, `task09-1280-en-user-open.png`
    - `task09-1280-my-user-closed.png`, `task09-1280-my-user-open.png`
    - `task09-1280-en-owner-closed.png`, `task09-1280-en-owner-open.png`

## What is left
- Thuzar to review the Burmese menu labels marked `// REVIEW: Thuzar (task 09)` in `my-interpreter/src/i18n/my.ts`.
