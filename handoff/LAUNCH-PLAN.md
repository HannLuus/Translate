# Myanmar Meeting Assistant — Launch Plan (from "my own tool" to "public product we advertise")

Written by Claude, 15 Dec 2026, after a full check of the code (branch `feature/document-translation`,
which is what is LIVE), the live server, the database and the website.

## Where the app stands today (facts, checked 15 Dec)

What already works (good foundation):
- Live Burmese → English meeting interpretation (Zoom/Teams tab audio + mic, phone, in person, file upload),
  ElevenLabs Scribe → Google Chirp fallback, Gemini translation, English → Burmese reply with audio.
- Meeting minutes (clean + summary + key points), read-aloud, saved meetings (text only, no audio).
- Accounts (email + password, reset link forces a new password), per-user scenario profiles + glossary.
- Hour balance in the database (`hour_grants`), booking screen: Myanmar QR (KBZPay/WavePay) + PayFast + PayPal code.
- Document translation (Burmese scan/PDF → English Word doc) — live since 14 Dec.
- Installable PWA, HTTPS, CORS fine. Live functions = repo, byte for byte.

What blocks a public launch (in order of danger):

| # | Gap | Why it matters | Who |
|---|-----|----------------|-----|
| 1 | **The paid AI endpoints are open to anyone.** `interpret`, `clean-and-summarize`, `response`, `response-audio`, `speak` do NOT check a login. The anon key is public (it is in the JS bundle). Proven 15 Dec: an unsigned call to `response` returned a translation + audio. | A stranger (or a bot) can burn the ElevenLabs/Gemini credits without paying. Once we advertise, this WILL be found. | AGY task 02 |
| 2 | **Hours are deducted by the browser, after the fact** (`consumeRecordingSeconds` in App.tsx ~667). | Anyone who edits the page records for free. The server must check balance before work and deduct itself. | AGY task 02 |
| 3 | **Payments are not wired.** No PayPal/PayFast keys in the translate functions; KBZ/Wave QR images not set in the build. 1 user in the DB (Lucas, owner). Nobody has ever paid. | No income possible. | AGY task 05 + Claude (keys) |
| 4 | **No free trial, no email check.** Sign-up auto-confirms any email. | Nobody pays $7 for a Burmese interpreter before trying it; and without email confirm a trial gets abused with fake emails. | AGY task 03 + Claude (GoTrue setting) |
| 5 | **No public face.** Logged-out visitors only see a login box. No landing page, no pricing page, no Terms / Privacy / Refund pages (PayPal and PayFast require them), no "Built by Vetro Junction" credit (B191 waits for this). | Can't advertise a login box. | AGY task 04 |
| 6 | **Stranger-proofing.** Built for Lucas: assumes you know which mode to pick, how tab audio works, that iPhone Safari can't capture tab audio. English-only UI. | First-time users fail and leave. | AGY task 06 |
| 7 | **Reliability guards were lost.** The 27 Nov safety net (Pro fails → Flash → "translation unavailable" line) and usage metering (`usage.ts`) were overwritten on 11 Dec; they sit on branch `origin/merge-live-20261211`. main ≠ live (B102). | A paying customer hits the 27 Nov outage again; we can't see cost per user. | AGY task 07 (code) + Claude (merge to main) |
| 8 | **Translate DB is not in the nightly backup** (B122). | Paying customers' balances/meetings could be lost. | Claude |
| 9 | Gemini key hard-coded in docker-compose.yml (B188). | Secret hygiene before going public. | Claude |
| 10 | Owner dashboard: no view of users, hours sold, pending Myanmar payments, cost per hour. | Lucas can't run it as a business. | AGY task 07 |

## Money check (MEASURED 27 Nov–10 Dec, 1.58 meeting-hours in usage_events)
- Gemini 2.5 Pro: 146k input + 14k output + 97k THINKING tokens → ≈ US$0.80 per meeting hour (thinking = 87 % of it).
- ElevenLabs Scribe: ≈ 3,900 credits/h → ≈ US$0.65/h (Starter). Google Chirp fallback ≈ US$0.96/h when used.
- **Real cost today ≈ US$1.50 per meeting hour.** Capping Gemini thinking (or Flash for translation) can bring it to
  ≈ US$0.90/h — must be quality-tested on a real Burmese meeting first.
- Lucas 15 Dec: the old prices (US$7.20/h) are too high for the market. New price ladder below — APPROVED by Lucas 15 Dec.

## Defaults Claude chose (Lucas can change any of these; AGY builds them as settings, not hard-coded)
- **Name on the page:** "Myanmar Meeting Assistant — by Vetro Junction" (Lucas 15 Dec). Kept in one constant (`BRAND_NAME`).
- **Address:** keep `app.translate.lucas-dev-server.tech` working, add `meetings.vetrojunction.com`
  (like limits.vetrojunction.com). Claude does DNS + Caddy.
- **Free trial:** 30 free minutes once per confirmed email (setting `TRIAL_SECONDS`).
- **Hour packs (Lucas 15 Dec, APPROVED):** list price = real price + 30 %, shown crossed out with a
  **Launch offer −23 %** that brings it to the real price. Reason (Lucas): raising a low price later looks greedy;
  a discount off a higher price looks generous, and lets us end or shrink the offer without a price "increase".
  | Pack | List (crossed out) | Launch price (what they pay) |
  |------|-------------------|------------------------------|
  | 1 h  | US$3.90 / 16,000 Ks | **US$3 / 12,000 Ks** |
  | 5 h  | US$16.90 / 65,000 Ks | **US$13 / 50,000 Ks** |
  | 10 h | US$31 / 117,000 Ks | **US$24 / 90,000 Ks** |
  | 25 h | US$71.50 / 260,000 Ks | **US$55 / 200,000 Ks** |
  The % badge is CALCULATED per pack from list vs launch price (1 h in Kyat = −25 %, the rest ≈ −23 %), never typed by hand.
  Hours valid 12 months. 30 free minutes once per confirmed email. Prices + the offer switch live in ONE file
  (`_shared/bookingPricing.ts`, `LAUNCH_OFFER_ACTIVE = true`); turning the offer off charges the list price.
  Honest: a real launch offer — no fake countdown timers, no "only 3 left".
- **Documents:** 1 page = 2 minutes off the balance (setting `DOC_SECONDS_PER_PAGE`).
- **Payments:** PayPal (international, live), PayFast (South Africa, keys exist), Myanmar KBZPay/WavePay QR with
  Lucas confirming in the owner panel + a Telegram ping to Lucas.

## Order of work
| Step | What | Who | Live impact |
|------|------|-----|-------------|
| 02 | Lock the endpoints + server-side balance | AGY → Claude review + deploy outside meeting hours | touches Lucas's daily meeting path → test hard |
| 03 | Free trial + email confirmation | AGY, then Claude flips GoTrue autoconfirm off | new sign-ups only |
| 04 | Landing page, pricing, Terms/Privacy/Refund, VJ credit, SEO | AGY | logged-out visitors only |
| 05 | Payments end to end (packs, PayPal, PayFast, MM QR, receipts) | AGY, Claude adds keys + sandbox→live | new |
| 06 | Stranger-proof onboarding + Burmese UI | AGY | UX |
| 07 | Safety net + metering back, owner dashboard | AGY, Claude merges main | reliability |
| — | DNS/Caddy, secrets, backups, PayPal/PayFast keys, GoTrue, deploys | Claude | — |
| — | Product page on vetrojunction.com | website repo ("website next task"), after 04 is live | — |
| — | Launch: Lucas does 1 real paid test per payment method, then marketing | Lucas | — |

Each AGY task file lists exactly which files it may touch. The general rule "never edit gemini.ts / speech.ts…"
still holds unless the task file explicitly allows a file.
