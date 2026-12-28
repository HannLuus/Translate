import { useState, type KeyboardEvent } from 'react';
import { SUPPORT_EMAIL } from '../brand';
import { useI18n } from '../i18n';
import {
  DEFAULT_ORDER_HOURS,
  DOC_MINUTES_PER_PAGE,
  MAX_ORDER_HOURS,
  MIN_ORDER_HOURS,
  PACK_VALIDITY_MONTHS,
  PRICE_TIERS,
  QUICK_HOUR_OPTIONS,
  TRIAL_MINUTES,
  formatKyat,
  formatUsd,
  parseOrderHours,
  priceForHours,
} from '../lib/pricing';

export interface PricingSectionProps {
  onNavigate: (path: string) => void;
  headingLevel?: 'h1' | 'h2';
}

export function PricingSection({ onNavigate, headingLevel = 'h2' }: PricingSectionProps) {
  const { t } = useI18n();
  const Heading = headingLevel;
  const [hoursInput, setHoursInput] = useState(String(DEFAULT_ORDER_HOURS));

  const parsed = parseOrderHours(hoursInput);
  const quote = parsed.ok ? priceForHours(parsed.hours) : null;
  const currentHours = parsed.ok ? parsed.hours : DEFAULT_ORDER_HOURS;

  const stepHours = (delta: number) => {
    const base = parsed.ok ? parsed.hours : DEFAULT_ORDER_HOURS;
    const next = Math.min(MAX_ORDER_HOURS, Math.max(MIN_ORDER_HOURS, base + delta));
    setHoursInput(String(next));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepHours(1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepHours(-1);
    }
  };

  const tierLabels = [t('pricingTier1'), t('pricingTier2'), t('pricingTier3')];

  return (
    <section id="pricing" className="pub-section pub-section--alt">
      <div className="pub-container">
        <Heading className="pub-section__title">{t('pricingTitle')}</Heading>
        <p className="pub-section__lead">
          {t('pricingLead', { minutes: TRIAL_MINUTES })}
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '1.25rem',
            alignItems: 'start',
          }}
        >
          {/* Large price + 3-step volume discount table */}
          <div className="pub-pack" data-testid="pricing-rate-card">
            <div className="pub-pack__price-row" style={{ marginBottom: '0.25rem' }}>
              <span className="pub-pack__price" style={{ fontSize: 'clamp(1.6rem, 3.2vw, 2.1rem)' }}>
                {t('pricingHeroRate')}
              </span>
            </div>
            <div className="pub-pack__kyat" style={{ marginBottom: '1rem' }}>
              <strong>{t('pricingHeroKyat')}</strong>
            </div>

            <table className="pub-cost-table" style={{ marginBottom: '0.75rem' }}>
              <thead>
                <tr>
                  <th>{t('pricingTierHeaderHours')}</th>
                  <th>{t('pricingTierHeaderUsd')}</th>
                  <th>{t('pricingTierHeaderKyat')}</th>
                </tr>
              </thead>
              <tbody>
                {PRICE_TIERS.map((tier, idx) => (
                  <tr key={tier.from}>
                    <td data-label={t('pricingTierHeaderHours')}>{tierLabels[idx]}</td>
                    <td data-label={t('pricingTierHeaderUsd')}>US${tier.usdPerHour.toFixed(2)}</td>
                    <td data-label={t('pricingTierHeaderKyat')}>{formatKyat(tier.kyatPerHour)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p style={{ margin: '0 0 1rem', fontSize: '0.9rem', color: 'var(--pub-muted, #475569)' }}>
              {t('pricingTierNote')}
            </p>

            <a
              href="/signup"
              className="pub-btn pub-btn--primary pub-btn--sm"
              style={{ marginTop: 'auto', alignSelf: 'flex-start' }}
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/signup');
              }}
            >
              {t('pricingStartTrial')}
            </a>
          </div>

          {/* Interactive hour calculator */}
          <div className="pub-cost-calc" style={{ margin: 0 }} data-testid="pricing-order-calculator">
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>{t('pricingCalcTitle')}</h3>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              <button
                type="button"
                className="pub-cost-tab"
                aria-label="Decrease hours"
                disabled={parsed.ok && currentHours <= MIN_ORDER_HOURS}
                onClick={() => stepHours(-1)}
              >
                −
              </button>
              <input
                type="text"
                inputMode="numeric"
                role="spinbutton"
                aria-label={t('pricingCalcHoursLabel')}
                aria-valuemin={MIN_ORDER_HOURS}
                aria-valuemax={MAX_ORDER_HOURS}
                aria-valuenow={parsed.ok ? parsed.hours : undefined}
                value={hoursInput}
                data-testid="pricing-hours-input"
                onChange={(e) => setHoursInput(e.target.value)}
                onKeyDown={handleKeyDown}
                style={{
                  width: '5.5rem',
                  padding: '0.45rem 0.6rem',
                  fontSize: '1rem',
                  fontWeight: 600,
                  textAlign: 'center',
                  borderRadius: '8px',
                  border: '1px solid var(--pub-border, #cbd5e1)',
                }}
              />
              <button
                type="button"
                className="pub-cost-tab"
                aria-label="Increase hours"
                disabled={parsed.ok && currentHours >= MAX_ORDER_HOURS}
                onClick={() => stepHours(1)}
              >
                +
              </button>
              <span style={{ fontSize: '0.9rem', color: 'var(--pub-muted, #475569)' }}>
                {t('pricingCalcHoursLabel')}
              </span>
            </div>

            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
              {QUICK_HOUR_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`pub-cost-tab${parsed.ok && parsed.hours === n ? ' is-active' : ''}`}
                  data-testid={`pricing-quick-${n}`}
                  onClick={() => setHoursInput(String(n))}
                >
                  {n}
                </button>
              ))}
            </div>

            {quote ? (
              <div className="pub-cost-result" data-testid="pricing-calc-summary">
                <div style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.25rem' }}>
                  {formatUsd(quote.usd)} / {formatKyat(quote.kyat)}
                </div>
                <div style={{ fontSize: '0.9rem', color: 'var(--pub-muted, #475569)' }}>
                  {t('pricingPerHour', { price: formatUsd(quote.perHourUsd) })} ·{' '}
                  {t('pricingPerHour', { price: formatKyat(quote.perHourKyat) })}
                </div>
                {quote.savingUsd > 0 && (
                  <div
                    data-testid="pricing-calc-saving"
                    style={{ marginTop: '0.35rem', fontSize: '0.92rem', fontWeight: 600, color: '#0f766e' }}
                  >
                    {t('pricingCalcSave', {
                      saving: `${formatUsd(quote.savingUsd)} (${formatKyat(quote.savingKyat)})`,
                    })}
                  </div>
                )}
              </div>
            ) : (
              <p className="pub-cost-result" role="status" style={{ color: '#b91c1c' }}>
                {!parsed.ok && parsed.reason === 'too_high' ? (
                  <>
                    {t('pricingCalcOverMax')}{' '}
                    <a href={`mailto:${SUPPORT_EMAIL}`}>{t('pricingCalcContact')}</a>
                  </>
                ) : (
                  t('pricingCalcInvalid')
                )}
              </p>
            )}
          </div>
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
