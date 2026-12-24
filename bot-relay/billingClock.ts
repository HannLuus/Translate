/** Wall-clock billing for a connected bot. Charge 60 s every 60 s; remainder at the end; minimum 1 minute. */

export type ChargeFn = (seconds: number) => Promise<{ remaining: number | null; insufficient: boolean }>;

export type BillingState = {
  billedSeconds: number;
  inCallStartedAt: number | null;
  lastChargeAt: number | null;
  ended: boolean;
};

export function createBillingState(): BillingState {
  return { billedSeconds: 0, inCallStartedAt: null, lastChargeAt: null, ended: false };
}

export function markInCall(state: BillingState, nowMs: number): void {
  if (state.inCallStartedAt == null) {
    state.inCallStartedAt = nowMs;
    state.lastChargeAt = nowMs;
  }
}

export async function tickBilling(
  state: BillingState,
  nowMs: number,
  charge: ChargeFn,
): Promise<{ charged: number; remaining: number | null; ranOut: boolean }> {
  if (state.ended || state.inCallStartedAt == null || state.lastChargeAt == null) {
    return { charged: 0, remaining: null, ranOut: false };
  }
  if (nowMs - state.lastChargeAt < 60_000) {
    return { charged: 0, remaining: null, ranOut: false };
  }
  const result = await charge(60);
  state.billedSeconds += 60;
  state.lastChargeAt += 60_000;
  const ranOut = result.insufficient || (result.remaining != null && result.remaining <= 0);
  return { charged: 60, remaining: result.remaining, ranOut };
}

export async function finishBilling(
  state: BillingState,
  nowMs: number,
  charge: ChargeFn,
): Promise<{ charged: number; remaining: number | null }> {
  if (state.ended) return { charged: 0, remaining: null };
  state.ended = true;
  if (state.inCallStartedAt == null) {
    const result = await charge(60);
    state.billedSeconds += 60;
    return { charged: 60, remaining: result.remaining };
  }
  const elapsed = Math.max(0, Math.round((nowMs - state.inCallStartedAt) / 1000));
  const target = Math.max(60, elapsed);
  const remainder = Math.max(0, target - state.billedSeconds);
  if (remainder <= 0) return { charged: 0, remaining: null };
  const result = await charge(remainder);
  state.billedSeconds += remainder;
  return { charged: remainder, remaining: result.remaining };
}
