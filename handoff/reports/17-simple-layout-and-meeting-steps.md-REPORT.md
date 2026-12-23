# Task 17 — Simple layout and meeting steps

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed.

## What changed

The five big mode buttons are gone. A new user now starts on **Online meeting**. Other jobs sit in one drop-down labelled **What do you want to do?**

The screen then shows only what that choice needs:

- **Online meeting:** meeting setup, Start, the Teams/Zoom tab-audio hint, and Include my voice.
- **Translate a document:** only the document box. No subject, glossary, or briefing.
- **Upload a recording:** file picker, minutes-only tick, meeting details, Start.
- **Record for minutes only:** meeting details, Start/Stop, and the status line.
- **Talk in the room:** Start and a one-line tip.

Online meetings now use same-size popups, one step at a time:

0. Once only: tell us about your business (up to 1,000 words, at least 30, or Skip with a one-time warning) plus the permanent glossary.
1. Meeting subject (at least 3 characters; last 5 subjects as tap chips).
2. Briefing (at least 10 words, or tick Nothing special to add).
3. Who is in the meeting (invite email, calendar import, or add by hand; or tick Just me / not sure yet).

**Next** stays off until the step is done. Start stays off until the 3 meeting steps are done for this meeting. Closing with × keeps what was typed. **Edit meeting details** reopens at step 1. The menu item **My business & glossary** reopens the one-time business step.

The business text is saved on the account and sent as background in every meeting. No edge function was changed. The app already sends one combined context string (glossary + people + briefing). The business text is put at the front of that string as `Business background:`. It is also stored on the profile as `businessBackground`.

All new English and Burmese wording is in the language files. New Burmese lines are marked `// REVIEW: Thuzar (task 17)`.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. 2,256 modules. 0 errors.
- **Vitest:** `npx vitest run` → **17 files, 91 tests, 0 failed**. New file `simpleLayoutAndMeetingSteps.test.ts` has 8 tests: default mode is desktop; drop-down has 5 options; document mode hides meeting steps; Next rules; same shell class; Step 0 pref; 1,000-word cap; EN/MY key match.
- **Playwright:** 360×740 and 820×1180, timeout 15 s, whole run under `timeout 600`. Default mode was desktop. Drop-down had 5 options. Document mode hid meeting details. Next stayed off until each step was done. Wizard box was the same on every step:
  - 360×740: **336 × 640** at (12, 50)
  - 820×1180: **560 × 640** at (130, 270)
  - No sideways scroll at either width.

This machine has Python Playwright, not Node Playwright, so the check ran as `timeout 600 python3 /tmp/task17-check.py`.

## Screenshots

In `handoff/reports/screenshots/`:

- `task17-mode-desktop-360.png`, `task17-mode-desktop-820.png`
- `task17-mode-document-360.png`, `task17-mode-document-820.png`
- `task17-mode-upload-360.png`, `task17-mode-upload-820.png`
- `task17-mode-minutes-360.png`, `task17-mode-minutes-820.png`
- `task17-mode-room-360.png`, `task17-mode-room-820.png`
- `task17-wizard-step0-360.png` … `task17-wizard-step3-360.png`
- `task17-wizard-step0-820.png` … `task17-wizard-step3-820.png`

## What was reused, and what was left

- Reused the existing glossary editor, calendar import, invite-help text, and the collapsed before-and-after demo inside the Why box.
- `AppMenu.tsx` was not in the allowed file list, so the menu label was changed through the existing i18n key `prepTutReopenBtn` (“My business & glossary”).
- `PermissionChecker.tsx` was not in the allowed file list. On a 360 px phone the old tab-audio warning still wraps onto many short lines. It only shows for Online meeting and minutes-only recording.
- Online meeting still shows Play translation aloud, Response, and Advanced & diagnostics, because those are the live-meeting controls after setup.
- Speech, translation, and payment code was not changed.

## What is left

Claude to review and deploy from `feature/document-translation`. Thuzar to review the Burmese lines marked `// REVIEW: Thuzar (task 17)`.
