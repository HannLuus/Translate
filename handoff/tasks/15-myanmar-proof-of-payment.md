# Task 15 — Myanmar payments: proof of payment required, bank transfer added, "pay 24 hours ahead"

Written by Claude, 18 Dec 2026. Lucas's decision: *"The best will be to have a 24-hour in advance payment so
that we can verify it ... a customer sends us the proof of payment. I know this is an ancient way of doing things,
but this is what we have available in Myanmar until we have an API."*

The flow already exists (`BookingPanel.tsx`, `booking-myanmar`, `mm-payment-notify`, `telegram-payment-callback`):
an exact amount plus a reference code, an optional screenshot, and Lucas approves on Telegram. Change it as below.
Read those files first and reuse them. Don't rebuild.

## Changes
1. **Proof is REQUIRED.** The "Transfer screenshot" upload is no longer optional: the Submit button stays disabled
   until a picture (jpg/png/heic/pdf, up to 10 MB) is attached. The label becomes "Screenshot of your payment
   (required)", with the hint "the screen that shows Successful, the amount and the date". Phones: allow camera or gallery.
   The Telegram message to Lucas shows the screenshot itself (send it as a photo, with the amount, reference and
   customer email as the caption), plus the Approve / Reject buttons.
2. **Three ways to pay**, as tabs: **KBZPay**, **WavePay**, **Bank transfer**.
   - KBZPay/WavePay: the existing QR images (`VITE_PAYMENT_QR_*`), plus account name and phone number as text
     (new `VITE_PAYMENT_KBZPAY_TEXT`, `VITE_PAYMENT_WAVEPAY_TEXT`).
   - Bank transfer: bank name, account name and account number, each with a Copy button, from
     `VITE_PAYMENT_BANK_TEXT` (multi-line, e.g. "KBZ Bank\nTin Thuzar Kyaw\n1234…"). Hide a tab whose details are
     not configured. If none is configured, show "Payment details coming soon, please contact us" with the Telegram/contact link.
   - Ask the customer to put the **reference code** in the transfer note when the app allows it.
3. **The 24-hour message, said plainly before they pay** (above the packs when Myanmar is chosen, and again after
   submitting): "We check every payment by hand. Your hours are added within 24 hours, usually much sooner.
   **Please pay at least one day before your meeting.** You get an email as soon as your hours are added."
   Remove the old line "This exact amount matches your transfer automatically" (it isn't automatic now).
4. **Status the customer can see:** after submitting, the balance strip and the booking panel show
   "Payment received, being checked (sent 3 h ago)" until it's approved or rejected. Keep it after a reload
   (read it from the existing grant/order row).
5. **Emails to the customer** (via `_shared/notify.ts`; skip any that already exist):
   - on Approve: "Your 5 hours are added. Valid until <date>. Open the app: <link>";
   - on Reject: "We could not match your payment of <amount> (ref <code>). Please reply to this email or contact us
     with the transaction ID", plus the app shows "Payment not found, please contact us".
   - both in English and Burmese.
6. **Reminder for Lucas:** if a submitted payment has waited 12 hours without Approve/Reject, send one Telegram
   reminder (a check inside an existing function's call path, or a SQL function Claude can schedule; say which).
7. Storage: screenshots go in the existing proof bucket, private, readable only by the owner and the service role.
   They are deleted 90 days after approval.
8. i18n en + my (`// REVIEW: Thuzar (task 15)`); help/FAQ entry "How do I pay in Myanmar?" with the same 3 steps.

## Tests
vitest (submit disabled without proof; tabs hide when not configured; status text after reload) and deno tests
for approve/reject emails and the 12-hour reminder (stand-in Telegram and Resend). Clean `npm run build`
(`rm -rf node_modules/.tmp` first). Phone + desktop screenshots of the three tabs and the "being checked" state.
Follow the README no-hang rules.

## Files you MAY change (this task only)
`BookingPanel.tsx`, `App.tsx` (balance strip text only), `booking-myanmar/`, `mm-payment-notify/`,
`telegram-payment-callback/`, `_shared/notify.ts`, the help pages, `i18n/en.ts`, `i18n/my.ts`, plus new files and a new migration.

## Never
Push to main, touch the live server or DB, or put real account numbers in code. They come from env (Claude sets them).
