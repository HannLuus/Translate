# Task 16 — Free trial for registered companies only (certificate check; one trial per registration number, ever)

Written by Claude, 18 Dec 2026. Lucas: *"There are so many people in this country who want something for nothing ...
not for individuals, only for companies ... to get the free trial they have to add the company registration number."*
And: *"If a number has already been used we cannot use it again. A registration number can only be used once ...
otherwise people will use the same registration number over and over, or one name with the same number over and over."*

The government register (myco.dica.gov.mm) puts a Cloudflare Turnstile human check in front of every search.
**Do NOT try to automate or bypass it.** We check the company's own certificate instead.

## Today
New accounts get `TRIAL_SECONDS` (1800) after email confirmation (task 03, `trial_claims`). Change that:
**no free minutes until the company is verified.** Paying customers (individuals or companies) can still buy hours
as before; only the FREE trial needs a company.

## Build
1. **"Get your 30 free minutes" form** (shown where the trial used to start, and in the balance strip as
   "Free trial for registered companies: verify your company"):
   - company name (English), company registration number, phone number, your role in the company;
   - upload: **Certificate of Incorporation / company registration certificate** from DICA (photo or PDF, up to 10 MB);
   - a tick box: "I confirm I work for this company and the certificate is genuine".
   Explain in one line why: "The free trial is for registered companies only. One trial per company."
2. **Normalise the registration number** before anything else: remove spaces, dashes, dots, slashes and the
   words "No", "Reg", "Registration"; turn Burmese digits (၀–၉) into 0–9; drop leading zeros only if the remaining
   number is still valid. Keep the cleaned digits as `reg_no_norm`. Old-format numbers that contain letters (e.g.
   "123 of 2010-2011") are allowed: normalise them to lower case with no spaces.
3. **ONE TRIAL PER REGISTRATION NUMBER, EVER** (Lucas's main rule):
   - New table `company_trials` (id, user_id, company_name, reg_no_raw, `reg_no_norm` **UNIQUE**, phone_norm,
     cert_path, cert_sha256, ai_result jsonb, status `pending|approved|rejected`, created_at, decided_at).
   - The unique constraint holds for **all** statuses, including rejected: a number that was ever submitted
     cannot be submitted again by another account. The same account may re-submit it only after a rejection.
   - Also block: the same `phone_norm` used for another company trial, and the same certificate file
     (`cert_sha256`) used before. Also a near-copy: compare the number the AI reads from the certificate against
     all used numbers, so the same certificate re-typed with a different number is caught.
   - The existing one-trial-per-email/device rules from task 03 stay as well.
   - If a number is already used, the message is: "This company has already used its free trial. You can buy
     hours below, starting at 1 hour." Never reveal which account used it.
4. **AI check of the certificate** (Gemini, same setup as the document translation; not charged to the user):
   read the certificate and return JSON {is_dica_certificate, company_name_en, company_name_my, registration_number,
   registration_date, confidence, reasons[]}. Then:
   - **auto-approve** when it is a DICA certificate with confidence ≥ 0.8, the registration number on the
     certificate normalises to the same `reg_no_norm` as typed, the company name matches (case/punctuation-
     insensitive, "Co., Ltd"/"Company Limited" variants equal), and none of the block rules in 3 hit
     → grant `TRIAL_SECONDS` once, email "Your 30 free minutes are ready";
   - **anything else → `pending`**: Telegram to Lucas (the existing payment-approval bot/buttons pattern) with the
     certificate image, what they typed, what the AI read, and the reasons; buttons **Approve** / **Reject**.
     Approve grants the trial; Reject emails "We could not verify your company. You can still buy hours."
   - If the number on the certificate is already used, auto-REJECT (no Telegram).
5. Storage: certificates in a private bucket, readable only by the service role and the owner dashboard. Deleted
   180 days after the decision (keep `cert_sha256` and `reg_no_norm` forever, because they enforce the one-time rule).
6. **Owner dashboard:** a "Company trials" list (company, number, status, date, minutes used).
7. **Privacy and help:** legal page and FAQ ("Why do you need my company certificate?" Only to stop abuse of the
   free trial; we don't share it; deleted after 180 days). Landing page and pricing text: "30 free minutes for
   registered companies" wherever "30 minutes free" appears now (app, help, i18n). Claude updates the website.
8. i18n en + my (`// REVIEW: Thuzar (task 16)`).

## Tests (report real numbers)
- Normalisation table: "123 456 789", "123-456-789", "No. 123456789", Burmese digits, an old-format number → expected outputs.
- Uniqueness: two accounts submit the same number → second is refused; same number with a different name/phone →
  refused; rejected number re-submitted by a different account → refused; same certificate file with a different
  number → refused; same phone, different company → refused.
- AI path with a stand-in Gemini: match → auto-approve and trial granted once; mismatch → pending + Telegram
  (stand-in); used number on certificate → auto-reject.
- Old behaviour: confirming an email alone no longer grants minutes; buying hours still works.
- Clean `npm run build` (`rm -rf node_modules/.tmp` first), vitest, deno tests. Phone + desktop screenshots of the form
  and every outcome message. Follow the README no-hang rules.

## Files you MAY change (this task only)
Trial code from task 03 (`trial_claims` path, its functions), `App.tsx` (balance strip), `OwnerDashboard.tsx`,
help/legal pages, landing/pricing text in the app, `i18n/en.ts`, `i18n/my.ts`, plus new files and a new migration.

## Never
Push to main, touch the live server or DB, automate the DICA website, or put keys in code.
