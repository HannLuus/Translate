# Translate (Burmese ↔ English interpreter) — handoff for Antigravity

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
