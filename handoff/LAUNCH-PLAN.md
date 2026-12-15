# Burmese Interpreter — Launch Plan (from "my own tool" to "public product we advertise")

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

## Money check (rough, from the 27 Nov measurements)
ElevenLabs ≈ 4,000 credits per meeting hour → ~US$0.70/h on Starter/Creator, plus Gemini ≈ US$0.10–0.30/h.
Cost ≈ **under US$1 per hour**. Current price US$7.20 / 36,000 MMK per hour → healthy margin. Hour packs fit
the cost (usage-based), so we keep hours — but sell them as packs where bigger = cheaper, like the other apps.

## Defaults Claude chose (Lucas can change any of these; AGY builds them as settings, not hard-coded)
- **Name on the page:** "Burmese Interpreter — by Vetro Junction". Kept in one constant (`BRAND_NAME`).
- **Address:** keep `app.translate.lucas-dev-server.tech` working, add `interpreter.vetrojunction.com`
  (like limits.vetrojunction.com). Claude does DNS + Caddy.
- **Free trial:** 30 free minutes once per confirmed email (setting `TRIAL_SECONDS`).
- **Hour packs:** 1 h US$7.20 / 36,000 MMK · 5 h US$32 / 160,000 MMK · 10 h US$58 / 290,000 MMK ·
  25 h US$135 / 675,000 MMK. Hours valid 12 months. Prices live in ONE file (`_shared/bookingPricing.ts`).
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
