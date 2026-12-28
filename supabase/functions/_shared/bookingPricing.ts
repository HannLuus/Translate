export const TRIAL_MINUTES = 30;
export const DOC_MINUTES_PER_PAGE = 2;
export const PACK_VALIDITY_MONTHS = 12;
export const PACK_VALIDITY_DAYS = 365;

export const MIN_ORDER_HOURS = 1;
export const MAX_ORDER_HOURS = 500;
export const NORMAL_USD_PER_HOUR = 5;
export const NORMAL_KYAT_PER_HOUR = 25_000;

export interface OrderPriceQuote {
  hours: number;
  usd: number;
  kyat: number;
  listUsd: number;
  listKyat: number;
  savingUsd: number;
  savingKyat: number;
  perHourUsd: number;
  perHourKyat: number;
}

export type ParsedOrderHours =
  | { ok: true; hours: number }
  | { ok: false; reason: 'invalid' | 'too_high' };

const LEGACY_PACK_IDS = new Set(['1h', 'h1', '5h', 'h5', '10h', 'h10', '25h', 'h25']);

export function isLegacyPackId(packId: unknown): boolean {
  if (typeof packId !== 'string') return false;
  return LEGACY_PACK_IDS.has(packId.trim().toLowerCase());
}

export function resolveOrderHours(body: {
  hours?: unknown;
  pack_id?: unknown;
}): { ok: true; hours: number } | { ok: false; error: string } {
  if (isLegacyPackId(body.pack_id)) {
    return { ok: false, error: 'Prices have changed. Please refresh the page.' };
  }
  const parsed = parseOrderHours(body.hours);
  if (!parsed.ok) {
    return {
      ok: false,
      error:
        parsed.reason === 'too_high'
          ? 'Maximum 500 hours per order. Please contact us for larger orders.'
          : 'Please enter a whole number of hours between 1 and 500.',
    };
  }
  return parsed;
}

export function parseOrderHours(raw: unknown): ParsedOrderHours {
  let n: number;
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw)) return { ok: false, reason: 'invalid' };
    n = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return { ok: false, reason: 'invalid' };
    n = Number(trimmed);
    if (!Number.isSafeInteger(n)) return { ok: false, reason: 'invalid' };
  } else {
    return { ok: false, reason: 'invalid' };
  }

  if (n < MIN_ORDER_HOURS) return { ok: false, reason: 'invalid' };
  if (n > MAX_ORDER_HOURS) return { ok: false, reason: 'too_high' };
  return { ok: true, hours: n };
}

export function priceForHours(hours: number): OrderPriceQuote {
  if (!Number.isInteger(hours) || hours < MIN_ORDER_HOURS || hours > MAX_ORDER_HOURS) {
    throw new RangeError(`Hours must be a whole number from ${MIN_ORDER_HOURS} to ${MAX_ORDER_HOURS}`);
  }

  const h1 = Math.min(hours, 50);
  const h2 = Math.max(0, Math.min(hours, 100) - 50);
  const h3 = Math.max(0, hours - 100);

  const totalCents = h1 * 500 + h2 * 450 + h3 * 400;
  const listCents = hours * 500;
  const savingCents = listCents - totalCents;

  const kyat = h1 * 25_000 + h2 * 22_500 + h3 * 20_000;
  const listKyat = hours * 25_000;
  const savingKyat = listKyat - kyat;

  return {
    hours,
    usd: totalCents / 100,
    kyat,
    listUsd: listCents / 100,
    listKyat,
    savingUsd: savingCents / 100,
    savingKyat,
    perHourUsd: Math.round(totalCents / hours) / 100,
    perHourKyat: Math.round(kyat / hours),
  };
}

export function packIdForHours(hours: number): string {
  return `flat_${hours}`;
}

export function formatHoursLabel(hours: number): string {
  const safe = Number.isFinite(hours) ? hours : 0;
  return `${safe} ${safe === 1 ? 'hour' : 'hours'}`;
}

export function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? `US$${amount}` : `US$${amount.toFixed(2)}`;
}

export function formatKyat(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} Ks`;
}

export function usdToZar(usd: number, zarPerUsd = 18.5): number {
  const rate = Number.isFinite(zarPerUsd) && zarPerUsd > 0 ? zarPerUsd : 18.5;
  return Math.round(usd * rate);
}

export function hoursToSeconds(hours: number): number {
  return Math.round(hours * 3600 * 1000) / 1000;
}
