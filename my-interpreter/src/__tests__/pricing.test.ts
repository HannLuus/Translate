import { describe, expect, it } from 'vitest';
import { BRAND_BY, BRAND_NAME, SUPPORT_EMAIL } from '../brand';
import {
  calcDiscountPercent,
  DOC_MINUTES_PER_PAGE,
  HOUR_PACKS,
  LAUNCH_OFFER_ACTIVE,
  PACK_VALIDITY_MONTHS,
  TRIAL_MINUTES,
} from '../lib/pricing';

describe('pricing & brand constants', () => {
  it('defines brand identity and support email', () => {
    expect(BRAND_NAME).toBe('Myanmar Meeting Assistant');
    expect(BRAND_BY).toBe('by Vetro Junction');
    expect(SUPPORT_EMAIL).toBe('support@vetrojunction.co.za');
  });

  it('defines the 4 approved hour packs and calculates discount percentages', () => {
    expect(TRIAL_MINUTES).toBe(30);
    expect(DOC_MINUTES_PER_PAGE).toBe(2);
    expect(PACK_VALIDITY_MONTHS).toBe(12);
    expect(LAUNCH_OFFER_ACTIVE).toBe(true);
    expect(HOUR_PACKS).toHaveLength(4);

    const oneHour = HOUR_PACKS.find((p) => p.id === '1h')!;
    expect(calcDiscountPercent(oneHour.listUsd, oneHour.launchUsd)).toBe(23);
    expect(calcDiscountPercent(oneHour.listKyat, oneHour.launchKyat)).toBe(25);

    const twentyFiveHour = HOUR_PACKS.find((p) => p.id === '25h')!;
    expect(twentyFiveHour.launchUsd / twentyFiveHour.hours).toBeCloseTo(2.2, 2);
  });
});
