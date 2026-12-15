# Task 08b — Finish task 08 (its run was stopped before it could commit + report)

Task 08's code is in the working tree (PrepTutorial.tsx, PrepCoach.tsx, exampleProfile.ts, prepMeeting.test.ts, edits in
ScenarioProfilePanel/FirstRunGuide/LandingPage/i18n/css). Its Playwright check froze at the 390 px "own profile / guide
prep step" part (a `.click()` with no timeout) for 2 h 45 min, so Claude stopped it. Task 13 may already be committed on top.
1. Check every "Build this" item of `tasks/08-teach-meeting-preparation.md` is really done; fix what is missing.
2. Fix the frozen step (the 390 px own-profile → close → guide prep step flow), with timeouts (see README rule).
3. Run the full check (unit + Playwright 390/1280) and write `handoff/reports/08-teach-meeting-preparation.md-REPORT.md`
   (as task 08 asks; mention it was finished in 08b). Commit + push branch `feature/document-translation`. STOP.
