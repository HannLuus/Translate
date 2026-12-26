# Task 25 — Meeting minutes as a real PDF (replace the email button)

Written by Claude, 24 Dec 2026. Lucas: "Remove the email button, it gives us nonsense. Rather let me download a PDF with the minutes in a very good structure, not like a text file, like any good meeting minutes document. Then I attach it and send it in the meeting chat myself."

## Build
1. **Remove the "Email minutes" button** and `EmailMinutesDialog` from the UI (`SavedMeetingsPanel.tsx`, anywhere else it is used) and the unused `emailMinutesBtn`-style strings if nothing else uses them. Leave the `email-minutes` edge function in place (do not delete or change it).
2. **New button "Download minutes (PDF)"** in BOTH places where "Download meeting minutes" exists today: the minutes view in `App.tsx` (after Stop) and the saved meeting detail in `SavedMeetingsPanel.tsx`. Keep the existing plain-text download as a small secondary link/button, not the main one. One tap = a `.pdf` file downloads (file name like `Meeting-minutes-<title>-<YYYY-MM-DD>.pdf`, no spaces or odd characters).
3. **The PDF must look like proper minutes** (A4, portrait, page numbers "Page 1 of N", the footer line "Prepared by Myanmar Meeting Assistant"; do NOT print the words "Vetro Junction" anywhere):
   - Title block: "Meeting minutes", the meeting title (saved title, or "Meeting" if none), date and time of the meeting, duration if known.
   - **Present** table from `attendanceBlock` / the attendee data: name, position (when matched), joined / left times. Skip the section if there is none.
   - **Summary** (the executive summary, as paragraphs).
   - **Decisions**: numbered list.
   - **Action items**: a real table with columns No. · Action · Owner · Due (use `actionItemsDetailed` when present, else the plain strings with Owner/Due blank).
   - **Open questions**: bullet list.
   - **Key points**: bullet list.
   - **Record of the meeting**: the chronological record at the end, smaller text.
   - Clean typography: a readable sans font, a clear heading hierarchy, a thin rule under headings, light grey table header, comfortable margins, no section printed when it is empty. No markdown symbols (`##`, `-`) may appear in the PDF.
4. **Burmese must not turn into boxes.** Minutes are mostly English, but names can be in Burmese script. Test with a Burmese name in the attendee table and in the text. jsPDF-style libraries do not shape Myanmar script. Pick the approach that renders it correctly (for example: build the minutes as styled HTML in a hidden element and convert it with a library that rasterises real browser text, or embed a Myanmar font only if shaping is proven correct). Prefer selectable text for the English parts if that is possible without breaking Burmese; correctness of Burmese beats selectable text. Keep any new dependency small and lazy-loaded (dynamic `import()` on click) so the first page load does not grow.
5. The PDF must work on an Android tablet in Chrome (no popups, no print dialog: it downloads directly). Do not use `window.print()`.
6. Strings in `en.ts`, Burmese in `my.ts` marked `// REVIEW: Thuzar (task 25)`.

## Do not
- Do not send, store or upload the PDF anywhere. It is made in the browser and downloaded.
- Do not touch billing, bot functions, the relay, or the `email-minutes` function.

## Tests
`npm run build`, `npx vitest run` (add tests for the pure part: building the minutes model from `MeetingMinutesResult` + attendees, empty sections skipped, file name cleaning, action-item table rows). Run a browser check (Playwright) that clicking the button downloads a non-empty file starting with `%PDF`, and look at page 1 as an image (save to `handoff/reports/screenshots/`) for a sample with 6 attendees, 5 decisions, 8 action items, a Burmese name, and a long record spanning 3 pages. Never call real Gemini/Recall in tests.

## Report
Plain English. Say which PDF approach you picked and why, whether English text is selectable, how Burmese renders (attach the screenshot), the size added to the bundle. Commit + push the BRANCH (never main), stop.
