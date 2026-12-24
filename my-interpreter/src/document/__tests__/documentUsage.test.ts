import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function sharedUrl(name: string): string {
  return pathToFileURL(path.resolve(process.cwd(), '..', 'supabase', 'functions', '_shared', name)).href;
}

const originalDeno = (globalThis as Record<string, unknown>).Deno;
const originalFetch = globalThis.fetch;

describe('document Gemini usage logging', () => {
  const usageRows: unknown[] = [];

  beforeEach(() => {
    usageRows.length = 0;
    (globalThis as Record<string, unknown>).Deno = {
      env: {
        get: (key: string) => {
          if (key === 'SUPABASE_URL') return 'https://example.supabase.co';
          if (key === 'SUPABASE_SERVICE_ROLE_KEY') return 'service-role-test';
          if (key === 'VERTEX_AI_API_KEY') return 'vertex-key-test';
          if (key === 'GEMINI_DEV_MODEL') return 'gemini-2.5-pro';
          return undefined;
        },
      },
    };
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/rest/v1/usage_events')) {
        usageRows.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(null, { status: 201 });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
            usageMetadata: {
              promptTokenCount: 1200,
              candidatesTokenCount: 340,
              thoughtsTokenCount: 80,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('unexpected', { status: 500 });
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).Deno = originalDeno;
    globalThis.fetch = originalFetch;
    vi.resetModules();
  });

  it('writes one gemini generate row with token counts and the current user', async () => {
    const usage = await import(/* @vite-ignore */ sharedUrl('usage.ts'));
    usage.setCurrentUsageUserId('user-doc-1');
    const gemini = await import(/* @vite-ignore */ sharedUrl('documentGemini.ts'));
    const result = await gemini.callGeminiJson([{ text: 'translate this page' }]);
    expect(result).toEqual({ ok: true });
    await vi.waitFor(() => {
      expect(usageRows).toHaveLength(1);
    });
    expect(usageRows[0]).toMatchObject({
      provider: 'gemini',
      op: 'generate',
      ok: true,
      user_id: 'user-doc-1',
      detail: {
        in_tokens: 1200,
        out_tokens: 340,
        thinking_tokens: 80,
      },
    });
  });
});
