# Task 06 Report — Stranger-Proof Onboarding, Device Check, Plain Errors & Burmese UI

## What works now

1. **First-run guide ("Where is your meeting?")**
   - New users see the guide automatically on first sign-in, and anyone can re-open it anytime from the **Help** button in the header.
   - Four big choices:
     1. **Zoom, Teams, or Meet on a computer** → selects Live Meeting (Tab) mode (`desktop`)
     2. **Phone call** → selects In-Person / Phone (Mic) mode (`face_to_face`)
     3. **People in the same room** → selects In-Person / Phone (Mic) mode (`face_to_face`)
     4. **A recording file or a document** → lets the user open audio upload (`upload_recording`) or document translation (`translate_document`)
   - Each choice shows 3 short steps and a real PNG illustration in `my-interpreter/public/guide/` (including the Chrome **"Also share tab audio"** checkbox).

2. **Device & microphone check before first recording**
   - Detects browser and OS (`detectDevice` in `src/lib/deviceDetect.ts`).
   - On **iPhone/iPad Safari** or **Firefox** when a tab-audio mode (`desktop` or `record_meeting`) is selected, the modal explains that tab audio is not supported in that browser and offers a one-tap **"Switch to Microphone mode"** button or instructions to use Chrome/Edge on a computer.
   - If microphone permission is blocked, shows browser-specific fix instructions (Chrome/Edge, Safari/iPhone, Firefox).
   - Runs a **3-second microphone level test** using the existing `WavizVisualizer` and shows **"We can hear you ✓"** when sound is detected.

3. **Plain error messages (technical details kept in console only)**
   - Added `formatUserError` (`src/lib/errorMessages.ts`) so technical strings (`HTTP 500/502/503`, `VERTEX_AI`, `Failed to fetch`, stack traces) are logged with `console.error` and never shown to the user.
   - **List of user-visible error/status strings changed:**
     - `Backend unreachable: HTTP <status>` / `Backend unreachable: Failed to fetch` → `Connection issue — check your internet`
     - `Segment N failed (attempt X): <raw>. Retrying…` (network error) → `Connection lost — we keep recording and catch up when it is back.`
     - `Segment N failed after X attempts: <raw>` (server error with Burmese kept) → `This part could not be translated; the Burmese text is kept.`
     - `Segment N failed after X attempts: <raw>` (server error, moving on) → `This part could not be translated right now — continuing with the next part.`
     - `AI backend unavailable (503): VERTEX_AI ...` / `Server error (500): ...` → `The service is temporarily busy. Please try again in a moment.`
     - `Request timed out after X seconds` → `This is taking longer than usual. Check your connection and try again.`
     - `Meeting minutes failed` / raw `e.message` in `SavedMeetingsPanel`, `PurchasesPanel`, `BookingPanel`, `DocumentTranslator`, `AuthScreen` → mapped through `formatUserError` to plain English or Burmese.

4. **Burmese interface (`English` / `မြန်မာ`)**
   - Language switch added to the public site header (`PublicLayout`), login/signup card (`AuthScreen`), and signed-in app header (`App.tsx`).
   - Saved in `localStorage` (`mma-lang`) and defaults from `navigator.language` (`my` → Burmese).
   - Uses Unicode Burmese with `Noto Sans Myanmar` font.
   - `my-interpreter/src/i18n/my.ts` is marked `// REVIEW: Thuzar` at line 1 for natural wording review.
   - Landing page, pricing, FAQ, onboarding, device check, capture modes, empty states, and errors are translated; legal pages (`/privacy`, `/terms`, `/refund`) keep the full legal text in English and show a Burmese summary box at the top when Burmese is selected.

5. **Empty states, balance tap & feedback**
   - **Saved meetings empty state** now explains what gets saved (full Burmese & English transcript, summary, decisions, action items).
   - **Balance chip** is now a clickable button that opens the **Purchases & usage** panel.
   - **Send feedback** link (`mailto:support@vetrojunction.co.za`) pre-fills the app version and browser user agent in the email body.

6. **Mobile pass (360×740)**
   - Added mobile responsive rules in `App.css` and `landing.css`: `overflow-x: hidden`, `min-height: 44px` on buttons and language switch, and readable live transcript sizing.

## What was tested (real numbers)

- **Unit tests (`cd my-interpreter && npm test`):** **8 test files, 43 tests passed** (including 8 new tests in `src/__tests__/onboardingAndI18n.test.ts` verifying 100% key parity between `en.ts` and `my.ts`, iOS Safari / Firefox / Chrome device detection, and plain error formatting).
- **TypeScript + Vite production build (`npm run build`):** **Passed** (`2231` modules transformed, `dist/` built cleanly).
- **ESLint on all new and modified files:** **0 errors, 0 warnings**.
- **Playwright browser verification against `vite preview`:**
  - Desktop Chrome (`1280×800`): verified English ↔ Burmese switch on `/`, `/privacy` (Burmese summary box visible), and `/login`.
  - Mobile (`360×740`): verified **0 horizontal overflow** (`scrollWidth <= innerWidth`) on `/` (EN & MY) and `/login` (MY).
  - iPhone Safari user-agent (`360×740`): verified **0 horizontal overflow** and `detectDevice` flagging `isIosSafari: true, supportsTabAudio: false`.

## What is left

- Thuzar to review the natural Burmese phrasing in `my-interpreter/src/i18n/my.ts` (`// REVIEW: Thuzar`).
- Claude to review and deploy to `meetings.vetrojunction.com` when ready.
