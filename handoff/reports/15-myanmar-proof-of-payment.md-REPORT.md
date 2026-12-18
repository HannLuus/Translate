# Task 15 Report — Myanmar payments: proof of payment required, bank transfer added, "pay 24 hours ahead"

Done by Antigravity on branch `feature/document-translation` (18 Dec 2026).

## What works
1. **Proof of payment is now required:**
   - The Submit ("I have paid") button in `BookingPanel.tsx` stays disabled until a valid screenshot/slip (`jpg`, `png`, `heic`/`heif`, `pdf`, `webp`, `gif`, up to 10 MB) is attached.
   - The label is `"Screenshot of your payment (required)"` with the hint `"the screen that shows Successful, the amount and the date"`, and the file picker accepts `image/*,.heic,.heif,.pdf,application/pdf` so phones allow both camera and gallery.
   - `booking-myanmar` (`notify_paid`) requires `proof_path` (returns 400 if missing) and saves `proof_submitted_at`.
   - `sendPendingMyanmarTelegram` in `_shared/notify.ts` downloads the proof from the private `payment-proofs` bucket and sends it to Lucas on Telegram via `sendPhoto` (or `sendDocument` for PDFs) with the amount, reference code, and customer email as the caption, plus Approve / Reject buttons (`telegram-payment-callback` also supports `editMessageCaption` for photo messages).
2. **Three ways to pay (tabs):**
   - **KBZPay**, **WavePay**, and **Bank transfer** tabs in `BookingPanel.tsx`.
   - KBZPay and WavePay show their QR image (`VITE_PAYMENT_QR_KBZPAY_URL`, `VITE_PAYMENT_QR_WAVEPAY_URL`) plus account name and phone number text (`VITE_PAYMENT_KBZPAY_TEXT`, `VITE_PAYMENT_WAVEPAY_TEXT`) with Copy buttons.
   - Bank transfer parses `VITE_PAYMENT_BANK_TEXT` (multi-line: bank name, account name, account number) with a Copy button on each line.
   - Unconfigured tabs are hidden; if none are configured, the panel shows `"Payment details coming soon, please contact us"` with the contact link.
   - Customers are asked to put the reference code in their transfer note if their app allows it (with a Copy button on the reference code).
3. **Plain 24-hour notice:**
   - Shown above the hour packs for Myanmar accounts and again after submitting (`"We check every payment by hand. Your hours are added within 24 hours, usually much sooner. Please pay at least one day before your meeting. You get an email as soon as your hours are added."`).
   - Removed the old `"This exact amount matches your transfer automatically"` text.
4. **Status visible after reload:**
   - Both the top balance strip (`App.tsx`) and `BookingPanel.tsx` read the latest `myanmar_qr` `hour_grants` row on load/reload and display `"Payment received, being checked (sent X ago)"` while pending with proof, or `"Payment not found, please contact us"` if rejected.
5. **Bilingual Approve / Reject emails (`_shared/notify.ts`):**
   - `sendReceiptEmail` (Approve) sends English + Burmese with `"Your <N> hours are added. Valid until <date>. Open the app: <link>"`.
   - `sendRejectionEmail` (Reject) sends English + Burmese with `"We could not match your payment of <amount> (ref <code>). Please reply to this email or contact us with the transaction ID."`.
6. **12-hour Telegram reminder for Lucas:**
   - `checkAndSend12hPaymentReminders()` in `_shared/notify.ts` checks for `myanmar_qr` `pending` grants with `proof_path` set, `reminder_12h_sent_at` null, and `proof_submitted_at` (or `created_at`) older than 12 hours, sends one Telegram reminder with Approve / Reject buttons, and sets `reminder_12h_sent_at`.
   - Called non-blockingly inside `booking-myanmar/` and `mm-payment-notify/`.
7. **Storage & 90-day cleanup (`supabase/migrations/20261218120000_myanmar_proof_required.sql`):**
   - Expands `payment-proofs` bucket limit to 10 MB (`10485760`) and adds `image/heic`, `image/heif`, `application/pdf`.
   - Updates `cleanup_old_payment_proofs()` to delete proofs 90 days after approval (`activated_at < now() - interval '90 days'`).
8. **i18n & Help/FAQ:**
   - Added English and Burmese strings (`// REVIEW: Thuzar (task 15)`) in `i18n/en.ts` and `i18n/my.ts`, plus FAQ 11 `"How do I pay in Myanmar?"` in `LandingPage.tsx`.

## What was tested (real numbers)
- **Vitest (`cd my-interpreter && npm test -- --run`):** 15/15 test files passed, **80/80 tests passed** (including 5 new tests in `src/__tests__/myanmarProofPayment.test.ts` covering file validation, tab hiding, reload status derivation, disabled submit without proof, 24h notice, and FAQ 11).
- **Deno (`deno test --allow-env --allow-net supabase/functions/_shared/notify_test.ts`):** **4/4 tests passed** (stand-in Resend and Telegram `fetch` mocks for Approve email, Reject email, Telegram photo with caption + Approve/Reject buttons, and 12-hour reminder).
- **Clean build (`rm -rf node_modules/.tmp && npm run build`):** Passed (`tsc -b && vite build`, 2252 modules transformed, 0 errors).
- **Playwright screenshots (desktop `1280x800` & phone `390x844`):**
  - `handoff/reports/screenshots/task15-kbzpay-1280.png`, `task15-kbzpay-390.png`
  - `handoff/reports/screenshots/task15-wavepay-1280.png`, `task15-wavepay-390.png`
  - `handoff/reports/screenshots/task15-bank-1280.png`, `task15-bank-390.png`

## What is left (for Claude / Lucas)
- Apply migration `supabase/migrations/20261218120000_myanmar_proof_required.sql` and deploy updated edge functions (`booking-myanmar`, `mm-payment-notify`, `telegram-payment-callback`).
- Set the new frontend build env vars (`VITE_PAYMENT_KBZPAY_TEXT`, `VITE_PAYMENT_WAVEPAY_TEXT`, `VITE_PAYMENT_BANK_TEXT`, and optionally `VITE_SUPPORT_TELEGRAM_URL`) before building for production.
- Thuzar to review the Burmese copy marked `// REVIEW: Thuzar (task 15)` in `my-interpreter/src/i18n/my.ts`.
