# Task 16 — Company-Only Free Trial Report

**Branch:** `feature/document-translation`  
**Status:** Complete (ready for Claude review + deploy)

## What works
1. **No automatic free minutes on sign-up:** Confirming an email alone (`profile-setup`) no longer grants 30 free minutes (`trial_granted: false`). Paying customers (individuals or companies) can still buy hour packs as before.
2. **"Get your 30 free minutes" form & balance strip:**
   - Added `"Free trial for registered companies: verify your company"` in the balance strip and a `"Get your 30 free minutes"` banner when a user has 0 minutes and has not yet verified a company.
   - The form collects company name (English), company registration number, phone number, role in the company, a DICA Certificate of Incorporation upload (photo or PDF, up to 10 MB), and the confirmation tick box.
3. **Registration number normalisation & one-trial-per-company-ever:**
   - `normalizeRegNo` removes spaces, dashes, dots, slashes, and `"No"` / `"Reg"` / `"Registration"`, turns Burmese digits (`၀–၉`) into `0–9`, drops leading zeros on pure-digit numbers, and lowercases old-format numbers (e.g. `"123 of 2010-2011"` → `"123of20102011"`).
   - New `company_trials` table with a `UNIQUE` constraint on `reg_no_norm` across **all** statuses (`pending`, `approved`, `rejected`). Another account can never reuse a submitted or rejected number; only the same account can re-submit after a rejection.
   - Also blocks duplicate `phone_norm` across companies, duplicate certificate files (`cert_sha256`), duplicate emails (`trial_claims`), and near-copies where the registration number read by AI from the certificate is already used.
4. **AI certificate check + Telegram & email notifications:**
   - `company-trial-submit` calls Gemini (using `VERTEX_AI_API_KEY`, not charged to the user) to inspect the DICA certificate.
   - Auto-approves when it is a DICA certificate with confidence ≥ 0.8, matching normalised registration number, matching company name (`Co., Ltd` / `Company Limited` variants equal), and no block rules hit → grants `TRIAL_SECONDS` (1800 s) once and emails `"Your 30 free minutes are ready"`.
   - Auto-rejects (no Telegram) if the registration number read from the certificate is already used.
   - Sends uncertain/mismatched submissions to `pending` and sends a Telegram message with the certificate image/PDF, typed details, AI readout, reasons, and **Approve** / **Reject** buttons (`telegram-payment-callback`).
5. **Storage & 180-day cleanup:** Private `company-certificates` bucket (10 MB max, readable only by service role and owner) with `cleanup_old_company_certificates()` deleting files 180 days after decision while keeping `cert_sha256` and `reg_no_norm` forever.
6. **Owner dashboard:** Added the **Company Trials** table (`company_name`, `reg_no_raw`, `status`, `created_at`, `minutes_used`) via `owner-stats`.
7. **Privacy, Refund, Landing, Pricing & i18n:** Updated Privacy, Refund, Landing/Pricing copy, and FAQ (`"Why do you need my company certificate?"`) in English and Burmese (`// REVIEW: Thuzar (task 16)`).

## What was tested (real numbers)
- **Vitest (`npm test`):** **16 test files passed, 83 tests passed (0 failed)**.
  - `src/__tests__/companyTrial.test.ts` (3 tests):
    - Normalisation table: `"123 456 789"` → `"123456789"`, `"123-456-789"` → `"123456789"`, `"No. 123456789"` → `"123456789"`, `"Reg. No. 00123456789"` → `"123456789"`, `"၁၂၃ ၄၅၆ ၇၈၉"` → `"123456789"`, `"123 of 2010-2011"` → `"123of20102011"`.
    - Uniqueness & AI paths (stand-in Gemini + in-memory DB): match → auto-approve (`200`, trial granted once, email sent); second account same number → refused (`409`); same cert hash different number → refused (`409`); same phone different company → refused (`409`); rejected number by different account → refused (`409`); mismatch → `pending` (`202`) + Telegram stand-in; used number on certificate → auto-reject (`409`, no Telegram).
    - Confirmed `profile-setup/index.ts` no longer grants trial minutes on email confirmation alone.
- **Production build (`rm -rf node_modules/.tmp && npm run build`):** `tsc -b && vite build` passed cleanly (2,253 modules transformed, 0 errors).
- **Deno tests:** Not run (`deno` binary is not installed on this machine).
- **Playwright screenshots (1280×800 desktop & 390×844 phone):** Captured 9 screenshots in `handoff/reports/screenshots/`:
  - `task16-landing-1280.png`
  - `task16-form-1280.png`, `task16-form-390.png`
  - `task16-approved-1280.png`, `task16-approved-390.png`
  - `task16-pending-1280.png`, `task16-pending-390.png`
  - `task16-rejected-1280.png`, `task16-rejected-390.png`

## What is left
- Claude to review, apply migration `supabase/migrations/20261218140000_company_trials.sql`, deploy edge functions (`company-trial-submit`, `profile-setup`, `telegram-payment-callback`, `owner-stats`), and deploy the built frontend.
- Thuzar to review the Burmese copy marked `// REVIEW: Thuzar (task 16)` in `my-interpreter/src/i18n/my.ts`.
