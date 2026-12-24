# Task 25 — Meeting minutes as a real PDF

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed. Real Gemini and Recall were not called.

## What works

The **Email minutes** button is gone from saved meetings. The `email-minutes` edge function is unchanged.

In both places that used to offer a plain minutes download — the minutes view after Stop, and a saved meeting — the main button is now **Download minutes (PDF)**. **Download as text** stays as a small secondary link. One tap downloads a file named like `Meeting-minutes-Pathein-Weekly-Ops-2026-12-24.pdf`.

The PDF is A4 portrait. It has a title block, a Present table (name, position, joined, left), summary, numbered decisions, an action-item table (No. · Action · Owner · Due), open questions, key points, and the chronological record in smaller type. Empty sections are left out. Page numbers read **Page 1 of N**. The footer says **Prepared by Myanmar Meeting Assistant**. The words “Vetro Junction” are not printed. Markdown marks such as `##` and leading `-` are stripped.

The file is made in the browser and downloaded. Nothing is uploaded.

Burmese UI lines are in `my.ts` and marked `// REVIEW: Thuzar (task 25)`.

## PDF approach

I first tried html2canvas. It drew English, but Burmese names came out as empty boxes because that library does not shape Myanmar script.

The working method: build each A4 page as styled HTML, then let the browser itself draw that page (SVG foreignObject onto a canvas). The browser already shapes Myanmar, so names such as **မောင်မောင်** stay readable. Each page is stored as a JPEG inside the PDF, so the download works in Chrome on a tablet with no pop-up and no print dialog.

**English text is not selectable.** Correct Burmese won over selectable English. `pdftotext` on the sample file returned no text, which matches that choice.

No new library stayed in the app. The PDF code is loaded only when the button is clicked (`downloadMinutesPdf-*.js`, **14,029 bytes**). First page load did not grow: the main App file went from **1,250,434** to **1,246,686** bytes, and the small index file went from **369,911** to **370,559** bytes.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. **2,278** modules. **0** errors.
- **Vitest:** `npx vitest run` → **27 files, 149 tests, 0 failed**. New file `minutesPdf.test.ts` covers the minutes model, skipped empty sections, file-name cleaning, action-item rows (including blank Owner/Due), markdown stripping, and a PDF that starts with `%PDF`.
- **Playwright:** Chromium, stand-in saved meeting, `setDefaultTimeout(15000)`, `setDefaultNavigationTimeout(30000)`, `timeout 600`. Preview on `127.0.0.1:4185`, then stopped.
  - Sample meeting: **6** attendees (one named **မောင်မောင်**), **5** decisions, **8** action items, long record.
  - Download name: `Meeting-minutes-Pathein-Weekly-Ops-2026-12-24.pdf`.
  - File starts with `%PDF`, **2,513,922** bytes, **5** pages, A4 (`595.28 x 841.89` pts).
  - Page 1 shows the title, all 6 people, the Burmese name, summary, 5 decisions, and action rows 1–4. Rows 5–8 continue on page 2 with the table header repeated. The record runs through page 5.
  - **Email minutes** was not on the saved-meeting screen.

## Screenshots

In `handoff/reports/screenshots/`:

- `task25-pdf-page1.png` — page 1 of the sample PDF, with the Burmese name **မောင်မောင်**
- `task25-saved-detail-820.png` — saved meeting with **Download minutes (PDF)** and **Download as text**

## What is left

Claude to review and deploy from `feature/document-translation`. Thuzar still needs to review the new Burmese lines. After deploy, Lucas can download a real meeting PDF and attach it in the meeting chat.
