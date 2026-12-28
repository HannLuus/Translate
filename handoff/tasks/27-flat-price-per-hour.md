# Task 27: one price, US$5 per meeting hour, with a volume discount (replaces the four hour packs)

Written by Claude, 28 Dec 2026. Lucas approved the price AND the discount steps. The old packs (US$3 / 13 / 24 / 55, 12,000 / 50,000 / 90,000 / 200,000 Ks) and the "launch offer" disappear everywhere. There are no rows in the live `hour_grants` table, so no customer holds an old pack.

## The price rule (the only source of truth)
Per ORDER, whole hours only, minimum 1, maximum 500:
| Hours in the order | US$ per hour | Ks per hour |
|---|---|---|
| hour 1 to 50 | 5.00 | 25,000 |
| hour 51 to 100 | 4.50 | 22,500 |
| hour 101 and up | 4.00 | 20,000 |
The lower price counts ONLY for the extra hours, never for the whole order. Must-match results:
| Hours | US$ | Ks |
|---|---|---|
| 1 | 5 | 25,000 |
| 20 | 100 | 500,000 |
| 50 | 250 | 1,250,000 |
| 51 | 254.50 | 1,272,500 |
| 100 | 475 | 2,375,000 |
| 101 | 479 | 2,395,000 |
| 200 | 875 | 4,375,000 |
| 500 | 2,075 | 10,375,000 |
ZAR = US$ total x ZAR_PER_USD, rounded as today. More than 500 hours: "Contact us" with the existing contact link.
Unchanged: free 30-minute trial, 12 months validity, 2 plan minutes per document page, how minutes are deducted, the unique kyat amount, reference code, payment checks.

## Files you MAY change
`my-interpreter/src/lib/pricing.ts`, `priceExamples.ts`, `components/BookingPanel.tsx`, `PurchasesPanel.tsx`, `OwnerDashboard.tsx`, `landing/PricingSection.tsx`, `PriceExamples.tsx`, `LandingPage.tsx`, pricing page, `services/productApi.ts`, `i18n/en.ts` + `my.ts`, `App.css` (pricing/booking parts), their tests; `supabase/functions/_shared/bookingPricing.ts`, `activateGrant.ts`, `notify.ts` (receipt text only), `booking-myanmar`, `booking-confirm`, `booking-pending`, `payfast-initiate`, `paypal-create`, `telegram-payment-callback` and their tests. Nothing else. No database migration should be needed; if you think one is, stop and write why in the report.

## Build
1. **One function** `priceForHours(hours)` giving usd, kyat, list price (hours x normal price) and saving. Same rule in the frontend and `_shared/bookingPricing.ts`; one test compares both copies for every hour 1 to 500. Calculate in whole cents, no floating-point errors.
2. **Server decides the price.** The app sends `{ hours: N }`. The server refuses anything that is not a whole number 1 to 500 (0, -5, 1.5, "20abc", 501, null, missing) with status 400 and a plain message. It NEVER takes an amount from the browser. Store `pack_id = 'flat_<N>'`, `hours_purchased = N`, `amount_value` = the charged price, `list_amount_value` = N x normal price in the same currency, `launch_offer_applied = false`. An old `pack_id` (`1h`, `5h`, `10h`, `25h`) can no longer be bought: status 400, "Prices have changed. Please refresh the page."
3. **Everything that reads a grant** (activation, receipt, owner list, Telegram, purchases) works from `hours_purchased`, with the label "20 hours". Hours added must equal hours bought. PayPal and PayFast amount checks must still compare with `amount_value`.
4. **Buying screen:** a number field with minus/plus, quick buttons 1, 5, 20, 50, 100, start value 5. Under it, live: total, price per hour, and "You save US$25" only when there is a saving. Show US$ or Ks by the account's region as now. Clear message for a wrong number; the pay button is off then. Works with keyboard and at 360 px.
5. **Public pricing page and landing:** "US$5 per meeting hour" (25,000 Ks) as the large price, the three steps in a small table with the sentence "The lower price counts for the extra hours", and the same hour calculator. No crossed-out prices, no "launch offer", no "Popular", no "Best value".
6. **"What will it cost?"** examples and FAQ: ONE price column at the normal price, calculated from the constants. Remove every "1-hour pack" and "25-hour pack" wording.
7. **Receipt and purchases:** if `list_amount_value > amount_value`, say "Volume discount: US$25". Never "Launch offer".
8. Delete the code that is no longer used (HOUR_PACKS, LAUNCH_OFFER_ACTIVE, list/launch prices). `git grep` for these and for the old prices must find nothing outside handoff/, old migrations and tests that prove refusal.
9. Burmese for every changed line in `my.ts`, marked `// REVIEW: Thuzar (task 27)`, and a list English | Burmese in the report.

## Tests (PASS/FAIL with real output in the report)
1. Clean build (delete tsbuildinfo first), full `npx vitest run`, `deno check` and `deno test` for the changed functions. Say which tests failed BEFORE your change.
2. The must-match table above, in both copies; every refused input in part 2, on all three order functions (Myanmar, PayFast, PayPal).
3. A test per payment way: order 100 hours, stored row = 100 hours and 475 US$ (or 2,375,000 Ks plus the unique amount, or the ZAR value), activation gives 360,000 seconds, a payment that is too small is refused.
4. Playwright with stand-ins at 360, 820 and 1280, EN and MY: pricing page, landing, buying screen with 5, 100 and a wrong number. No sideways scroll, no console errors. Screenshots in `handoff/reports/screenshots/task27-*`.
Never call real PayPal, PayFast, Gemini, Recall or Telegram. Never touch the live server or database.

Report: `handoff/reports/27-flat-price-per-hour.md-REPORT.md`. Commit + push the BRANCH `feature/document-translation` (never main), stop.
