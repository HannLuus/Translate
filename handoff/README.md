# Translate (Burmese ↔ English interpreter) — handoff for Antigravity

> **Four rules for every task** (full page: `/root/ops/HANDOFF-STANDARD.md`, read it first; this project's own rules win if they differ)
> 1. Find the cause before you fix. After three failed fixes, stop and report.
> 2. For every bug, write a test that fails first, then fix it, and keep the test.
> 3. Task files name exact files, exact checks and a "Review focus" (what is most likely to go wrong for a real user).
> 4. No "done" without fresh proof: every "Done when" item is PASS, FAIL or NOT TESTED, with the real result.

Phrase from Lucas: **"translate next task"**. Claude writes tasks, reviews and DEPLOYS. You build.

## Big picture
Tasks 02–07 take the app from Lucas's own tool to a public product. Read `handoff/LAUNCH-PLAN.md` before each task.

## Rules (read every time)
1. Work ONLY on branch **`feature/document-translation`**. **NEVER push to `main`** — a push to main runs CI
   (`.github/workflows/deploy-supabase.yml`) which overwrites the LIVE edge functions. Never merge into main.
2. Never touch the live server: not `/root/supabase-translate/`, not `/var/www/translate/`, no `docker` commands
   on supabasetranslate containers. Claude deploys after review.
3. Do NOT edit the existing speech/meeting code: `supabase/functions/_shared/gemini.ts`, `speech.ts`, `tts.ts`,
   `interpret/`, `response*/`, `clean-and-summarize/`, `audioCapture.ts`, `meetingRecorder.ts`. New feature =
   new files. Small, additive edits to `App.tsx` / `PlatformSelector.tsx` / `api.ts` are fine.
   **Exception:** a task file may list extra files under "Files you MAY change" — then those are allowed for that task only.
4. Never hard-code keys. Edge functions read `Deno.env.get('VERTEX_AI_API_KEY')` like the existing ones.
5. Queue: do the lowest-numbered task in `handoff/tasks/` that has no report in `handoff/reports/`.
   Report = `handoff/reports/<task file>-REPORT.md`. Commit + push the branch, then STOP.
6. Lucas is not a developer. Report in plain English: what works, what you tested (real numbers), what is left.


## ⚠ Rule: no test may hang (Claude, 15 Dec 2026 — task 08 froze 2 h 45 min on a Playwright `.click()`)
- Every Playwright script: `page.setDefaultTimeout(15000)` and `page.setDefaultNavigationTimeout(30000)` right after
  creating the page (library mode has NO click timeout by default).
- Run every check script under a hard limit: `timeout 600 node script.mjs` (10 min), and kill the preview server after.
- If a check fails or times out: fix it or write FAIL in the report — never wait on it.
- Claude's queue watchdog kills any of your scratch `node` scripts still running after 20 minutes.
