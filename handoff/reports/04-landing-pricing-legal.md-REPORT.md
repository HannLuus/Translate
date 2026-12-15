# Task 04 Report — Public Landing Page, Pricing, Legal Pages, Brand & Auth Emails

**Date:** 15 Dec 2026
**Branch:** `feature/document-translation`
**Status:** Complete (ready for Claude review & deploy)

## What was built

1. **Shared brand & pricing settings**
   - `my-interpreter/src/brand.ts`: single source of truth for `Myanmar Meeting Assistant`, `by Vetro Junction`, `https://vetrojunction.com`, `https://meetings.vetrojunction.com`, and `support@vetrojunction.com`.
   - `my-interpreter/src/lib/pricing.ts`: 30 free trial minutes, 2 minutes per document page, 12-month pack validity, `LAUNCH_OFFER_ACTIVE = true`, and the 4 approved hour packs (1 h, 5 h, 10 h, 25 h) in both USD and Myanmar Kyat, with discount percentages calculated automatically from list vs. launch price (`−23%`, and `−25%` on 1 h Kyat).

2. **Public landing page & pricing page**
   - `my-interpreter/src/landing/LandingPage.tsx`, `PricingSection.tsx`, `PricingPage.tsx`, `PublicLayout.tsx`, `landing.css`.
   - Mobile-first indigo (`#4f46e5`) design with:
     - Hero ("Understand Burmese meetings as they happen."), live Burmese/English preview card, "Try 30 minutes free" (`/signup`) and "See how it works" buttons.
     - 3-step "How it works", 6 true-claims "What makes it different" cards, "Who it is for" list, Pricing section (with `US$2.20/hour` shown on the 25 h pack and no fake countdowns), Honest Limits box (AI accuracy & iPhone tab-audio note), 9-item FAQ, and "Built by Vetro Junction" footer.

3. **Legal pages**
   - `my-interpreter/src/legal/LegalPages.tsx`: plain-English **Terms of Service** (`/terms`), **Privacy Policy** (`/privacy`), and **Refund Policy** (`/refund`).
   - Uses `Vetro Junction` as the business name; includes `TODO(Claude)` in source for the Hostinger VPS country in Privacy, and `TODO(Lucas)` HTML comments in source (invisible on the pages) if company registration/address needs to be added later.

4. **Routing, signed-in footer & code-splitting**
   - `my-interpreter/src/landing/RootRouter.tsx` + `main.tsx` + `App.tsx` + `AuthScreen.tsx`:
     - Logged-out visitors on `/` see the landing page; `/login` and `/signup` open the sign-in/sign-up screen with a link back to home.
     - Signed-in users on `/` go straight into the app, with a small "Built by Vetro Junction" footer and legal links at the bottom of the app.
     - `/pricing`, `/terms`, `/privacy`, `/refund` load directly on refresh and use code-splitting so the public landing bundle stays small (`217.44 kB` raw / `68.31 kB` gzip).

5. **SEO, OG image & branded auth emails**
   - `my-interpreter/index.html`: SEO title, meta description, Open Graph & Twitter tags, non-blocking `Noto Sans Myanmar` font. `noindex` is dynamically set only on `/login`, `/signup`, and the signed-in app, and kept off on `/`, `/pricing`, `/terms`, `/privacy`, `/refund`.
   - `my-interpreter/public/og-image.png` (1200×630), `robots.txt`, `sitemap.xml`.
   - `my-interpreter/public/email-templates/`: `confirmation.html`, `recovery.html`, `email_change.html` with `Myanmar Meeting Assistant by Vetro Junction`, a single `{{ .ConfirmationURL }}` button, one line in Burmese under the English, no external images, mobile-safe HTML.

## What was tested (real numbers)

- **Production build (`npm run build`):** passed (`tsc -b && vite build`, 0 errors). Public entry chunk: `217.44 kB` (`68.31 kB` gzip); CSS: `8.11 kB` (`2.19 kB` gzip).
- **Unit tests (`npm test`):** 6 test files passed, **19 / 19 tests passed** in `679 ms` (including new `src/__tests__/pricing.test.ts`).
- **Screenshots verified in headless Chromium:** landing desktop (`1280×900`), landing mobile (`390×844`), `/pricing`, `/terms`, `/privacy`, `/refund`.
- **Lighthouse on `/` (local `dist/` served with gzip + cache headers matching production):**
  - Performance: **95**
  - Accessibility: **100**
  - Best Practices: **100**
  - SEO: **100**

## What is left (for Claude / Lucas before live)

- **Claude:** Fill in the Hostinger VPS country (`TODO(Claude)` in `PrivacyPage`), point GoTrue at the 3 templates in `public/email-templates/`, and deploy.
- **Lucas:** Optional company registration number / address (`TODO(Lucas)` comment in `LegalPages.tsx`).
