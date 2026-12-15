import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetValidAccessToken = vi.fn<() => Promise<string | null>>();

vi.mock('../lib/supabase', () => ({
  getValidAccessToken: () => mockGetValidAccessToken(),
}));

import {
  interpretSegment,
  isAuthError,
  isNoBalanceError,
  onServerBalanceUpdate,
  responseTranslate,
  speakText,
} from '../api';

describe('api.ts server billing & auth', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockGetValidAccessToken.mockReset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('rejects with 401 ApiError when user has no session token', async () => {
    mockGetValidAccessToken.mockResolvedValue(null);
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await expect(responseTranslate('Hello')).rejects.toSatisfy((err: unknown) => isAuthError(err));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends user JWT in Authorization header (not anon key)', async () => {
    mockGetValidAccessToken.mockResolvedValue('user-jwt-123');
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ audioBase64: 'abc', seconds_remaining: 95 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const updates: Array<number | null> = [];
    const unsub = onServerBalanceUpdate((s) => updates.push(s));
    const audio = await speakText('Hello', 'en-US');
    unsub();

    expect(audio).toBe('abc');
    expect(updates).toEqual([95]);
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer user-jwt-123');
  });

  it('does not retry 402 in interpretSegment and throws isNoBalanceError', async () => {
    mockGetValidAccessToken.mockResolvedValue('user-jwt-123');
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'no_balance' }), {
        status: 402,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const pcm = new ArrayBuffer(64);
    await expect(interpretSegment(pcm)).rejects.toSatisfy((err: unknown) => isNoBalanceError(err));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does not retry 401 in interpretSegment and throws isAuthError', async () => {
    mockGetValidAccessToken.mockResolvedValue('expired-jwt');
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'login_required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const pcm = new ArrayBuffer(64);
    await expect(interpretSegment(pcm)).rejects.toSatisfy((err: unknown) => isAuthError(err));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
