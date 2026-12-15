import { describe, expect, it } from 'vitest';
import {
  calcDiscountPercent as sharedCalcDiscountPercent,
  DOC_MINUTES_PER_PAGE as SHARED_DOC_MINUTES_PER_PAGE,
  getPackById,
  getPackPriceKyat,
  getPackPriceUsd,
  getPackPriceZar,
  HOUR_PACKS as SHARED_HOUR_PACKS,
  LAUNCH_OFFER_ACTIVE as SHARED_LAUNCH_OFFER_ACTIVE,
  PACK_VALIDITY_DAYS,
  PACK_VALIDITY_MONTHS as SHARED_PACK_VALIDITY_MONTHS,
  TRIAL_MINUTES as SHARED_TRIAL_MINUTES,
} from '../../../supabase/functions/_shared/bookingPricing';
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

  it('keeps src/lib/pricing.ts and _shared/bookingPricing.ts identical', () => {
    expect(SHARED_HOUR_PACKS).toEqual(HOUR_PACKS);
    expect(SHARED_LAUNCH_OFFER_ACTIVE).toBe(LAUNCH_OFFER_ACTIVE);
    expect(SHARED_PACK_VALIDITY_MONTHS).toBe(PACK_VALIDITY_MONTHS);
    expect(PACK_VALIDITY_DAYS).toBe(365);
    expect(SHARED_TRIAL_MINUTES).toBe(TRIAL_MINUTES);
    expect(SHARED_DOC_MINUTES_PER_PAGE).toBe(DOC_MINUTES_PER_PAGE);
    for (const p of HOUR_PACKS) {
      expect(sharedCalcDiscountPercent(p.listUsd, p.launchUsd)).toBe(
        calcDiscountPercent(p.listUsd, p.launchUsd),
      );
      expect(sharedCalcDiscountPercent(p.listKyat, p.launchKyat)).toBe(
        calcDiscountPercent(p.listKyat, p.launchKyat),
      );
    }
  });

  it('resolves packs and server-side prices including ZAR conversion', () => {
    const p5 = getPackById('5h')!;
    expect(p5.hours).toBe(5);
    expect(getPackById('h5')?.id).toBe('5h');
    expect(getPackById('invalid')).toBeUndefined();
    expect(getPackPriceUsd(p5)).toBe(13);
    expect(getPackPriceKyat(p5)).toBe(50_000);
    expect(getPackPriceZar(p5, 18.5)).toBe(241);
  });
});
