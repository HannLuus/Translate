# Task 24 — What will it cost?

**Branch:** `feature/document-translation`  
**Status:** Built and tested. Ready for Claude review. Not deployed. Real Gemini was not called.

## What works

Customers can now see the cost in plan minutes, US$, and Kyat before they buy or start.

On `/pricing`, after the hour packs, there is a new **What will it cost?** section:

- A calculator with three tabs: **Document** (pages), **Recorded meeting** (hours + minutes), **Live meeting** (hours + minutes).
- A table of examples, all computed from the same pack prices and `DOC_MINUTES_PER_PAGE = 2`.
- Plain answers: what one page is, blank pages, failed pages, 12-month expiry, and minimums.

The landing FAQ now has three short cost questions, each with a link to the pricing calculator.

In the app, before **Translate document** or **Start processing** on a recording, one line shows the plan minutes and the minutes left. If the job needs more minutes than the balance, the line says so, **Buy hours** is offered, and Start does not run. There is no extra confirm dialog.

Document Gemini calls now write one `usage_events` row each (`provider: gemini`, `op: generate`) with input / output / thinking token counts when the response includes them. Translation behaviour is unchanged.

Burmese UI lines are in `my.ts` and marked `// REVIEW: Thuzar (task 24)`.

## Exact numbers the page shows

Launch packs: 1 hour = US$3 / 12,000 Ks. 25 hours = US$55 / 200,000 Ks. Price per minute = pack price ÷ pack minutes, rounded up to the next cent and the next 10 Ks.

| Example | Plan minutes | 1-hour pack | 25-hour pack |
|---|---|---|---|
| 1 page (one A4 page, about 30 lines) | 2 | US$0.10 / 400 Ks | US$0.08 / 270 Ks |
| 5 pages | 10 | US$0.50 / 2,000 Ks | US$0.37 / 1,340 Ks |
| 20 pages | 40 | US$2 / 8,000 Ks | US$1.47 / 5,340 Ks |
| 100 pages | 200 | US$10 / 40,000 Ks | US$7.34 / 26,670 Ks |
| 30-minute recording | 30 | US$1.50 / 6,000 Ks | US$1.10 / 4,000 Ks |
| 1-hour recording | 60 | US$3 / 12,000 Ks | US$2.20 / 8,000 Ks |
| 1-hour live meeting | 60 | US$3 / 12,000 Ks | US$2.20 / 8,000 Ks |
| Free company trial (30 min = 15 pages, or a 30-minute meeting) | 30 | US$1.50 / 6,000 Ks | US$1.10 / 4,000 Ks |

Calculator check used in Playwright: 5 pages → **10 minutes**, **US$0.50 / 2,000 Ks** on the 1-hour pack, **US$0.37 / 1,340 Ks** on the 25-hour pack. 1 hour 12 minutes → **72 minutes**.

Landing FAQ: 5 pages = 10 minutes ≈ **US$0.50 / 2,000 Ks** on the 1-hour pack. A 1-hour recording or live meeting ≈ **US$3 / 12,000 Ks** on the 1-hour pack, or **US$2.20 / 8,000 Ks** on the 25-hour pack.

## Real rules from the code (and where they differ from the decisions)

Rates were not changed.

- **Document:** each successful page charges `DOC_SECONDS_PER_PAGE` (default **120 seconds** = 2 minutes). Each PDF page is one page. Each photo or scan is one page. Line count does not change the price.
- **Blank page:** yes, it costs. Every PDF page is rendered and sent, including a blank page. If Gemini returns a result, the page is charged.
- **Failed page:** **not charged.** The charge runs only after Gemini returns a usable page. Tell Claude: a failed page is not billed. The English summary at the end is also not charged extra minutes.
- **Live / uploaded audio (screen share, mic, file):** billed by the audio seconds actually processed. Meeting pieces subtract **5 seconds** of overlap, so one clock hour is close to 60 plan minutes, not always exact.
- **Meeting bot:** wall-clock while the bot is in the call, charged 60 seconds each minute, **minimum 1 minute**.
- **Your own voice:** free while the meeting channel was charged in the last 3 minutes; otherwise charged like other audio.
- **Owner account:** not charged.
- **Hours expire:** purchased hours last **12 months**.
- **Minimum:** no minimum buy beyond one pack. Start is allowed by the server when any balance remains (`> 0`). If a page still ran with less than 2 minutes left, the charge would take only the seconds left (balance does not go below zero) and the translation would still be returned. The new app line now stops Start when the shown cost is more than the minutes left.
- **Trial:** 30 free minutes for a verified company = 15 document pages, or 30 minutes of meeting.

## What was tested

- **Build:** `rm -rf node_modules/.tmp && npm run build` passed. **2,274** modules. **0** errors.
- **Vitest:** `npx vitest run` → **26 files, 143 tests, 0 failed**. New file `priceExamples.test.ts` covers 1 / 5 / 100 pages, round-up, 1-hour vs 25-hour pack, the trial example, and the not-enough-minutes line. New file `documentUsage.test.ts` uses a stand-in Gemini reply and checks one usage row with **1,200 / 340 / 80** tokens.
- **deno check:** `translate-document-page`, `translate-document-summary`, `documentGemini.ts` — passed.
- **deno test:** `documentGemini_test.ts` → **1 passed, 0 failed**. Stand-in tokens **900 / 120 / 40**.
- **Playwright:** Chromium, `/pricing`, `setDefaultTimeout(15000)`, `setDefaultNavigationTimeout(30000)`, `timeout 600`. Preview on `127.0.0.1:4184`, then stopped.
  - **820:** calculator, all 8 example rows, and the 5 plain answers matched the numbers above.
  - **360:** same checks passed. The examples stack as cards so the prices stay readable.

## Screenshots

In `handoff/reports/screenshots/`:

- `task24-pricing-820.png` / `task24-pricing-360.png` — full `/pricing` page
- `task24-cost-820.png` / `task24-cost-360.png` — What will it cost? section

## What is left

Claude to review and deploy from `feature/document-translation`. Thuzar still needs to review the new Burmese lines. After deploy, the usage rows will let Claude measure the real Gemini cost per document page.
