# Task 18 — People directory and permanent glossary

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed. Migration was written only, not run on any live database.

## What changed

People now live on the **account**, not inside one meeting. After you add someone once, the next meeting can pick them again.

- Each person has a **name** and a **position** (both required). Department is filled from the position (Finance, Marketing, Branches, and so on) and can be edited. A small chip shows the department.
- Meeting step 3 no longer uses the free “Add by hand” row. You type in a combo box, tap a match, or add a whole group such as **All Branch Managers (2)**. **New person** saves to the permanent list and adds them to this meeting. Removing ✕ only takes them out of this meeting.
- Invitation and calendar attendees are saved to the directory with position **Please add**, and they show in a **Needs a position** list.
- Menu item **People** (next to **My business & glossary**) lists everyone by department, with search, edit, delete (asks first), merge duplicates, last-used date, and **Out of date?** if not used for 6 months.
- The **permanent glossary** is now on the account. Step 0 and **My business & glossary** edit that list. The meeting context string is: business background + permanent glossary + people chosen for this meeting as `Name (Position, Department)` + briefing. Per-meeting glossary lines are still merged in. No edge function was changed.
- Old profile `directory` fields are left in place so old meetings still open. New meetings store selected person ids plus a name/position/department snapshot.

On first load, people and glossary lines from old profiles are copied into the new account lists (same name or term is not copied twice; old `notes` become `position`).

New database columns (Claude applies `supabase/migrations/20261223120000_workspace_people_glossary.sql`):
- `interpreter_workspace.people_directory`
- `interpreter_workspace.permanent_glossary`
- `saved_meetings.people_snapshot` (ids + snapshot for a saved meeting)

All new English and Burmese wording is in the language files. New Burmese lines are marked `// REVIEW: Thuzar (task 18)`.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. 2,260 modules. 0 errors.
- **Vitest:** `npx vitest run` → **18 files, 97 tests, 0 failed**. New file `peopleDirectoryAndGlossary.test.ts` has 6 tests: 28 made-up positions mapped to departments; name and position required; one-time migration (3 people from 4 old rows, notes → position, glossary de-duped, second run no duplicates); combo filter by name / Burmese name / position / department; group add of 2 Branch Managers; context string contains `Aye Chan (Branch Manager, Branches)` and `Min Thu (CFO, Finance)`.
- **Playwright:** 360×740 and 820×1180, `setDefaultTimeout(15000)`, whole run under `timeout 600`. Mocked sign-in, no live server. Added 3 people (Aye Chan and Ko Ko Lwin as Branch Manager, Su Su Win as Marketing Executive). Reloaded for the next meeting: directory still had **3** people. Typed `Su Su` and found Su Su Win. Chose **All Branch Managers** and both branch managers came back. No sideways scroll at either width.

This machine has Python Playwright, not Node Playwright, so the check ran as `timeout 600 python3 /tmp/task18-check.py`.

## Screenshots

In `handoff/reports/screenshots/`:

- `task18-added-3-360.png`, `task18-added-3-820.png`
- `task18-reopen-360.png`, `task18-reopen-820.png`
- `task18-typed-find-360.png`, `task18-typed-find-820.png`
- `task18-group-add-360.png`, `task18-group-add-820.png`

## What is left

Claude to review, apply the migration, and deploy from `feature/document-translation`. Thuzar to review the Burmese lines marked `// REVIEW: Thuzar (task 18)`.
