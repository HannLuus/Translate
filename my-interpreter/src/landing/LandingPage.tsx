import { useI18n, type TranslationKey } from '../i18n';
import { TRIAL_MINUTES } from '../lib/pricing';
import { quotePlanMinutes } from '../lib/priceExamples';
import { WhyPrepareCard } from '../components/PrepTutorial';
import { PricingSection } from './PricingSection';
import { PublicLayout } from './PublicLayout';

export interface LandingPageProps {
  onNavigate: (path: string) => void;
  isSignedIn?: boolean;
}

const DIFFERENTIATOR_KEYS: { title: TranslationKey; text: TranslationKey }[] = [
  { title: 'diff1Title', text: 'diff1Text' },
  { title: 'diff2Title', text: 'diff2Text' },
  { title: 'diff3Title', text: 'diff3Text' },
  { title: 'diff4Title', text: 'diff4Text' },
  { title: 'diff5Title', text: 'diff5Text' },
  { title: 'diff6Title', text: 'diff6Text' },
];

const AUDIENCE_KEYS: TranslationKey[] = [
  'audience1',
  'audience2',
  'audience3',
  'audience4',
  'audience5',
];

const FAQ_KEYS: { q: TranslationKey; a: TranslationKey; pricingLink?: boolean }[] = [
  { q: 'faq1Q', a: 'faq1A' },
  { q: 'faqCostDocQ', a: 'faqCostDocA', pricingLink: true },
  { q: 'faqCostRecQ', a: 'faqCostRecA', pricingLink: true },
  { q: 'faqCostLiveQ', a: 'faqCostLiveA', pricingLink: true },
  { q: 'faq10Q', a: 'faq10A' },
  { q: 'faq2Q', a: 'faq2A' },
  { q: 'faq3Q', a: 'faq3A' },
  { q: 'faq4Q', a: 'faq4A' },
  { q: 'faq5Q', a: 'faq5A' },
  { q: 'faq6Q', a: 'faq6A' },
  { q: 'faq7Q', a: 'faq7A' },
  { q: 'faq8Q', a: 'faq8A' },
  { q: 'faq9Q', a: 'faq9A' },
  { q: 'faq12Q', a: 'faq12A' },
  { q: 'faq11Q', a: 'faq11A' },
];

export function LandingPage({ onNavigate, isSignedIn }: LandingPageProps) {
  const { t } = useI18n();
  const docQuote = quotePlanMinutes(10);
  const hourQuote = quotePlanMinutes(60);
  const faqVars: Partial<Record<TranslationKey, Record<string, string | number>>> = {
    faqCostDocA: {
      usd: docQuote.oneHour.usdLabel,
      ks: docQuote.oneHour.kyatLabel,
    },
    faqCostRecA: {
      usd: hourQuote.oneHour.usdLabel,
      ks: hourQuote.oneHour.kyatLabel,
      usd25: hourQuote.twentyFiveHour.usdLabel,
      ks25: hourQuote.twentyFiveHour.kyatLabel,
    },
    faqCostLiveA: {
      usd: hourQuote.oneHour.usdLabel,
      ks: hourQuote.oneHour.kyatLabel,
      usd25: hourQuote.twentyFiveHour.usdLabel,
      ks25: hourQuote.twentyFiveHour.kyatLabel,
    },
  };

  return (
    <PublicLayout onNavigate={onNavigate} isSignedIn={isSignedIn}>
      {/* Hero */}
      <section className="pub-hero">
        <div className="pub-container pub-hero__grid">
          <div>
            <span className="pub-hero__eyebrow">{t('heroEyebrow')}</span>
            <h1 className="pub-hero__title">{t('heroTitle')}</h1>
            <p className="pub-hero__sub">{t('heroSub')}</p>
            <div className="pub-hero__actions">
              <a
                href="/signup"
                className="pub-btn pub-btn--primary"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/signup');
                }}
              >
                {t('heroCta', { minutes: TRIAL_MINUTES })}
              </a>
              <a href="#how-it-works" className="pub-btn pub-btn--secondary">
                {t('heroHowItWorks')}
              </a>
            </div>
            <p className="pub-hero__note">{t('heroNote', { minutes: TRIAL_MINUTES })}</p>
          </div>

          <div className="pub-preview" aria-label="Example of Burmese to English meeting view">
            <div className="pub-preview__bar">
              <span>{t('heroPreviewBar')}</span>
              <span className="pub-preview__badge">{t('heroPreviewBadge')}</span>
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
                <span className="pub-preview__label">{t('heroPreviewReplyLabel')}</span>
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
          <h2 className="pub-section__title">{t('howTitle')}</h2>
          <p className="pub-section__lead">{t('howLead')}</p>
          <div className="pub-grid-3">
            <div className="pub-card">
              <span className="pub-card__step">1</span>
              <h3 className="pub-card__title">{t('howStep1Title')}</h3>
              <p className="pub-card__text">{t('howStep1Text')}</p>
            </div>
            <div className="pub-card">
              <span className="pub-card__step">2</span>
              <h3 className="pub-card__title">{t('howStep2Title')}</h3>
              <p className="pub-card__text">{t('howStep2Text')}</p>
            </div>
            <div className="pub-card">
              <span className="pub-card__step">3</span>
              <h3 className="pub-card__title">{t('howStep3Title')}</h3>
              <p className="pub-card__text">{t('howStep3Text')}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Prepare in 2 minutes — real before/after proof */}
      <section id="prepare-proof" className="pub-section pub-section--alt">
        <div className="pub-container">
          <h2 className="pub-section__title">{t('whyPrepLandingTitle')}</h2>
          <p className="pub-section__lead">{t('whyPrepLandingLead')}</p>
          <WhyPrepareCard variant="landing" showHeader={false} />
        </div>
      </section>

      {/* What makes it different */}
      <section className="pub-section">
        <div className="pub-container">
          <h2 className="pub-section__title">{t('diffTitle')}</h2>
          <p className="pub-section__lead">{t('diffLead')}</p>
          <div className="pub-grid-3">
            {DIFFERENTIATOR_KEYS.map((item) => (
              <div key={item.title} className="pub-card">
                <h3 className="pub-card__title">{t(item.title)}</h3>
                <p className="pub-card__text">{t(item.text)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Who it is for */}
      <section className="pub-section">
        <div className="pub-container">
          <h2 className="pub-section__title">{t('audienceTitle')}</h2>
          <p className="pub-section__lead">{t('audienceLead')}</p>
          <div className="pub-audience">
            {AUDIENCE_KEYS.map((key) => (
              <span key={key} className="pub-audience__item">
                {t(key)}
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
            <h2 className="pub-limits__title">{t('limitsTitle')}</h2>
            <ul className="pub-limits__list">
              <li>
                <strong>{t('limits1Strong')}</strong> {t('limits1Text')}
              </li>
              <li>
                <strong>{t('limits2Strong')}</strong> {t('limits2Text')}
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="pub-section pub-section--alt">
        <div className="pub-container">
          <h2 className="pub-section__title">{t('faqTitle')}</h2>
          <div className="pub-faq">
            {FAQ_KEYS.map((item) => (
              <details key={item.q} className="pub-faq__item">
                <summary className="pub-faq__q">{t(item.q)}</summary>
                <p className="pub-faq__a">{t(item.a, faqVars[item.a])}</p>
                {item.pricingLink && (
                  <p className="pub-faq__a">
                    <a
                      href="/pricing"
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate('/pricing');
                      }}
                    >
                      {t('faqCostLink')}
                    </a>
                  </p>
                )}
              </details>
            ))}
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
