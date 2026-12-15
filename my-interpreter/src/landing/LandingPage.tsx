import { TRIAL_MINUTES } from '../lib/pricing';
import { PricingSection } from './PricingSection';
import { PublicLayout } from './PublicLayout';

export interface LandingPageProps {
  onNavigate: (path: string) => void;
  isSignedIn?: boolean;
}

const DIFFERENTIATORS = [
  {
    title: 'Built for Burmese specifically',
    text: 'Tuned for natural spoken Burmese in meetings, not generic phrasebook translation.',
  },
  {
    title: 'Handles mixed Burmese & English',
    text: 'Meetings in Myanmar switch between Burmese and English mid-sentence. Both come through cleanly.',
  },
  {
    title: 'Meeting glossary for names & terms',
    text: 'Save company names, people, and project terms in your profile so they are spelled and translated consistently.',
  },
  {
    title: 'Meeting minutes with decisions & actions',
    text: 'Turn the live transcript into a clean summary, key points, decisions, and action items when the call ends.',
  },
  {
    title: 'Burmese scanned docs → English Word doc',
    text: 'Upload a scanned Burmese PDF or phone photo and download a formatted English Word (.docx) document.',
  },
  {
    title: 'Audio is not stored',
    text: 'Meeting audio and uploaded document files are processed to produce your text and are not saved on our servers.',
  },
];

const AUDIENCES = [
  'Foreign managers & investors in Myanmar',
  'NGOs & field teams',
  'HR & hiring interviews',
  'Factory & site visits',
  'Cross-border families',
];

const FAQS = [
  {
    q: 'How accurate is the Burmese to English interpretation?',
    a: 'It is built on leading speech-to-text and Gemini language models tuned for Burmese meetings, including mixed Burmese/English speech. Clear audio gives very strong day-to-day business accuracy, though AI can still mishear names or technical terms — adding a meeting glossary helps.',
  },
  {
    q: 'Which devices and browsers work?',
    a: 'It runs in your browser on Windows, Mac, Android, and iPhone — no app store download required. For capturing audio from a Zoom, Teams, or Google Meet browser tab, use Chrome or Edge on a computer. On iPhone or Android, use the microphone mode for calls on speaker or in-person meetings.',
  },
  {
    q: 'Is my meeting audio or document stored?',
    a: 'No. We do not store your meeting audio or uploaded document files. We only store your account email, glossary/scenario profiles, payment records, and saved meeting text if you choose to save a meeting.',
  },
  {
    q: 'Does it work on poor or slow internet?',
    a: 'Yes, it is designed for real Myanmar connections. Audio is compressed before upload, and if your connection drops briefly, you can also upload a recorded audio file afterwards to transcribe and generate minutes.',
  },
  {
    q: 'Does document translation support Zawgyi PDFs and scans?',
    a: 'Yes. Because document translation reads the page visually, it handles scanned PDFs and photos in both Unicode and older Zawgyi fonts, and exports a clean English Word (.docx) file.',
  },
  {
    q: 'How are minutes counted?',
    a: 'Minutes are only deducted while you are actively recording or interpreting a meeting (or 2 minutes per page for document translation). Reading your transcript or generating minutes afterwards does not use extra balance.',
  },
  {
    q: 'Can I share my account with my team?',
    a: 'No — each account is for one person. Sharing logins is not allowed.',
  },
  {
    q: 'What is your refund policy?',
    a: 'Unused purchased hours are refundable within 14 days of purchase. Time that has already been used is not refundable, and the 30-minute free trial has no charge.',
  },
  {
    q: 'How do I get the 30 free trial minutes?',
    a: 'Sign up with your email and click the confirmation link we send you. Your 30 free minutes are added automatically once your email is confirmed.',
  },
];

export function LandingPage({ onNavigate, isSignedIn }: LandingPageProps) {
  return (
    <PublicLayout onNavigate={onNavigate} isSignedIn={isSignedIn}>
      {/* Hero */}
      <section className="pub-hero">
        <div className="pub-container pub-hero__grid">
          <div>
            <span className="pub-hero__eyebrow">Burmese ↔ English</span>
            <h1 className="pub-hero__title">
              Understand Burmese meetings as they happen.
            </h1>
            <p className="pub-hero__sub">
              Live Burmese → English interpretation for Zoom, Teams, Google Meet, phone calls
              and face-to-face meetings — plus English → Burmese replies spoken aloud.
            </p>
            <div className="pub-hero__actions">
              <a
                href="/signup"
                className="pub-btn pub-btn--primary"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/signup');
                }}
              >
                Try {TRIAL_MINUTES} minutes free
              </a>
              <a href="#how-it-works" className="pub-btn pub-btn--secondary">
                See how it works
              </a>
            </div>
            <p className="pub-hero__note">
              No credit card required · {TRIAL_MINUTES} free minutes on email confirmation
            </p>
          </div>

          <div className="pub-preview" aria-label="Example of live Burmese to English meeting view">
            <div className="pub-preview__bar">
              <span>Live meeting · Zoom / Teams tab</span>
              <span className="pub-preview__badge">Interpreting</span>
            </div>
            <div className="pub-preview__body">
              <div className="pub-preview__turn">
                <p className="pub-preview__my" lang="my">
                  မနက်ဖြန် မနက် ၉ နာရီမှာ စက်ရုံကို သွားစစ်မယ်။
                </p>
                <p className="pub-preview__en">
                  We will inspect the factory tomorrow morning at 9:00 AM.
                </p>
              </div>
              <div className="pub-preview__reply">
                <span className="pub-preview__label">Your reply (spoken aloud in Burmese)</span>
                <p className="pub-preview__en">
                  Thank you — I will join the 9:00 AM visit.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="pub-section">
        <div className="pub-container">
          <h2 className="pub-section__title">How it works</h2>
          <p className="pub-section__lead">
            Three steps from joining a call to leaving with clear English minutes.
          </p>
          <div className="pub-grid-3">
            <div className="pub-card">
              <span className="pub-card__step">1</span>
              <h3 className="pub-card__title">Pick where the meeting is</h3>
              <p className="pub-card__text">
                Choose a Zoom, Teams, or Google Meet tab on your computer, a phone call on speaker,
                an in-person microphone, or upload a recorded file.
              </p>
            </div>
            <div className="pub-card">
              <span className="pub-card__step">2</span>
              <h3 className="pub-card__title">Speak &amp; listen live</h3>
              <p className="pub-card__text">
                Read the English translation as Burmese is spoken. Type or speak your reply in
                English and play it aloud in Burmese.
              </p>
            </div>
            <div className="pub-card">
              <span className="pub-card__step">3</span>
              <h3 className="pub-card__title">Get minutes &amp; a clean transcript</h3>
              <p className="pub-card__text">
                After the meeting, generate structured minutes with key points, decisions, and
                action items — or download the full record.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* What makes it different */}
      <section className="pub-section pub-section--alt">
        <div className="pub-container">
          <h2 className="pub-section__title">What makes it different</h2>
          <p className="pub-section__lead">
            Designed around real Myanmar work and meetings, not generic travel phrases.
          </p>
          <div className="pub-grid-3">
            {DIFFERENTIATORS.map((item) => (
              <div key={item.title} className="pub-card">
                <h3 className="pub-card__title">{item.title}</h3>
                <p className="pub-card__text">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Who it is for */}
      <section className="pub-section">
        <div className="pub-container">
          <h2 className="pub-section__title">Who it is for</h2>
          <p className="pub-section__lead">
            Anyone working or communicating across Burmese and English who needs to follow the
            conversation without waiting days for a summary.
          </p>
          <div className="pub-audience">
            {AUDIENCES.map((item) => (
              <span key={item} className="pub-audience__item">
                {item}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <PricingSection onNavigate={onNavigate} />

      {/* Honest limits */}
      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-limits">
            <h2 className="pub-limits__title">Honest limits — what to know before you start</h2>
            <ul className="pub-limits__list">
              <li>
                <strong>AI interpretation — very good but not perfect.</strong> For legal or medical
                decisions, confirm with a certified interpreter.
              </li>
              <li>
                <strong>iPhone:</strong> works with the microphone; capturing a meeting tab&apos;s
                audio needs Chrome or Edge on a computer.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="pub-section pub-section--alt">
        <div className="pub-container">
          <h2 className="pub-section__title">Frequently asked questions</h2>
          <div className="pub-faq">
            {FAQS.map((item) => (
              <details key={item.q} className="pub-faq__item">
                <summary className="pub-faq__q">{item.q}</summary>
                <p className="pub-faq__a">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
