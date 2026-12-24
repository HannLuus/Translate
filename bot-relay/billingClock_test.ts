import { assertEquals } from 'jsr:@std/assert@1';
import { createBillingState, finishBilling, markInCall, tickBilling } from './billingClock.ts';

Deno.test('billing charges 60 s every 60 s with a fake clock', async () => {
  const charges: number[] = [];
  const state = createBillingState();
  let now = 1_000_000;
  markInCall(state, now);
  const charge = async (seconds: number) => {
    charges.push(seconds);
    return { remaining: 1000 - charges.reduce((a, b) => a + b, 0), insufficient: false };
  };

  now += 30_000;
  assertEquals((await tickBilling(state, now, charge)).charged, 0);

  now += 30_000;
  assertEquals((await tickBilling(state, now, charge)).charged, 60);

  now += 60_000;
  assertEquals((await tickBilling(state, now, charge)).charged, 60);

  now += 15_000;
  const end = await finishBilling(state, now, charge);
  assertEquals(end.charged, 15);
  assertEquals(charges, [60, 60, 15]);
  assertEquals(state.billedSeconds, 135);
});

Deno.test('billing charges a minimum of 1 minute at the end', async () => {
  const charges: number[] = [];
  const state = createBillingState();
  const start = 5_000;
  markInCall(state, start);
  const charge = async (seconds: number) => {
    charges.push(seconds);
    return { remaining: 500, insufficient: false };
  };
  await finishBilling(state, start + 12_000, charge);
  assertEquals(charges, [60]);
});
