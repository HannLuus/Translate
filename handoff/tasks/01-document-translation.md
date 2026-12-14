# Task 01 — Translate a Burmese document (PDF or photo) into an English Word document

Written by Claude, 14 Dec 2026. Lucas approved the quality of the proof run.

## Why
Foreigners in Myanmar get official papers in Burmese: government letters, leases, contracts, notices, lists.
These are usually PHONE SCANS (CamScanner) with no text layer. Google Translate's document tab returns scanned
text untranslated. We already use Gemini, which reads scanned pages directly. Proof (Claude, today): a 16-page
CamScanner PDF, pages scanned OUT OF ORDER → 16 pages in 64 s, 424 items, page order rebuilt from the printed
Burmese page numerals, ~5k tokens per page, quality approved by Lucas.
Proof code: `handoff/reference/proof_translate_pages.py` (prompt + per-page call) and `proof_build_docx.py`
(summary + Word layout). Copy the prompts; rewrite the code in TypeScript.

## Design (follow it)
Privacy and edge time limits decide the design: **the document never leaves the browser except one page image at
a time, and nothing is stored on the server.**

1. **New mode in the app**: "Translate a document" next to the existing modes (PlatformSelector / App.tsx).
   Logged-in users only (the app has accounts: use the existing AuthContext session).
2. **Upload**: PDF, JPG, PNG, HEIC/HEIF if the browser can decode it; several photos at once = one document.
   Limit 30 pages per document (clear message above that). Max 25 MB.
3. **In the browser**: render each PDF page to a JPEG (~170 dpi, quality 0.85) with `pdfjs-dist`; downscale
   photos to max 2000 px long side.
4. **New edge function `translate-document-page`** (POST, JSON `{ image_base64, mime }` → JSON):
   Gemini 2.5 Pro with the proof prompt, `responseMimeType: application/json`, temperature 0.1.
   Returns `{ printed_page_number, blocks:[{type, number, burmese, english}] }`. Retry 2× on 429/5xx.
   Require a valid Supabase user JWT in the function (check it with the anon client `auth.getUser`), reject otherwise.
   Do not log document text. Handle old **Zawgyi**-font text: tell Gemini to output Unicode Burmese.
5. **Browser calls pages 4 at a time**, shows progress "Page 7 of 16…", and a page that fails twice is shown as
   "page N could not be read" (the rest still finishes).
6. **Page order**: sort by `printed_page_number`; pages without one keep upload order and fill the missing numbers
   (the proof's page 1 had no readable number). Note in the doc when pages were re-ordered.
7. **New edge function `translate-document-summary`** (POST `{ english_text }`): Gemini 2.5 Pro returns JSON
   `{title, from, what_it_is, main_points[], what_it_means, actions_deadlines, check_with_official}`.
   ⚠ STRICT: only facts written in the document. No interpretation like "regulatory alignment" (the proof did that,
   Lucas's reviewer flagged it). If no actions/dates/fees: "None stated in the document."
8. **Word document built in the browser** with the `docx` npm package, downloaded directly:
   - Page 1: title, orange line "AI translation — for understanding only, NOT a certified translation. Confirm
     important details with the issuing office.", summary fields, main points, "N pages, M items".
   - Then per page: heading "Page N", table with 3 columns **number (narrow, ~1 cm) | Burmese | English**,
     headings bold. Burmese font "Noto Sans Myanmar" (set `cs` and `eastAsia` fonts too).
   - File name: `<title> - ENGLISH.docx`.
   - Also show the summary and translation on screen (so phone users can read without Word).
9. **No storage**: no upload to Supabase storage, no DB rows with document text. You MAY add one row per document
   to a usage table later — not in this task.

## Tests (must run and pass; put numbers in the report)
- Unit tests: page-order logic (incl. missing numbers and duplicates), docx builder (Burmese text present,
  3 columns), JWT rejection in both functions.
- **Real run** with `/root/ops/fixtures/burmese-scan-16p-trade-fair.pdf` (16 pages, do NOT commit it) against a
  locally served copy of the functions (`supabase functions serve` or deno) with the key from the environment
  (`export VERTEX_AI_API_KEY=$(grep -o "VERTEX_AI_API_KEY: .*" /root/supabase-translate/docker-compose.yml | awk '{print $2}')`
  — read-only, never write that file). Expected: 16 pages, printed numbers 1–16 after sorting, ≥400 items;
  Claude's proof output is `/root/ops/fixtures/burmese-scan-16p-expected.json` — compare item counts per page.
- Build passes (`npm run build` in my-interpreter), existing tests still pass.
- Save the generated docx to `/root/ops/fixtures/task01-output.docx` (not in git) and 2 screenshots of the new
  screen to `handoff/reports/task01-*.png` (playwright, phone width 390 px and desktop).

## Done when
1. All of the above works and tests pass.
2. Report `handoff/reports/01-document-translation.md-REPORT.md` (plain English, numbers, what is left).
3. Commit + push **branch feature/document-translation** (never main). STOP. Claude reviews and deploys.
