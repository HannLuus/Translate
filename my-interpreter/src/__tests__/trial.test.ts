import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../supabase/functions/_shared/supabaseAuth.ts', () => ({
  rest: vi.fn(),
  serviceClient: vi.fn(),
}));

const trialModuleUrl = new URL('../../../supabase/functions/_shared/trial.ts', import.meta.url).href;

describe('trial email normalization & defaults', () => {
  it('normalizes gmail dots, +tag, case, and googlemail.com', async () => {
    const { normalizeEmailForTrial } = (await import(
      /* @vite-ignore */ trialModuleUrl
    )) as { normalizeEmailForTrial: (email: string) => string };
    expect(normalizeEmailForTrial('  Alice.Smith+work@Gmail.com ')).toBe('alicesmith@gmail.com');
    expect(normalizeEmailForTrial('a.l.i.c.e+test123@googlemail.com')).toBe('alice@gmail.com');
    expect(normalizeEmailForTrial('alice@gmail.com')).toBe('alice@gmail.com');
  });

  it('preserves dots and +tag for non-gmail domains while lowercasing', async () => {
    const { normalizeEmailForTrial } = (await import(
      /* @vite-ignore */ trialModuleUrl
    )) as { normalizeEmailForTrial: (email: string) => string };
    expect(normalizeEmailForTrial('Alice.Smith+work@Example.COM')).toBe('alice.smith+work@example.com');
  });

  it('defaults TRIAL_SECONDS to 1800 when Deno env is absent', async () => {
    const { getTrialSeconds } = (await import(
      /* @vite-ignore */ trialModuleUrl
    )) as { getTrialSeconds: () => number };
    expect(getTrialSeconds()).toBe(1800);
  });
});
