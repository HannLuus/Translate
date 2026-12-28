# Task 27 Report — One price, US$5 per meeting hour, with volume discount

**Status:** PASS  
**Branch:** `feature/document-translation`  
**No database migration needed.**

## What works
1. **Single pricing rule (`priceForHours(hours)` in whole cents):**
   - Whole hours only, minimum `1`, maximum `500`.
   - Hours `1–50`: **US$5.00/h** (`25,000 Ks/h`)
   - Hours `51–100`: **US$4.50/h** (`22,500 Ks/h`) — applies only to the extra hours
   - Hours `101–500`: **US$4.00/h** (`20,000 Ks/h`) — applies only to the extra hours
   - Both `my-interpreter/src/lib/pricing.ts` and `supabase/functions/_shared/bookingPricing.ts` implement the exact same rule and match for every hour from `1` to `500`.
   - Old `HOUR_PACKS`, `LAUNCH_OFFER_ACTIVE`, crossed-out list/launch prices, "Launch offer", "Popular", and "Best value" badges are removed.
2. **Server decides the price:**
   - The app sends `{ hours: N }` to `booking-myanmar`, `payfast-initiate`, and `paypal-create`.
   - Invalid inputs (`0`, `-5`, `1.5`, `"20abc"`, `501`, `null`, missing) are rejected with status `400` and a plain message.
   - Legacy `pack_id` values (`1h`, `5h`, `10h`, `25h`) are rejected with status `400` and `"Prices have changed. Please refresh the page."`.
   - Stored `hour_grants` rows use `pack_id = 'flat_<N>'`, `hours_purchased = N`, `amount_value` = charged amount, `list_amount_value` = `N × normal price` in the same currency, `launch_offer_applied = false`.
3. **Grants, receipts, and purchases:**
   - Activation (`activateGrant.ts`), receipt email (`notify.ts`), rejection emails (`booking-confirm`, `telegram-payment-callback`), and `PurchasesPanel.tsx` all read `hours_purchased` with label e.g. `"20 hours"`.
   - When `list_amount_value > amount_value`, receipt email and Purchases panel show `"Volume discount: US$25"` (never `"Launch offer"`).
4. **Buying screen (`BookingPanel.tsx`):**
   - Number input with `−` / `+` stepper, quick buttons `1`, `5`, `20`, `50`, `100`, starting at `5`.
   - Live total, price per hour, and `"You save ..."` only when `saving > 0`.
   - Shows US$ or Ks based on the account's region; disables pay buttons on invalid numbers; shows `"Contact us"` link when `> 500`.
   - Keyboard-accessible (`ArrowUp`/`ArrowDown` on spinbutton) and fits cleanly at `360 px`.
5. **Public pricing page, landing page, and "What will it cost?" (`PricingSection.tsx`, `PriceExamples.tsx`, `LandingPage.tsx`):**
   - Shows `"US$5 per meeting hour"` (`25,000 Ks per hour`), the 3-step discount table with `"The lower price counts for the extra hours."`, and the interactive hour calculator.
   - "What will it cost?" table and FAQ now use one price column at the standard US$5 / 25,000 Ks rate with no "1-hour pack" or "25-hour pack" wording.

## Burmese strings changed in `my-interpreter/src/i18n/my.ts` (for Thuzar's review)
Every changed/added line is marked `// REVIEW: Thuzar (task 27)` in `my-interpreter/src/i18n/my.ts`:

| Key | English | Burmese |
|---|---|---|
| `pricingTitle` | Simple pricing — US$5 per meeting hour | ရိုးရှင်းသော ဈေးနှုန်း — အစည်းအဝေး ၁ နာရီ US$5 |
| `pricingLead` | Start with {minutes} free minutes for registered companies. After that, buy any whole number of hours from 1 to 500. | မှတ်ပုံတင်ထားသော ကုမ္ပဏီများအတွက် {minutes} မိနစ် အခမဲ့ စတင်သုံးနိုင်ပါတယ်။ နောက်ပိုင်း ၁ နာရီမှ ၅၀၀ နာရီအထိ လိုသလောက် ဝယ်ယူနိုင်ပါတယ်။ |
| `pricingHeroRate` | US$5 per meeting hour | အစည်းအဝေး ၁ နာရီ US$5 |
| `pricingHeroKyat` | 25,000 Ks per hour | ၁ နာရီ ၂၅,၀၀၀ ကျပ် |
| `pricingTierHeaderHours` | Hours in order | အော်ဒါ နာရီ |
| `pricingTierHeaderUsd` | US$ / hour | US$ / နာရီ |
| `pricingTierHeaderKyat` | Ks / hour | ကျပ် / နာရီ |
| `pricingTier1` | Hour 1 to 50 | ၁ မှ ၅၀ နာရီ |
| `pricingTier2` | Hour 51 to 100 | ၅၁ မှ ၁၀၀ နာရီ |
| `pricingTier3` | Hour 101 to 500 | ၁၀၁ မှ ၅၀၀ နာရီ |
| `pricingTierNote` | The lower price counts for the extra hours. | လျှော့စျေးနှုန်းသည် အပိုနာရီများအတွက်သာ တွက်ချက်ပါသည်။ |
| `pricingCalcTitle` | Calculate your order | သင့်အော်ဒါအတွက် တွက်ချက်ပါ |
| `pricingCalcHoursLabel` | Hours | နာရီ |
| `pricingCalcSave` | You save {saving} | {saving} သက်သာပါသည် |
| `pricingCalcInvalid` | Enter a whole number of hours from 1 to 500. | ၁ မှ ၅၀၀ အတွင်း နာရီအပြည့်အစုံ ထည့်ပါ။ |
| `pricingCalcOverMax` | Need more than 500 hours? | နာရီ ၅၀၀ ထက်ပိုလိုအပ်ပါသလား။ |
| `pricingCalcContact` | Contact us | ကျွန်ုပ်တို့ထံ ဆက်သွယ်ပါ |
| `priceCostLead` | ...use the standard US$5 / 25,000 Ks per hour rate. | ...ပုံမှန် ၁ နာရီ US$5 / ၂၅,၀၀၀ ကျပ်နှုန်းဖြင့် တွက်ထားပါတယ်။ |
| `priceCalcResult` | That uses {minutes} minutes of your plan — about {usd} / {ks} at the standard rate. | ဒါက သင့်အစီအစဉ်မှ {minutes} မိနစ် သုံးမည် — ပုံမှန်နှုန်းဖြင့် {usd} / {ks} ခန့်။ |
| `priceCalcResultAfter` |  at the standard rate. |  ခန့် (ပုံမှန်နှုန်း)။ |
| `priceExColPrice` | Estimated cost | ခန့်မှန်းကုန်ကျစရိတ် |
| `priceFaqMinA` | The minimum order is 1 hour... | အနည်းဆုံး ၁ နာရီ ဝယ်ယူရပါမည်... |
| `faqCostDocA` | A 5-page document uses 10 minutes of your plan — about {usd} / {ks}... | ၅ မျက်နှာ စာရွက်စာတမ်းသည် သင့်အစီအစဉ်မှ ၁၀ မိနစ် သုံးပါတယ် — {usd} / {ks} ခန့်... |
| `faqCostRecA` | A 1-hour recording uses 60 minutes of your plan — {usd} / {ks} at the standard rate... | ၁ နာရီ အသံဖိုင်သည် သင့်အစီအစဉ်မှ ၆၀ မိနစ် သုံးပါတယ် — ပုံမှန်နှုန်းဖြင့် {usd} / {ks}... |
| `faqCostLiveA` | A 1-hour live meeting uses 60 minutes of your plan — {usd} / {ks} at the standard rate... | ၁ နာရီ တိုက်ရိုက် အစည်းအဝေးသည် သင့်အစီအစဉ်မှ ၆၀ မိနစ် သုံးပါတယ် — ပုံမှန်နှုန်းဖြင့် {usd} / {ks}... |
| `buyMoreHours` | Buy hours | နာရီ ဝယ်ရန် |

## Tests & results

- **Before changes:**
  - `npx vitest run`: 32 files, 168 passed, 1 skipped (0 failed).
  - `deno check`: 0 errors.
  - `deno test --allow-env notify_test.ts guards_test.ts`: 7 passed, 0 failed.
- **After final edits:**
  - **Clean build** (`rm -f tsconfig*.tsbuildinfo && npm run build`): **PASS** (`tsc -b && vite build`, 2288 modules transformed, built in 8.39s).
  - **Vitest** (`npx vitest run`): **PASS** — `Test Files 32 passed (32)`, `Tests 169 passed | 1 skipped (170)`. Includes all 8 must-match rows (`1, 20, 50, 51, 100, 101, 200, 500`), 1..500 parity between `pricing.ts` and `_shared/bookingPricing.ts`, invalid inputs & legacy `pack_id` refusal, and `PricingSection` render check.
  - **Deno check** (all 9 changed backend files): **PASS** (0 errors).
  - **Deno test** (`bookingOrders_test.ts`, `notify_test.ts`, `guards_test.ts`): **PASS** — `11 passed | 0 failed`:
    - Refusal of `0`, `-5`, `1.5`, `"20abc"`, `501`, `null`, missing, and legacy `1h`/`5h`/`10h`/`25h` across all 3 order functions (`booking-myanmar`, `payfast-initiate`, `paypal-create`).
    - 100-hour order per payment method:
      - Myanmar: `pack_id = 'flat_100'`, `hours_purchased = 100`, `amount_value = 2,375,000 + unique offset`, `list_amount_value = 2,500,000`, activation = `360,000` seconds.
      - PayFast: `pack_id = 'flat_100'`, `hours_purchased = 100`, `amount_value = 8788` ZAR (`475 × 18.5`), activation = `360,000` seconds, too-small amount refused.
      - PayPal: `pack_id = 'flat_100'`, `hours_purchased = 100`, `amount_value = 475` USD, activation = `360,000` seconds, too-small amount refused, receipt email includes `"Volume discount: US$25"` and never `"Launch offer"`.
  - **Playwright** (with stand-in mocks, `360`, `820`, `1280` viewports, `EN` and `MY`): **PASS** (`18 checks passed`, 0 console errors, 0 page errors, 0 sideways scroll):
    - Landing page, Pricing page, Buying screen (`5`, `100`, `0`, `501`).
    - Screenshots saved in `handoff/reports/screenshots/task27-*`.

## What is left
- Claude reviews and deploys to the live server / Supabase edge functions.
- Thuzar reviews the Burmese copy marked `// REVIEW: Thuzar (task 27)` in `my-interpreter/src/i18n/my.ts`.
