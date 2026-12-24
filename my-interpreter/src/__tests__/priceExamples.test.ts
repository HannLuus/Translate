import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CostBeforeStart } from '../components/CostBeforeStart';
import { LanguageProvider } from '../i18n';
import { en } from '../i18n/en';
import {
  documentPlanMinutes,
  hasEnoughPlanSeconds,
  priceExampleRows,
  quotePlanMinutes,
  roundKyatUp,
  roundUsdUp,
  trialExample,
} from '../lib/priceExamples';

function wrap(node: ReturnType<typeof createElement>) {
  return renderToStaticMarkup(createElement(LanguageProvider, null, node));
}

describe('Task 24 — price examples and confirm', () => {
  it('charges 2 plan minutes per document page for 1, 5 and 100 pages', () => {
    expect(documentPlanMinutes(1)).toBe(2);
    expect(documentPlanMinutes(5)).toBe(10);
    expect(documentPlanMinutes(100)).toBe(200);
    expect(quotePlanMinutes(2).minutes).toBe(2);
    expect(quotePlanMinutes(10).minutes).toBe(10);
    expect(quotePlanMinutes(200).minutes).toBe(200);
  });

  it('rounds US$ up to the next cent and Kyat up to the next 10', () => {
    expect(roundUsdUp(0.1)).toBe(0.1);
    expect(roundUsdUp(0.3666)).toBe(0.37);
    expect(roundUsdUp(7.3333)).toBe(7.34);
    expect(roundKyatUp(400)).toBe(400);
    expect(roundKyatUp(1333.333)).toBe(1340);
    expect(roundKyatUp(26666.666)).toBe(26670);
  });

  it('prices the same minutes cheaper on the 25-hour pack than the 1-hour pack', () => {
    const one = quotePlanMinutes(2);
    expect(one.oneHour.usd).toBe(0.1);
    expect(one.oneHour.kyat).toBe(400);
    expect(one.twentyFiveHour.usd).toBe(0.08);
    expect(one.twentyFiveHour.kyat).toBe(270);

    const five = quotePlanMinutes(10);
    expect(five.oneHour.usd).toBe(0.5);
    expect(five.oneHour.kyat).toBe(2000);
    expect(five.twentyFiveHour.usd).toBe(0.37);
    expect(five.twentyFiveHour.kyat).toBe(1340);

    const hundred = quotePlanMinutes(200);
    expect(hundred.oneHour.usd).toBe(10);
    expect(hundred.oneHour.kyat).toBe(40000);
    expect(hundred.twentyFiveHour.usd).toBe(7.34);
    expect(hundred.twentyFiveHour.kyat).toBe(26670);

    const hour = quotePlanMinutes(60);
    expect(hour.oneHour.usd).toBe(3);
    expect(hour.oneHour.kyat).toBe(12000);
    expect(hour.twentyFiveHour.usd).toBe(2.2);
    expect(hour.twentyFiveHour.kyat).toBe(8000);
  });

  it('turns the 30-minute company trial into 15 pages or a 30-minute meeting', () => {
    const trial = trialExample();
    expect(trial.minutes).toBe(30);
    expect(trial.pages).toBe(15);
    expect(trial.meetingMinutes).toBe(30);
    const rows = priceExampleRows();
    expect(rows.map((r) => r.id)).toEqual([
      'doc-1',
      'doc-5',
      'doc-20',
      'doc-100',
      'rec-30',
      'rec-60',
      'live-60',
      'trial',
    ]);
    expect(rows.find((r) => r.id === 'doc-1')?.minutes).toBe(2);
    expect(rows.find((r) => r.id === 'trial')?.quote.oneHour.usd).toBe(1.5);
  });

  it('shows the not-enough-minutes line and Buy hours when the balance is short', () => {
    expect(hasEnoughPlanSeconds(24, 10 * 60, false)).toBe(false);
    expect(hasEnoughPlanSeconds(24, 24 * 60, false)).toBe(true);
    expect(hasEnoughPlanSeconds(24, 0, true)).toBe(true);

    const html = wrap(
      createElement(CostBeforeStart, {
        kind: 'document',
        pages: 12,
        remainingSeconds: 10 * 60,
        isOwner: false,
        onBuyHours: () => {},
      }),
    );
    expect(html).toContain('This document: 12 pages = ');
    expect(html).toContain('24 minutes');
    expect(html).toContain('You have 10 minutes left.');
    expect(html).toContain(en.costNotEnough.replace('{need}', '24').replace('{have}', '10'));
    expect(html).toContain('Buy hours');
  });
});
