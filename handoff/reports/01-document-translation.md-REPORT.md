# Task 01 Report — Translate a Burmese document into an English Word document

Done on branch `feature/document-translation` (never touched `main` or live server).

## What works
- **New "Translate a document" mode** in the app (`my-interpreter/src/components/PlatformSelector.tsx`, `DocumentTranslator.tsx`, `App.tsx`) for logged-in users.
- **Upload & browser-side preparation** (`my-interpreter/src/document/imagePrep.ts`):
  - Accepts scanned PDFs or multiple photos (JPG, PNG, HEIC/HEIF if the browser can decode them).
  - Enforces the **30-page** and **25 MB** limits with clear error messages.
  - Renders PDF pages in the browser at ~170 dpi JPEG (quality 0.85) with `pdfjs-dist` and downscales photos to max 2000 px long side. Nothing is stored on the server.
- **Two new Edge Functions**:
  - `supabase/functions/translate-document-page/index.ts`: requires a valid Supabase user JWT (`auth.getUser`), calls Gemini 2.5 Pro (`VERTEX_AI_API_KEY`) with `responseMimeType: application/json`, temperature `0.1`, handles legacy Zawgyi by requesting Unicode Burmese output, retries 2× on 429/5xx, and never logs document text.
  - `supabase/functions/translate-document-summary/index.ts`: requires a valid Supabase user JWT, calls Gemini 2.5 Pro to produce `{ title, from, what_it_is, main_points[], what_it_means, actions_deadlines, check_with_official }` strictly from facts in the document (no outside interpretation; `"None stated in the document."` when none exist).
- **4-at-a-time processing & page ordering** (`my-interpreter/src/document/pageOrder.ts`):
  - Browser translates 4 pages concurrently, shows `"Page X of Y…"` progress, and marks any page that still fails as `"Page N could not be read"` while finishing the rest.
  - Re-orders pages by `printed_page_number`, fills missing numbers in upload order, and notes in the output when pages were re-ordered.
- **On-screen view + Word download** (`my-interpreter/src/document/buildDocx.ts`):
  - Builds `<title> - ENGLISH.docx` in the browser with `docx` (Page 1 orange disclaimer, summary, main points, page/item count; then per-page 3-column table `# | Burmese | English` with bold headings and `Noto Sans Myanmar` font including `cs` and `eastAsia`).
  - Also displays the summary and full Burmese/English table on screen for phone users.

## Tests & numbers
- **Unit tests (`npm test` in `my-interpreter`)**: **3 test files, 10 tests passed** (0 failed):
  - `pageOrder.test.ts`: 4 tests (out-of-order sorting, missing numbers, multiple missing numbers, duplicate printed page numbers).
  - `buildDocx.test.ts`: 2 tests (valid `.docx` zip with Burmese text, `Noto Sans Myanmar` font, 3 table columns, orange disclaimer, filename sanitization).
  - `jwtRejection.test.ts`: 4 tests (missing and invalid JWT rejected with HTTP `401` on both `translate-document-page` and `translate-document-summary`).
- **Real 16-page PDF run** (`/root/ops/fixtures/burmese-scan-16p-trade-fair.pdf` against locally served edge functions with `VERTEX_AI_API_KEY`):
  - Unauthenticated HTTP calls to both functions returned **401**.
  - **16/16 pages** translated in **79.6 s** (4 concurrent workers).
  - Out-of-order scans re-ordered to printed pages **1–16** (`missingFilled: [1]`).
  - **424 items** extracted vs **424 expected** in `burmese-scan-16p-expected.json` — **exact match on all 16 pages** (p1: 21, p2: 29, p3: 26, p4: 21, p5: 26, p6: 27, p7: 29, p8: 29, p9: 30, p10: 30, p11: 27, p12: 28, p13: 28, p14: 23, p15: 23, p16: 27).
  - Summary generated in **9.4 s** (`"actions_deadlines": "None stated in the document."`, no invented interpretation).
  - Word document saved to `/root/ops/fixtures/task01-output.docx` (**38,435 bytes**).
- **Frontend build (`npm run build` in `my-interpreter`)**: passed (`tsc -b && vite build`, 2214 modules).
- **Playwright screenshots**: saved `handoff/reports/task01-desktop.png` (1280×900) and `handoff/reports/task01-mobile.png` (390×844).

## What is left
- Review branch `feature/document-translation`, merge when ready, and deploy the two new edge functions (`translate-document-page`, `translate-document-summary`) + updated frontend.
