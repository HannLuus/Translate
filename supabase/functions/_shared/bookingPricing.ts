export const USD_PER_HOUR = 7.2;
export const KYAT_PER_HOUR = 36_000;

export function hoursToSeconds(hours: number): number {
  return Math.round(hours * 3600 * 1000) / 1000;
}