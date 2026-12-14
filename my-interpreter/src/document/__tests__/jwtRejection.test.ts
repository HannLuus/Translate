import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function fnUrl(name: string): string {
  return pathToFileURL(path.resolve(process.cwd(), '..', 'supabase', 'functions', name, 'index.ts')).href;
}

const originalDeno = (globalThis as Record<string, unknown>).Deno;
const originalFetch = globalThis.fetch;

describe('Edge function JWT rejection', () => {
  beforeEach(() => {
    (globalThis as Record<string, unknown>).Deno = {
      env: {
        get: (key: string) => {
          if (key === 'SUPABASE_URL') return 'https://example.supabase.co';
          if (key === 'SUPABASE_ANON_KEY') return 'anon-key-test';
          if (key === 'VERTEX_AI_API_KEY') return 'vertex-key-test';
          return undefined;
        },
      },
      serve: vi.fn(),
    };
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).Deno = originalDeno;
    globalThis.fetch = originalFetch;
    vi.resetModules();
  });

  it('translate-document-page rejects missing Authorization header with 401', async () => {
    const { handleTranslateDocumentPage } = await import(/* @vite-ignore */ fnUrl('translate-document-page'));
    const req = new Request('http://localhost/translate-document-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_base64: 'abc', mime: 'image/jpeg' }),
    });
    const res = await handleTranslateDocumentPage(req);
    expect(res.status).toBe(401);
  });

  it('translate-document-page rejects invalid JWT with 401', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid jwt' }), { status: 401 }),
    ) as unknown as typeof fetch;

    const { handleTranslateDocumentPage } = await import(/* @vite-ignore */ fnUrl('translate-document-page'));
    const req = new Request('http://localhost/translate-document-page', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer bad.jwt.token',
      },
      body: JSON.stringify({ image_base64: 'abc', mime: 'image/jpeg' }),
    });
    const res = await handleTranslateDocumentPage(req);
    expect(res.status).toBe(401);
  });

  it('translate-document-summary rejects missing Authorization header with 401', async () => {
    const { handleTranslateDocumentSummary } = await import(/* @vite-ignore */ fnUrl('translate-document-summary'));
    const req = new Request('http://localhost/translate-document-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ english_text: 'Hello' }),
    });
    const res = await handleTranslateDocumentSummary(req);
    expect(res.status).toBe(401);
  });

  it('translate-document-summary rejects invalid JWT with 401', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid jwt' }), { status: 401 }),
    ) as unknown as typeof fetch;

    const { handleTranslateDocumentSummary } = await import(/* @vite-ignore */ fnUrl('translate-document-summary'));
    const req = new Request('http://localhost/translate-document-summary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer bad.jwt.token',
      },
      body: JSON.stringify({ english_text: 'Hello' }),
    });
    const res = await handleTranslateDocumentSummary(req);
    expect(res.status).toBe(401);
  });
});
