# Task 18 — A permanent PEOPLE directory (reusable across meetings) + make the permanent glossary really permanent

Written by Claude, 23 Dec 2026. Lucas after using task 17: *"If a meeting is prepared and all the attendees were added by hand, how can we
reuse them next time? We must grow the people in our meetings and see their position and department, so that for a Branch Managers meeting
all the branch managers are easy to select. Other attendees: a combo box where you start typing a name and select the person. Name is
compulsory, position is compulsory. The department can be found from the position description."*

## What Claude found in the live data (an owner account; no personal data is quoted here)
- The business description saved fine (about 466 words) on the profile as `businessBackground`.
- The **permanent glossary is EMPTY**: the glossary lives per meeting profile, so it is not permanent, and wizard step 0 edits only the
  active profile.
- A dozen people were added by hand, but they are stored INSIDE one meeting profile (`directory`), with the job title typed into the
  free-text `notes`. They cannot be picked in the next meeting.
- Storage today: table `interpreter_workspace` (jsonb `scenario_profiles`, see `services/interpreterWorkspaceDb.ts`).

## Build
1. **Account-level data (new, additive).** Add to the workspace row two new jsonb columns via a NEW migration file
   (`supabase/migrations/20261223120000_workspace_people_glossary.sql`; Claude applies it, you only write it; additive, `if not exists`):
   `people_directory jsonb not null default '[]'`, `permanent_glossary jsonb not null default '[]'`. Extend `InterpreterWorkspaceRow`,
   fetch/upsert/load accordingly (RLS already covers the row). **One-time, idempotent migration of old data on first load:** copy every
   `directory` person from all existing profiles into `people_directory` (de-duplicate by lower-case name with
   `dedupeAndMergeDirectory`), moving the old `notes` text into `position`; copy every profile glossary entry into `permanent_glossary`
   (de-dupe by term). Never delete the old profile fields.
2. **Person record** (`types.ts`, new `PersonRecord`): `id, name (compulsory), position (compulsory), department (derived, editable),
   burmeseName?, email?, company?, active?, lastUsedAt, createdAt`. Validation everywhere a person is added or edited: **name and
   position cannot be empty** (inline red message, Add/Save disabled). Existing people with no position are listed at the top as
   "Please add a position"; they still work in old meetings but cannot be re-saved without one.
3. **Department from position** (new `lib/department.ts`, pure + unit tests): case-insensitive keyword map, English first, a few
   Burmese words too. Examples: "CFO|Finance|Accountant" → Finance; "Marketing" → Marketing; "HR" → Human Resources;
   "Logistics|Warehouse" → Logistics & Warehouse; "Sales" → Sales; "Service|Workshop" → Service; "Spare parts" → Spare parts;
   "Admin" → Administration; "Ops|Operations" → Operations; "General Manager|Director|CEO|MD" → Management; "Branch Manager" → Branches;
   "Training" → Training; else "Other". The department shows as a small editable chip next to the person (auto-filled; a manual change is
   remembered). Also derive a **group** from the position for bulk-picking, e.g. "Branch Managers", "Marketing".
4. **Picker in meeting step 3** (replace the free "Add by hand" row): a **combo box**, a text field that suggests as you type
   (match on name, Burmese name, position, department); tap a suggestion to add that person to this meeting. Under it:
   - "Add a group": a drop-down of positions/departments ("All Branch Managers (6)", "Marketing (3)", "Management (4)") that adds the whole
     group in one tap (each person still removable).
   - A "New person" mini-form (name, position, both compulsory; Burmese spelling optional; department auto) that SAVES to the permanent
     directory and adds to this meeting at once. Typing a name that does not exist offers "Add 'X' as a new person".
   - Attendees from an invitation email or the calendar import are also saved to the directory (name + email, position "Please add")
     and shown in a "Needs a position" list.
   Selected people show: name, position, department chip, ✕ to remove from THIS meeting (does not delete from the directory).
5. **Manage page "People"** (menu, next to "My business & glossary"): list grouped by department with search; edit, delete (confirm), merge
   duplicates, "last used" date, and an "Out of date?" flag on people not used in 6 months so the list stays current. Same compulsory fields.
6. **Permanent glossary at account level:** step 0 and the "My business & glossary" page edit `permanent_glossary`, not the profile's.
   The meeting context string (`lib/meetingSetup.ts`) = business background + permanent glossary + the people selected for THIS meeting
   + the meeting briefing. Every selected attendee goes in as "Name (Position, Department)". Per-meeting glossary entries may still exist
   and are merged. Do not change any edge function.
7. The profile's old `directory` stays readable so old saved meetings still open; new meetings store the selected person ids plus a
   snapshot (name, position, department) on the saved meeting.
8. i18n in `en.ts` and `my.ts`; Burmese lines marked `// REVIEW: Thuzar (task 18)`. Plain, short wording.

## Files you MAY change
`types.ts`, `services/interpreterWorkspaceDb.ts`, `lib/meetingSetup.ts`, `lib/directoryFormat.ts`, `lib/burmeseNames.ts`,
`components/MeetingSetupWizard.tsx`, `components/ScenarioProfilePanel.tsx`, `components/AppMenu.tsx`, `App.tsx`, CSS, i18n,
`services/meetingsDb.ts` (snapshot only), new files (`lib/department.ts`, `components/PeopleCombo.tsx`, `components/PeopleManager.tsx`,
tests) and the one new migration file.

## Tests and report
- vitest: department mapping (at least 25 made-up positions), compulsory validation, one-time migration (idempotent, no duplicates,
  notes → position), combo filtering, group add, context string contains "Name (Position, Department)". Use only invented names in tests.
- Playwright at 360×740 and 820×1180 (`setDefaultTimeout(15000)`, `timeout 600`): add 3 people, reopen for the next meeting, find one by
  typing, add "All Branch Managers"; screenshots. `rm -rf node_modules/.tmp && npm run build` and `npx vitest run` must pass.
- Report `handoff/reports/18-people-directory-and-permanent-glossary.md-REPORT.md`: plain English, what you tested with real numbers.
  Commit and push branch `feature/document-translation`, never main. Do not run the migration anywhere live. Stop.
