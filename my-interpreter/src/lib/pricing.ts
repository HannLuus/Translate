export interface HourPack {
  id: '1h' | '5h' | '10h' | '25h';
  hours: number;
  label: string;
  listUsd: number;
  launchUsd: number;
  listKyat: number;
  launchKyat: number;
  badge?: string;
}

export const TRIAL_MINUTES = 30;
export const DOC_MINUTES_PER_PAGE = 2;
export const PACK_VALIDITY_MONTHS = 12;
export const LAUNCH_OFFER_ACTIVE = true;

export const HOUR_PACKS: readonly HourPack[] = [
  {
    id: '1h',
    hours: 1,
    label: '1 hour',
    listUsd: 3.9,
    launchUsd: 3,
    listKyat: 16_000,
    launchKyat: 12_000,
  },
  {
    id: '5h',
    hours: 5,
    label: '5 hours',
    listUsd: 16.9,
    launchUsd: 13,
    listKyat: 65_000,
    launchKyat: 50_000,
    badge: 'Popular',
  },
  {
    id: '10h',
    hours: 10,
    label: '10 hours',
    listUsd: 31,
    launchUsd: 24,
    listKyat: 117_000,
    launchKyat: 90_000,
  },
  {
    id: '25h',
    hours: 25,
    label: '25 hours',
    listUsd: 71.5,
    launchUsd: 55,
    listKyat: 260_000,
    launchKyat: 200_000,
    badge: 'Best value',
  },
] as const;

export function calcDiscountPercent(listPrice: number, launchPrice: number): number {
  if (listPrice <= 0 || launchPrice >= listPrice) return 0;
  return Math.round(((listPrice - launchPrice) / listPrice) * 100);
}

export function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? `US$${amount}` : `US$${amount.toFixed(2)}`;
}

export function formatKyat(amount: number): string {
  return `${amount.toLocaleString('en-US')} Ks`;
}
