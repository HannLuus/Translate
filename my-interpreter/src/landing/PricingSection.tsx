import { useI18n } from '../i18n';
import {
  calcDiscountPercent,
  DOC_MINUTES_PER_PAGE,
  formatKyat,
  formatUsd,
  HOUR_PACKS,
  LAUNCH_OFFER_ACTIVE,
  PACK_VALIDITY_MONTHS,
  TRIAL_MINUTES,
} from '../lib/pricing';

export interface PricingSectionProps {
  onNavigate: (path: string) => void;
  headingLevel?: 'h1' | 'h2';
}

export function PricingSection({ onNavigate, headingLevel = 'h2' }: PricingSectionProps) {
  const { t } = useI18n();
  const Heading = headingLevel;

  return (
    <section id="pricing" className="pub-section pub-section--alt">
      <div className="pub-container">
        <Heading className="pub-section__title">{t('pricingTitle')}</Heading>
        <p className="pub-section__lead">
          {t('pricingLead', { minutes: TRIAL_MINUTES })}
        </p>

        <div className="pub-pricing-grid">
          {HOUR_PACKS.map((pack) => {
            const usdDiscount = calcDiscountPercent(pack.listUsd, pack.launchUsd);
            const kyatDiscount = calcDiscountPercent(pack.listKyat, pack.launchKyat);
            const activeUsd = LAUNCH_OFFER_ACTIVE ? pack.launchUsd : pack.listUsd;
            const activeKyat = LAUNCH_OFFER_ACTIVE ? pack.launchKyat : pack.listKyat;
            const perHourUsd = activeUsd / pack.hours;

            return (
              <div
                key={pack.id}
                className={`pub-pack ${pack.id === '5h' ? 'pub-pack--featured' : ''}`}
              >
                <div className="pub-pack__top">
                  <h3 className="pub-pack__hours">{pack.label}</h3>
                  {pack.badge && <span className="pub-pack__badge">{pack.badge}</span>}
                </div>

                {LAUNCH_OFFER_ACTIVE && usdDiscount > 0 && (
                  <span className="pub-pack__offer">
                    {t('pricingOffer', { pct: usdDiscount })}
                    {kyatDiscount !== usdDiscount ? ` (−${kyatDiscount}% Ks)` : ''}
                  </span>
                )}

                <div className="pub-pack__price-row">
                  {LAUNCH_OFFER_ACTIVE && (
                    <span className="pub-pack__list">{formatUsd(pack.listUsd)}</span>
                  )}
                  <span className="pub-pack__price">{formatUsd(activeUsd)}</span>
                </div>

                <div className="pub-pack__kyat">
                  {LAUNCH_OFFER_ACTIVE && (
                    <span className="pub-pack__kyat-list">{formatKyat(pack.listKyat)}</span>
                  )}
                  <strong>{formatKyat(activeKyat)}</strong>
                </div>

                {pack.id === '25h' && (
                  <p className="pub-pack__rate">
                    {t('pricingPerHour', { price: formatUsd(perHourUsd) })}
                  </p>
                )}

                <a
                  href="/signup"
                  className="pub-btn pub-btn--primary pub-btn--sm"
                  style={{ marginTop: 'auto' }}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/signup');
                  }}
                >
                  {t('pricingStartTrial')}
                </a>
              </div>
            );
          })}
        </div>

        <div className="pub-pricing-notes">
          <div>
            <strong>{t('pricingValidTitle', { months: PACK_VALIDITY_MONTHS })}</strong>{' '}
            {t('pricingValidText')}
          </div>
          <div>
            <strong>{t('pricingDocsTitle')}</strong>{' '}
            {t('pricingDocsText', { minutes: DOC_MINUTES_PER_PAGE })}
          </div>
          <div>
            <strong>{t('pricingMethodsTitle')}</strong> {t('pricingMethodsText')}
          </div>
        </div>
      </div>
    </section>
  );
}
