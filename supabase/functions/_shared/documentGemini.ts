import { recordUsage } from './usage.ts';

const GEMINI_MODEL = Deno.env.get('GEMINI_DEV_MODEL') ?? 'gemini-2.5-pro';
const RETRY_DELAYS_MS = [2000, 4000];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function tokenDetail(payload: unknown, empty: boolean): Record<string, unknown> {
  const um =
    payload && typeof payload === 'object' && 'usageMetadata' in payload
      ? ((payload as { usageMetadata?: Record<string, number> }).usageMetadata ?? {})
      : {};
  return {
    model: GEMINI_MODEL,
    in_tokens: um.promptTokenCount ?? null,
    out_tokens: um.candidatesTokenCount ?? null,
    thinking_tokens: um.thoughtsTokenCount ?? null,
    empty,
  };
}

export async function callGeminiJson<T>(parts: Array<Record<string, unknown>>): Promise<T> {
  const apiKey = Deno.env.get('VERTEX_AI_API_KEY');
  if (!apiKey) {
    throw new Error('VERTEX_AI_API_KEY is not configured');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
    },
  });

  let lastError: Error = new Error('Gemini request failed');

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`Gemini HTTP ${res.status}`);
        recordUsage({
          provider: 'gemini',
          op: 'generate',
          ok: false,
          error_code: `http_${res.status}`,
        });
        if (attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        recordUsage({
          provider: 'gemini',
          op: 'generate',
          ok: false,
          error_code: `http_${res.status}`,
        });
        throw new Error(`Gemini HTTP ${res.status}`);
      }

      const payload = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: Record<string, number>;
      };
      const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        recordUsage({
          provider: 'gemini',
          op: 'generate',
          ok: false,
          error_code: 'empty',
          detail: tokenDetail(payload, true),
        });
        throw new Error('Gemini returned empty response');
      }

      recordUsage({
        provider: 'gemini',
        op: 'generate',
        ok: true,
        detail: tokenDetail(payload, false),
      });
      return JSON.parse(text) as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
    }
  }

  throw lastError;
}
