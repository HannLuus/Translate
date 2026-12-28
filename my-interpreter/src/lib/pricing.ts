export const TRIAL_MINUTES = 30;
export const DOC_MINUTES_PER_PAGE = 2;
export const PACK_VALIDITY_MONTHS = 12;

export const MIN_ORDER_HOURS = 1;
export const MAX_ORDER_HOURS = 500;
export const DEFAULT_ORDER_HOURS = 5;
export const QUICK_HOUR_OPTIONS = [1, 5, 20, 50, 100] as const;

export const NORMAL_USD_PER_HOUR = 5;
export const NORMAL_KYAT_PER_HOUR = 25_000;

export interface PriceTier {
  from: number;
  to: number;
  usdPerHour: number;
  kyatPerHour: number;
}

export const PRICE_TIERS: readonly PriceTier[] = [
  { from: 1, to: 50, usdPerHour: 5, kyatPerHour: 25_000 },
  { from: 51, to: 100, usdPerHour: 4.5, kyatPerHour: 22_500 },
  { from: 101, to: 500, usdPerHour: 4, kyatPerHour: 20_000 },
] as const;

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
