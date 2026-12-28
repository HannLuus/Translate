import {
  DOC_MINUTES_PER_PAGE,
  NORMAL_KYAT_PER_HOUR,
  NORMAL_USD_PER_HOUR,
  TRIAL_MINUTES,
  formatKyat,
  formatUsd,
} from './pricing';

export interface CostQuote {
  minutes: number;
  usd: number;
  kyat: number;
  usdLabel: string;
  kyatLabel: string;
}

export interface PriceExampleRow {
  id: string;
  kind: 'document' | 'recording' | 'live' | 'trial';
  pages?: number;
  audioMinutes?: number;
  minutes: number;
  quote: CostQuote;
}

/** Round a USD amount up to the next cent. */
export function roundUsdUp(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.ceil(amount * 100 - 1e-9) / 100;
}

/** Round a Kyat amount up to the next 10 Ks. */
export function roundKyatUp(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.ceil(amount / 10 - 1e-9) * 10;
}

export function priceForPlanMinutes(minutes: number): CostQuote {
  const safeMinutes = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 0;
  const usd = roundUsdUp((safeMinutes * NORMAL_USD_PER_HOUR) / 60);
  const kyat = roundKyatUp((safeMinutes * NORMAL_KYAT_PER_HOUR) / 60);
  return {
    minutes: safeMinutes,
    usd,
    kyat,
    usdLabel: formatUsd(usd),
    kyatLabel: formatKyat(kyat),
  };
}

export function quotePlanMinutes(minutes: number): CostQuote {
  return priceForPlanMinutes(minutes);
}

export function documentPlanMinutes(pages: number): number {
  const safePages = Number.isFinite(pages) && pages > 0 ? Math.floor(pages) : 0;
  return safePages * DOC_MINUTES_PER_PAGE;
}

/** Whole plan minutes for a recording or live meeting, rounded up. */
export function audioPlanMinutes(totalSeconds: number): number {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return 0;
  return Math.ceil(totalSeconds / 60 - 1e-9);
}

export function hoursMinutesToSeconds(hours: number, minutes: number): number {
  const h = Number.isFinite(hours) && hours > 0 ? Math.floor(hours) : 0;
  const m = Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0;
  return h * 3600 + m * 60;
}

export function formatHoursMinutes(totalMinutes: number): string {
  const safe = Number.isFinite(totalMinutes) && totalMinutes > 0 ? Math.round(totalMinutes) : 0;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h <= 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

export function remainingPlanMinutes(remainingSeconds: number | null): number | null {
  if (remainingSeconds == null || !Number.isFinite(remainingSeconds)) return null;
  return Math.max(0, Math.floor(remainingSeconds / 60));
}

export function hasEnoughPlanSeconds(
  costMinutes: number,
  remainingSeconds: number | null,
  isOwner: boolean,
): boolean {
  if (isOwner) return true;
  if (remainingSeconds == null) return false;
  const need = Math.max(0, costMinutes) * 60;
  return remainingSeconds + 1e-9 >= need;
}

export function trialExample(): {
  minutes: number;
  pages: number;
  meetingMinutes: number;
  quote: CostQuote;
} {
  const pages = Math.floor(TRIAL_MINUTES / DOC_MINUTES_PER_PAGE);
  return {
    minutes: TRIAL_MINUTES,
    pages,
    meetingMinutes: TRIAL_MINUTES,
    quote: quotePlanMinutes(TRIAL_MINUTES),
  };
}

export function priceExampleRows(): PriceExampleRow[] {
  const trial = trialExample();
  return [
    { id: 'doc-1', kind: 'document', pages: 1, minutes: documentPlanMinutes(1), quote: quotePlanMinutes(documentPlanMinutes(1)) },
    { id: 'doc-5', kind: 'document', pages: 5, minutes: documentPlanMinutes(5), quote: quotePlanMinutes(documentPlanMinutes(5)) },
    { id: 'doc-20', kind: 'document', pages: 20, minutes: documentPlanMinutes(20), quote: quotePlanMinutes(documentPlanMinutes(20)) },
    { id: 'doc-100', kind: 'document', pages: 100, minutes: documentPlanMinutes(100), quote: quotePlanMinutes(documentPlanMinutes(100)) },
    { id: 'rec-30', kind: 'recording', audioMinutes: 30, minutes: 30, quote: quotePlanMinutes(30) },
    { id: 'rec-60', kind: 'recording', audioMinutes: 60, minutes: 60, quote: quotePlanMinutes(60) },
    { id: 'live-60', kind: 'live', audioMinutes: 60, minutes: 60, quote: quotePlanMinutes(60) },
    { id: 'trial', kind: 'trial', pages: trial.pages, audioMinutes: trial.meetingMinutes, minutes: trial.minutes, quote: trial.quote },
  ];
}

export function formatQuoteLine(quote: CostQuote): string {
  return `${quote.usdLabel} / ${quote.kyatLabel}`;
}
