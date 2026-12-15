# Task 05 Report — Payments End to End (Hour Packs, PayPal, PayFast, Myanmar QR, Receipts)

**Date:** 15 Dec 2026  
**Branch:** `feature/document-translation`  
**Status:** Complete (sandbox & unit-tested; ready for Claude review, env vars, migration & deploy)

---

## What was built (in plain English)

1. **One shared price list (4 hour packs, Launch offer, 12-month validity)**
   - Updated `supabase/functions/_shared/bookingPricing.ts` to match `my-interpreter/src/lib/pricing.ts` (`1h`, `5h`, `10h`, `25h` packs, `LAUNCH_OFFER_ACTIVE = true`, 365-day / 12-month validity, USD + Kyat list and launch prices, ZAR conversion via `ZAR_PER_USD` default `18.5` rounded to R1).
   - Added a test in `my-interpreter/src/__tests__/pricing.test.ts` that imports both files and verifies they are identical.
   - Removed the free "hours" number box from `BookingPanel.tsx`; the browser sends only `pack_id` and the server calculates all prices and hours.

2. **PayPal (international)**
   - `paypal-create`: creates a pending `hour_grants` row with server-side pack price, sets `custom_id = grant_id` on the PayPal order, supports `PAYPAL_ENV=sandbox` / `PAYPAL_SANDBOX=true`, and handles cancel URLs (`?paypal_cancel=1`).
   - `paypal-capture`: captures (or reads if already captured), verifies `COMPLETED`, currency `USD`, exact amount, and `custom_id = grant_id`, then activates idempotently via `activateHourGrant`.
   - `paypal-webhook` (new): verifies PayPal webhook signatures with `PAYPAL_WEBHOOK_ID_TRANSLATE` and handles `PAYMENT.CAPTURE.COMPLETED` if the user closes the tab before returning.

3. **PayFast (South Africa, ZAR)**
   - `payfast-initiate`: converts the pack USD price to ZAR (`USD × ZAR_PER_USD`, rounded to R1), records the grant in `ZAR`, signs with MD5 + `PAYFAST_PASSPHRASE`, and redirects to sandbox/live PayFast.
   - `payfast-notify`: enforces all 4 PayFast checks — MD5 signature with passphrase, source IP / PayFast host check, server-side amount match, and server-to-server `/eng/query/validate` check — then activates idempotently via `activateHourGrant`.

4. **Myanmar KBZPay / WavePay (unique amount + auto-match + Telegram one-tap + owner panel)**
   - **Unique amount per order (`booking-myanmar`):** adds a random 1–99 Ks tail (e.g. `50,000 → 50,037 Ks`) never reused among open pending orders in the last 48 hours, plus a `MM-XXXXXX` reference code.
   - **Screenshot upload (`payment-proofs` bucket):** optional transfer screenshot uploaded to a private Supabase Storage bucket (`payment-proofs`, owner-only read, 90-day cleanup function + `pg_cron` job).
   - **Auto-match (`mm-payment-notify`, new):** authenticated by `MM_NOTIFY_SECRET`, parses English and Burmese notification texts (including Burmese digits `၀–၉`), deduplicates retries in `payment_notifications`, auto-activates if exactly 1 open 48h order matches the unique amount, and sends Telegram `✅ Auto-confirmed ...`. Zero or 2+ matches never auto-activate and instead alert Lucas on Telegram.
   - **One-tap Telegram confirm/reject (`telegram-payment-callback`, new):** verifies `OWNER_TELEGRAM_CHAT_ID` and HMAC-signed callback tokens (`c:<grantId>:<sig>` / `r:<grantId>:<sig>`), confirms or rejects directly from Telegram.
   - **Owner panel (`OwnerConfirmPanel.tsx`, `booking-pending`, `booking-confirm`):** shows user email, pack/hours, unique Ks amount, reference code, screenshot thumbnail/link, and **Confirm** / **Reject** (with reason input, emailed to the user).
   - **Official API target:** all payment paths (PayPal, PayFast, Myanmar auto-match, Telegram, owner manual, and future `kbzpay_api` / `wavepay_api` / `mmqr_api`) call one shared `activateHourGrant` function in `_shared/activateGrant.ts`.

5. **Receipts & Purchases view**
   - `_shared/notify.ts`: sends receipt emails via Resend (`no-reply@lucas-dev-server.tech`) after activation (pack, amount paid + calculated Launch offer %, method, hours added, new balance, 12-month expiry, 14-day refund policy line) and rejection emails when rejected. Supports `NOTIFY_DRY_RUN=true`.
   - `PurchasesPanel.tsx`: accessible from the **"Purchases"** button in the account bar; lists the user's grants (date, pack, amount, launch discount, method, status, hours left, expiry) and last 30 days of `usage_charges` (minutes per day).

---

## What was tested (real numbers)

- **Unit & contract tests (`cd my-interpreter && npm test`):** **7 test files passed, 35 / 35 tests passed** in `1.07 s`:
  - `src/__tests__/pricing.test.ts` (4 tests): verifies `src/lib/pricing.ts` === `_shared/bookingPricing.ts`, pack prices, discount % calculation, and ZAR conversion (`5h` = `R241` at `18.5`).
  - `src/__tests__/payments.test.ts` (14 tests):
    - Burmese + English notification amount parser (8 sample texts including Burmese digits `၅၀,၀၃၇ ကျပ်`, `၉၀,၀၁၅`, `MMK`, `Ks`, and rejecting OTP SMS).
    - Unique-amount collision test (all 99 tails `50,001..50,099` assigned with 0 collisions, 100th falls back to `50,100`).
    - Telegram HMAC callback token signing/verification (< 64 bytes, tampered tokens rejected) & message formatting.
    - PayFast MD5 signature tampering detection & PayFast CIDR IP check.
  - Existing suites (`trial.test.ts`, `billingApi.test.ts`, `buildDocx.test.ts`, `jwtRejection.test.ts`, `pageOrder.test.ts`): all passed.
- **TypeScript & production build (`cd my-interpreter && npm run build`):** passed (`tsc -b && vite build`, 0 errors).
- **UI screenshots (headless Chromium against `vite preview`):**
  - `handoff/reports/screenshots/booking-international.png` (4 packs + Launch offer + PayPal + PayFast)
  - `handoff/reports/screenshots/booking-myanmar-qr.png` (unique `50,037 Ks`, `MM-4K2P9Q`, QR slot, proof upload, "I have paid")
  - `handoff/reports/screenshots/owner-panel.png` (pending Myanmar payment with email, proof thumbnail, Confirm/Reject)
  - `handoff/reports/screenshots/purchases-view.png` (grants list + 30-day usage per day)

*Note: Live PayPal/PayFast/Telegram/Resend API calls were not executed against production because sandbox/live secrets are stored on the VPS and not in this repo.*

---

## Claude deploy notes

1. **Apply migration:**
   - `supabase/migrations/20261215140000_packs_payments.sql`
2. **Deploy edge functions:**
   - Updated: `booking-myanmar`, `booking-pending`, `booking-confirm`, `paypal-create`, `paypal-capture`, `payfast-initiate`, `payfast-notify`
   - New: `paypal-webhook`, `telegram-payment-callback`, `mm-payment-notify`
3. **Environment variables to set on the translate Supabase stack:**
   - **PayPal:** `PAYPAL_ENV=sandbox` (switch to `live` when ready), `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_RETURN_URL`, `PAYPAL_CANCEL_URL`, `PAYPAL_WEBHOOK_ID_TRANSLATE`
   - **PayFast:** `PAYFAST_SANDBOX=true` (switch to `false` when ready), `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY`, `PAYFAST_PASSPHRASE`, `PAYFAST_RETURN_URL`, `PAYFAST_CANCEL_URL`, `PAYFAST_NOTIFY_URL`, `ZAR_PER_USD=18.5`
   - **Telegram & Myanmar auto-match:** `TELEGRAM_BOT_TOKEN`, `OWNER_TELEGRAM_CHAT_ID`, `TELEGRAM_CALLBACK_SECRET` (optional), `MM_NOTIFY_SECRET`
   - **Email (Resend):** `RESEND_API_KEY`, `RESEND_FROM_EMAIL=no-reply@lucas-dev-server.tech`
   - **Dry-run (optional for staging):** `NOTIFY_DRY_RUN=true` (remove or set `false` for live)
   - **Frontend build (`my-interpreter`):** `VITE_PAYMENT_QR_KBZPAY_URL`, `VITE_PAYMENT_QR_WAVEPAY_URL`
4. **Webhook URLs to register:**
   - **PayPal (`PAYMENT.CAPTURE.COMPLETED`):** `https://translate.lucas-dev-server.tech/functions/v1/paypal-webhook`
   - **PayFast ITN (`notify_url`):** `https://translate.lucas-dev-server.tech/functions/v1/payfast-notify`
   - **Telegram Bot Webhook:** `https://translate.lucas-dev-server.tech/functions/v1/telegram-payment-callback`
   - **Android Notification Forwarder:** `POST https://translate.lucas-dev-server.tech/functions/v1/mm-payment-notify` with header `x-mm-notify-secret: <MM_NOTIFY_SECRET>`
