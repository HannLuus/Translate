/**
 * Bad-internet helpers: pause uploads while offline, never burn retry budget
 * on a dropped network, and back off after a wifi ↔ mobile switch.
 */

export const RETRY_BACKOFF_MS = [2000, 5000, 10_000, 20_000] as const;
export const RETRY_BACKOFF_STEADY_MS = 30_000;

export function isBrowserOffline(
  nav: { onLine?: boolean } | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  return nav?.onLine === false;
}

export function isOfflineOrNetworkError(err: unknown, offline = isBrowserOffline()): boolean {
  if (offline) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /failed to fetch|network|connection closed|ERR_CONNECTION|offline|Load failed|NetworkError|ERR_INTERNET/i.test(
    msg,
  );
}

/** Delay before the next retry. `retryIndex` is 0 for the first retry. */
export function nextRetryDelayMs(retryIndex: number): number {
  if (retryIndex < 0) return RETRY_BACKOFF_MS[0];
  if (retryIndex < RETRY_BACKOFF_MS.length) return RETRY_BACKOFF_MS[retryIndex];
  return RETRY_BACKOFF_STEADY_MS;
}

/** Offline / network failures are not real failures and must not count. */
export function shouldCountAttempt(opts: { offline: boolean; networkError: boolean }): boolean {
  return !opts.offline && !opts.networkError;
}

export function waitingMinutes(bufferedMs: number): number {
  if (!Number.isFinite(bufferedMs) || bufferedMs <= 0) return 0;
  return Math.max(1, Math.round(bufferedMs / 60_000));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Wait until the browser is online, then honour the remaining back-off. */
export async function waitForOnlineThenBackoff(
  delayMs: number,
  opts?: {
    isOffline?: () => boolean;
    now?: () => number;
    sleepFn?: (ms: number) => Promise<void>;
    shouldStop?: () => boolean;
  },
): Promise<void> {
  const isOffline = opts?.isOffline ?? isBrowserOffline;
  const now = opts?.now ?? Date.now;
  const sleepFn = opts?.sleepFn ?? sleep;
  const shouldStop = opts?.shouldStop ?? (() => false);
  const started = now();
  while (isOffline()) {
    if (shouldStop()) return;
    await sleepFn(250);
  }
  const remaining = delayMs - (now() - started);
  if (remaining > 0 && !shouldStop()) await sleepFn(remaining);
}

export type NetworkBannerKind = 'offline' | 'catching-up' | null;

export function networkBannerText(
  kind: NetworkBannerKind,
  waitingMin: number,
  copy: { offline: string; catchingUp: string },
): string | null {
  if (kind === 'offline') {
    return copy.offline.replace('{min}', String(waitingMin));
  }
  if (kind === 'catching-up') return copy.catchingUp;
  return null;
}
