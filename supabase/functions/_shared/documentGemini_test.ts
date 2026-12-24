import { assertEquals } from 'jsr:@std/assert@1';
import { setCurrentUsageUserId } from './usage.ts';

Deno.test('document Gemini call logs usage tokens with stand-in fetch', async () => {
  const usageRows: Array<Record<string, unknown>> = [];
  const originalFetch = globalThis.fetch;
  Deno.env.set('VERTEX_AI_API_KEY', 'vertex-key-test');
  Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-role-test');
  setCurrentUsageUserId('user-doc-deno');

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/rest/v1/usage_events')) {
      usageRows.push(JSON.parse(String(init?.body ?? '{}')));
      return new Response(null, { status: 201 });
    }
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"printed_page_number":1,"blocks":[]}' }] } }],
        usageMetadata: {
          promptTokenCount: 900,
          candidatesTokenCount: 120,
          thoughtsTokenCount: 40,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const { callGeminiJson } = await import('./documentGemini.ts');
    const result = await callGeminiJson<{ printed_page_number: number }>([{ text: 'page' }]);
    assertEquals(result.printed_page_number, 1);
    await new Promise((r) => setTimeout(r, 20));
    assertEquals(usageRows.length, 1);
    assertEquals(usageRows[0].provider, 'gemini');
    assertEquals(usageRows[0].op, 'generate');
    assertEquals(usageRows[0].user_id, 'user-doc-deno');
    const detail = usageRows[0].detail as Record<string, unknown>;
    assertEquals(detail.in_tokens, 900);
    assertEquals(detail.out_tokens, 120);
    assertEquals(detail.thinking_tokens, 40);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
