# 2026-12-25 — `pdfjs-dist` Security Upgrade (`GHSA-hq66-cqwq-w95j`)

## Summary
- **Branch:** `feature/document-translation`
- **Advisory:** `GHSA-hq66-cqwq-w95j` (arbitrary JavaScript execution when opening a malicious PDF in `pdfjs-dist >=5.6.83 <6.2.108`)
- **Version chosen:** `pdfjs-dist@^6.2.108` (resolved to `6.2.108` in `my-interpreter/package-lock.json`) — the exact minimum patched release.

## Review of Changes
1. **`my-interpreter/package.json` & `my-interpreter/package-lock.json`**: Bumped `pdfjs-dist` from `^5.6.205` to `^6.2.108` (`6.2.108` locked).
2. **`my-interpreter/src/document/imagePrep.ts`**:
   - Added `PDFJS_WASM_URL = ${import.meta.env.BASE_URL}pdfjs-wasm/` and `openPdfDocument(data)` passing `wasmUrl: PDFJS_WASM_URL` so PDF.js 6 can load its WASM decoders (`quickjs-eval.wasm`, `openjpeg.wasm`, `jbig2.wasm`, `qcms_bg.wasm`).
   - Switched cleanup from `pdf.destroy()` to `loadingTask.destroy()` in `countDocumentPages` and `prepareDocumentPages`.
3. **`my-interpreter/vite.config.ts`**:
   - Added `pdfjsWasmAssets()` Vite plugin to serve `node_modules/pdfjs-dist/wasm/*` at `/pdfjs-wasm/` in dev/preview and emit `pdfjs-wasm/*` into `dist/` on production build, with path-traversal protection (`name !== raw.replace(/^\//, '')`).
   - Added `wasm` to Workbox `globPatterns` so the PWA precache includes the WASM decoders.

## Verification & Real Results
- **`npm install` (in `my-interpreter/`):** Passed (`up to date, audited 523 packages`). `npm audit` reports 0 `pdfjs-dist` advisories.
- **Typecheck (`npx tsc -b`):** Passed with 0 errors.
- **Unit tests (`npm test` / `vitest run`):** Passed — **28 test files passed, 158 tests passed**.
- **Production build (`npm run build`):** Passed (`tsc -b && vite build` built 2280 modules; emitted `dist/pdfjs-wasm/*` including `quickjs-eval.wasm`, `openjpeg.wasm`, `jbig2.wasm`, `qcms_bg.wasm`; PWA precached 32 entries / 3607.96 KiB).
- **Headless Chromium browser tests (Playwright):**
  - Against `vite dev` exercising `countDocumentPages` and `prepareDocumentPages` from `src/document/imagePrep.ts`:
    - **Multi-page PDF (3 pages):** `count = 3`, `renderedCount = 3` (each `1407x1990` JPEG, non-white pixel samples: `1580`, `1718`, `1660`).
    - **Scanned (image) PDF (1 page raster JPEG, no text):** `count = 1`, `renderedCount = 1` (`1407x1990` JPEG, `229656` base64 chars, `99745` non-white samples).
    - **Myanmar-text PDF (1 page with `Noto Sans Myanmar`):** `count = 1`, `renderedCount = 1` (`1407x1990` JPEG, `111896` base64 chars, `13864` non-white samples).
    - **Console errors / failed network requests:** `0` console errors, `0` failed requests.
  - Against `vite preview` (production `dist/`):
    - App loaded cleanly with `0` console/page errors.
    - `/pdfjs-wasm/quickjs-eval.wasm`, `/pdfjs-wasm/openjpeg.wasm`, `/pdfjs-wasm/jbig2.wasm`, `/pdfjs-wasm/qcms_bg.wasm` all returned HTTP `200` with `Content-Type: application/wasm`.
- **Not tested:** End-to-end authenticated document translation upload to the live Supabase edge function (not part of this local/security task; live services were untouched).

## Files Committed
- `my-interpreter/package.json`
- `my-interpreter/package-lock.json`
- `my-interpreter/src/document/imagePrep.ts`
- `my-interpreter/vite.config.ts`
- `handoff/reports/2026-12-25-pdfjs-security.md`
