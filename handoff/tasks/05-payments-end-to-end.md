# Task 05 — Payments end to end: hour packs, PayPal, PayFast, Myanmar QR, receipts

Written by Claude, 15 Dec 2026. Needs 02 (server billing). Read `handoff/LAUNCH-PLAN.md` (gap #3).

## State today
Code exists (`booking-myanmar`, `booking-confirm`, `booking-pending`, `payfast-initiate`, `payfast-notify`,
`paypal-create`, `paypal-capture`, `_shared/activateGrant.ts`, `BookingPanel.tsx`) but has NEVER run: no keys
in the translate stack, QR images not set, one fixed hourly price, no packs. Claude will put the keys in
(PayPal client id/secret and PayFast merchant id/key/passphrase already exist in the VPS secrets file) — you
read them via `Deno.env.get(...)` only. Build and test against **sandbox** (`PAYPAL_ENV=sandbox`,
`PAYFAST_SANDBOX=true`); Claude switches to live.

## Files you MAY change / add
- The 7 payment functions above + `_shared/activateGrant.ts` + `_shared/bookingPricing.ts`
- `BookingPanel.tsx`, `OwnerConfirmPanel.tsx`, `services/productApi.ts`, NEW `src/lib/pricing.ts`
  (a copy of the pack table; add a test that both copies match)
- NEW migration `supabase/migrations/20261215140000_packs_payments.sql`
- NEW `supabase/functions/_shared/notify.ts` (Telegram + email)

## Build this
1. **Packs, one source of truth** in `_shared/bookingPricing.ts`:
   `LAUNCH_OFFER_ACTIVE = true` and packs with list + launch price:
   `[{id:'h1',hours:1,list_usd:3.90,list_mmk:16000,usd:3,mmk:12000},{id:'h5',hours:5,list_usd:16.90,list_mmk:65000,usd:13,mmk:50000},{id:'h10',hours:10,list_usd:31,list_mmk:117000,usd:24,mmk:90000},{id:'h25',hours:25,list_usd:71.50,list_mmk:260000,usd:55,mmk:200000}]`
   — charge `usd`/`mmk` while the offer is active, else `list_usd`/`list_mmk`. Receipts show "Launch offer" + the % calculated from list vs paid price.
   validity 365 days. The client sends only `pack_id`; the SERVER decides price and hours (never trust a price
   from the browser). Remove the free "hours" number input.
2. **PayPal (international)**: Orders v2 create → approve → capture. Capture verifies amount + currency +
   `custom_id = grant_id` server-side, then activates via `activateGrant`. Idempotent (capturing twice never
   adds hours twice — unique `external_ref`). Add a PayPal **webhook** handler (`paypal-webhook`, verify signature
   with `PAYPAL_WEBHOOK_ID_TRANSLATE`) for `PAYMENT.CAPTURE.COMPLETED` in case the user closes the tab before
   returning. Handle cancel return.
3. **PayFast (South Africa, ZAR)**: price in ZAR = USD × `ZAR_PER_USD` env (default 18.5), rounded to R1.
   `payfast-notify` must do PayFast's 4 checks: signature with passphrase, source IP / valid-host check,
   amount match, server-to-server validate call. Idempotent.
4. **Myanmar KBZPay / WavePay**: show the QR image (env `VITE_PAYMENT_QR_KBZPAY_URL`/`WAVEPAY_URL`; Claude
   supplies the images from Lucas) + amount in Ks + a reference code (`MM-` + 6 chars). User taps
   "I have paid" and may upload a screenshot of the transfer (store in a private Supabase storage bucket
   `payment-proofs`, owner-only read, auto-delete after 90 days). Grant stays `pending`.
   → `notify.ts` sends Lucas a Telegram message (env `TELEGRAM_BOT_TOKEN`, `OWNER_TELEGRAM_CHAT_ID`):
   "💰 Meeting Assistant: <email> paid 50,000 Ks for 5 h (ref MM-4K2P9Q). Confirm in the owner panel."
   Owner panel lists pending with the screenshot, buttons Confirm / Reject (reject asks for a reason, emails it).
5. **Receipts**: after any activation, email the user (Resend, from `no-reply@lucas-dev-server.tech`, env
   `RESEND_API_KEY`): pack, amount, method, hours added, new balance, expiry date, refund line.
6. **Account → "Purchases"** view: list of the user's grants (date, pack, amount, method, status, hours left,
   expiry) and their usage (`usage_charges` from task 02, last 30 days, minutes per day).
7. Money is never logged in plain text with card data (we never see card data anyway); log ids only.

## Test (sandbox, real numbers in the report)
- PayPal sandbox buyer: buy h5 → balance +5 h exactly once (capture twice + webhook → still +5 h).
- PayFast sandbox: buy h1 → ITN arrives → +1 h. Tampered amount ITN → rejected.
- Myanmar: pending → Telegram text printed in a dry-run mode (`NOTIFY_DRY_RUN=true`) → owner confirm → +h.
- Price tampering: send a fake price from the browser → server ignores it.
- Build + all tests green. Screenshots of booking panel (3 methods), owner panel, purchases view.

## Report
`handoff/reports/05-payments-end-to-end.md-REPORT.md` + "Claude deploy notes": every env var needed, webhook
URLs to register in PayPal/PayFast, migration. Commit + push branch. STOP.
