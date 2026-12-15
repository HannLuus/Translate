# Task 04 — Public landing page, pricing, Terms / Privacy / Refund pages, "Built by Vetro Junction"

Written by Claude, 15 Dec 2026. Read `handoff/LAUNCH-PLAN.md` (gap #5). Independent of 02/03 code, but the
prices and trial wording must match them.

## Why
Today a visitor sees only a login box. We want to advertise the app from vetrojunction.com and in Myanmar
groups. PayPal and PayFast also require public Terms, Privacy and Refund pages before going live.

## Files you MAY change / add
- NEW `my-interpreter/src/landing/*` (components + css), NEW `my-interpreter/src/legal/*`
- `App.tsx` / `main.tsx`: logged-out → landing page (not the bare AuthScreen). Simple path routing without a
  heavy router is fine: `/` landing (or the app when signed in), `/login`, `/signup`, `/pricing`, `/terms`,
  `/privacy`, `/refund`. Caddy already serves index.html for deep routes (SPA fallback is live).
- `index.html` (meta, OG tags), `public/` (OG image 1200×630, robots.txt, sitemap.xml)
- NEW `my-interpreter/src/brand.ts`: `BRAND_NAME = 'Myanmar Meeting Assistant'`, `BRAND_BY = 'by Vetro Junction'`,
  support email `support@vetrojunction.com` — every page reads from here (Lucas may rename).

## Landing page content (honest — no fake reviews, no fake user counts, no invented logos)
1. Hero: "Understand Burmese meetings as they happen." Sub: live Burmese → English interpretation for Zoom,
   Teams, Google Meet, phone calls and face-to-face meetings — plus English → Burmese replies spoken aloud.
   Buttons: "Try 30 minutes free" (→ /signup) and "See how it works".
2. How it works (3 steps with simple illustrations or real UI screenshots from the app — take them yourself):
   pick where the meeting is → speak/listen → get minutes and a clean transcript after.
3. What makes it different (true claims only): built for Burmese specifically; handles mixed Burmese/English
   speech; meeting glossary for names and company terms; meeting minutes with decisions and actions; Burmese
   scanned documents → English Word doc; audio is not stored.
4. Who it is for: foreign managers and investors in Myanmar, NGOs, HR interviews, site visits, families.
5. Pricing section (same numbers as `_shared/bookingPricing.ts` — import a shared copy in `src/lib/pricing.ts`):
   30 free minutes · then hour packs shown as LIST price crossed out + "Launch offer −23 %" price in bold
   (table in `handoff/LAUNCH-PLAN.md` → Defaults: 1 h ~~US$3.90~~ US$3 · 5 h ~~US$16.90~~ US$13 · 10 h ~~US$31~~ US$24 ·
   25 h ~~US$71.50~~ US$55; Kyat the same way) · show "US$2.20/hour" on the 25 h pack · hours valid 12 months ·
   pay by PayPal/card, PayFast (South Africa), KBZPay/WavePay. When `LAUNCH_OFFER_ACTIVE` is false show only the
   list price (no crossed-out line). No countdown timers or fake scarcity.
6. Honest limits box: "AI interpretation — very good but not perfect. For legal or medical decisions, confirm with
   a certified interpreter." "iPhone: works with the microphone; capturing a meeting tab's audio needs Chrome or
   Edge on a computer."
7. FAQ (8–10): accuracy, which devices/browsers, privacy, does it work on poor internet, Zawgyi documents,
   refunds, how minutes are counted (only while recording), sharing an account (not allowed).
8. Footer: "Built by Vetro Junction" → https://vetrojunction.com (small, every page incl. inside the app —
   closes backlog B191), links to Terms, Privacy, Refund, contact email.

## Legal pages (plain English; Claude/Lucas review before live)
- **Privacy**: what we store (email, saved meeting TEXT only if the user saves it, glossary/profiles, payment
  records); what we do NOT store (audio, uploaded documents); processors: Google (Gemini, Speech-to-Text),
  ElevenLabs (speech-to-text), PayPal/PayFast; server location (Hostinger VPS — Claude fills in the country before live; leave `TODO(Claude)` in source); deletion: user can delete
  meetings; account deletion by email request within 7 days; contact.
- **Terms**: AI output not a certified translation; no unlawful recording — the user must have consent of the
  people recorded; fair use; one person per account; we can suspend abuse; liability limited to the amount paid.
- **Refund**: unused purchased hours refundable within 14 days of purchase; used time not refundable; trial free.
- Use Vetro Junction as the business name. Do NOT invent a company registration number or address — leave a
  `TODO(Lucas)` placeholder visible only in the source, not on the page.

## Branded auth emails (added 15 Dec)
Today the sign-up / reset emails are GoTrue's plain default ("Confirm your email address"). Make 3 HTML templates
in `my-interpreter/public/email-templates/` (`confirmation.html`, `recovery.html`, `email_change.html`): brand
name + "by Vetro Junction", one big button using `{{ .ConfirmationURL }}`, one line in Burmese under the
English, no images that need loading, works in Gmail mobile. Claude points GoTrue at them
(`GOTRUE_MAILER_TEMPLATES_CONFIRMATION` etc.) and sets the subjects.

## Quality bar
- Mobile first (most Myanmar visitors are on phones), Lighthouse ≥ 90 performance + accessibility on the landing.
- Burmese font: Noto Sans Myanmar (already used in documents). Page text in English for now; task 06 adds Burmese.
- Same colours as the app (indigo theme `#4f46e5`). No stock photos of fake people.
- SEO: title "Myanmar Meeting Assistant — live Burmese to English for meetings | Vetro Junction", meta description, OG image,
  `lang`, sitemap with the 5 public URLs. Keep `noindex` OFF only on the landing/pricing/legal pages.

## Test
- Build passes, all routes load directly (deep link refresh), signed-in user going to `/` lands in the app.
- Screenshots: landing desktop + mobile, pricing, each legal page. Lighthouse numbers in the report.

## Report
`handoff/reports/04-landing-pricing-legal.md-REPORT.md`. Commit + push branch. STOP.
