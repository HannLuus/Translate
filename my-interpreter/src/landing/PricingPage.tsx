import { useI18n } from '../i18n';
import { PriceExamples } from './PriceExamples';
import { PricingSection } from './PricingSection';
import { PublicLayout } from './PublicLayout';

export interface PricingPageProps {
  onNavigate: (path: string) => void;
  isSignedIn?: boolean;
}

export function PricingPage({ onNavigate, isSignedIn }: PricingPageProps) {
  const { t } = useI18n();
  return (
    <PublicLayout onNavigate={onNavigate} isSignedIn={isSignedIn}>
      <PricingSection onNavigate={onNavigate} headingLevel="h1" />

      <PriceExamples />

      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-limits">
            <h2 className="pub-limits__title">{t('pricingBeforeBuy')}</h2>
            <ul className="pub-limits__list">
              <li>{t('pricingBefore1')}</li>
              <li>{t('pricingBefore2')}</li>
              <li>
                {t('pricingBefore3')}{' '}
                <a
                  href="/refund"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/refund');
                  }}
                >
                  {t('pricingRefundLink')}
                </a>
                .
              </li>
            </ul>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
