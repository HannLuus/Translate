import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DOC_MINUTES_PER_PAGE as SHARED_DOC_MINUTES_PER_PAGE,
  MAX_ORDER_HOURS as SHARED_MAX_ORDER_HOURS,
  MIN_ORDER_HOURS as SHARED_MIN_ORDER_HOURS,
  NORMAL_KYAT_PER_HOUR as SHARED_NORMAL_KYAT_PER_HOUR,
  NORMAL_USD_PER_HOUR as SHARED_NORMAL_USD_PER_HOUR,
  PACK_VALIDITY_DAYS,
  PACK_VALIDITY_MONTHS as SHARED_PACK_VALIDITY_MONTHS,
  TRIAL_MINUTES as SHARED_TRIAL_MINUTES,
  formatHoursLabel as sharedFormatHoursLabel,
  hoursToSeconds,
  isLegacyPackId,
  parseOrderHours as sharedParseOrderHours,
  priceForHours as sharedPriceForHours,
  resolveOrderHours,
  usdToZar,
} from '../../../supabase/functions/_shared/bookingPricing';
import { BRAND_BY, BRAND_NAME, SUPPORT_EMAIL } from '../brand';
import { PurchasesPanel } from '../components/PurchasesPanel';
import { LanguageProvider } from '../i18n';
import { PricingSection } from '../landing/PricingSection';
import {
  DOC_MINUTES_PER_PAGE,
  MAX_ORDER_HOURS,
  MIN_ORDER_HOURS,
  NORMAL_KYAT_PER_HOUR,
  NORMAL_USD_PER_HOUR,
  PACK_VALIDITY_MONTHS,
  TRIAL_MINUTES,
  formatHoursLabel,
  parseOrderHours,
  priceForHours,
} from '../lib/pricing';

vi.mock('../services/productApi', () => ({
  fetchPurchasesAndUsage: vi.fn().mockResolvedValue({ grants: [], charges: [] }),
}));

describe('pricing & brand constants', () => {
  it('defines brand identity and support email', () => {
    expect(BRAND_NAME).toBe('Myanmar Meeting Assistant');
    expect(BRAND_BY).toBe('by Vetro Junction');
    expect(SUPPORT_EMAIL).toBe('support@vetrojunction.co.za');
  });

  it('matches the approved must-match table for US$5/h with volume discounts', () => {
    expect(TRIAL_MINUTES).toBe(30);
    expect(DOC_MINUTES_PER_PAGE).toBe(2);
    expect(PACK_VALIDITY_MONTHS).toBe(12);
    expect(MIN_ORDER_HOURS).toBe(1);
    expect(MAX_ORDER_HOURS).toBe(500);
    expect(NORMAL_USD_PER_HOUR).toBe(5);
    expect(NORMAL_KYAT_PER_HOUR).toBe(25_000);

    const expected: Array<[number, number, number]> = [
      [1, 5, 25_000],
      [20, 100, 500_000],
      [50, 250, 1_250_000],
      [51, 254.5, 1_272_500],
      [100, 475, 2_375_000],
      [101, 479, 2_395_000],
      [200, 875, 4_375_000],
      [500, 2_075, 10_375_000],
    ];

    for (const [hours, usd, kyat] of expected) {
      const q = priceForHours(hours);
      expect(q.usd).toBe(usd);
      expect(q.kyat).toBe(kyat);
      expect(q.listUsd).toBe(hours * 5);
      expect(q.listKyat).toBe(hours * 25_000);
      expect(q.savingUsd).toBe(q.listUsd - usd);
      expect(q.savingKyat).toBe(q.listKyat - kyat);
    }
  });

  it('keeps src/lib/pricing.ts and _shared/bookingPricing.ts identical for every hour 1 to 500', () => {
    expect(SHARED_MIN_ORDER_HOURS).toBe(MIN_ORDER_HOURS);
    expect(SHARED_MAX_ORDER_HOURS).toBe(MAX_ORDER_HOURS);
    expect(SHARED_NORMAL_USD_PER_HOUR).toBe(NORMAL_USD_PER_HOUR);
    expect(SHARED_NORMAL_KYAT_PER_HOUR).toBe(NORMAL_KYAT_PER_HOUR);
    expect(SHARED_PACK_VALIDITY_MONTHS).toBe(PACK_VALIDITY_MONTHS);
    expect(PACK_VALIDITY_DAYS).toBe(365);
    expect(SHARED_TRIAL_MINUTES).toBe(TRIAL_MINUTES);
    expect(SHARED_DOC_MINUTES_PER_PAGE).toBe(DOC_MINUTES_PER_PAGE);

    for (let h = 1; h <= 500; h++) {
      expect(sharedPriceForHours(h)).toEqual(priceForHours(h));
      expect(sharedFormatHoursLabel(h)).toBe(formatHoursLabel(h));
    }
  });

  it('refuses invalid hours and legacy pack_ids while computing ZAR & seconds', () => {
    const badInputs: unknown[] = [0, -5, 1.5, '20abc', 501, null, undefined, ''];
    for (const raw of badInputs) {
      expect(parseOrderHours(raw).ok).toBe(false);
      expect(sharedParseOrderHours(raw).ok).toBe(false);
      expect(resolveOrderHours({ hours: raw }).ok).toBe(false);
    }

    for (const legacy of ['1h', '5h', '10h', '25h', 'H5']) {
      expect(isLegacyPackId(legacy)).toBe(true);
      const res = resolveOrderHours({ pack_id: legacy });
      expect(res).toEqual({
        ok: false,
        error: 'Prices have changed. Please refresh the page.',
      });
    }

    expect(usdToZar(475, 18.5)).toBe(8788);
    expect(hoursToSeconds(100)).toBe(360_000);
  });

  it('renders PricingSection without launch offer, Popular, Best value, or crossed-out prices', () => {
    const html = renderToStaticMarkup(
      createElement(
        LanguageProvider,
        null,
        createElement(PricingSection, { onNavigate: () => {} }),
      ),
    );
    expect(html).toContain('US$5 per meeting hour');
    expect(html).toContain('25,000 Ks');
    expect(html).toContain('The lower price counts for the extra hours.');
    expect(html).not.toContain('Launch offer');
    expect(html).not.toContain('Popular');
    expect(html).not.toContain('Best value');
    expect(html).not.toContain('pub-pack__list');
    // Touch PurchasesPanel export so it stays typechecked
    expect(typeof PurchasesPanel).toBe('function');
  });
});
