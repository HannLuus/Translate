import { assertEquals } from 'jsr:@std/assert@1';
import { transcribeAndTranslateAudio } from './gemini.ts';
import { transcribeBurmeseDetailed } from './speech.ts';

async function makeTestServiceAccountJson(): Promise<string> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey));
  let bin = '';
  for (const b of pkcs8) bin += String.fromCharCode(b);
  const b64 = btoa(bin).match(/.{1,64}/g)!.join('\n');
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
  return JSON.stringify({
    client_email: 'test@example.iam.gserviceaccount.com',
    private_key: pem,
    project_id: 'test-project',
  });
}

function fakeAudioBytes(seconds = 1): Uint8Array {
  return new Uint8Array(16000 * 2 * seconds);
}

Deno.test('Pro MAX_TOKENS + empty triggers Flash fallback with thinkingBudget 0', async () => {
  const origFetch = globalThis.fetch;
  const origVertexKey = Deno.env.get('VERTEX_AI_API_KEY');
  const origElKey = Deno.env.get('ELEVENLABS_API_KEY');
  const origSupaUrl = Deno.env.get('SUPABASE_URL');

  Deno.env.set('VERTEX_AI_API_KEY', 'test-gemini-key');
  Deno.env.set('ELEVENLABS_API_KEY', 'test-el-key');
  Deno.env.delete('SUPABASE_URL');

  const geminiCalls: Array<{ url: string; body: Record<string, unknown> }> = [];

  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('api.elevenlabs.io')) {
      return Promise.resolve(
        new Response(JSON.stringify({ text: 'မင်္ဂလာပါ', language_probability: 0.95 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      geminiCalls.push({ url, body });
      if (url.includes('gemini-2.5-pro')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '' }] } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.includes('gemini-2.5-flash')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Hello' }] } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
    }
    return Promise.reject(new Error(`Unexpected fetch: ${url}`));
  }) as typeof fetch;

  try {
    const result = await transcribeAndTranslateAudio(fakeAudioBytes(), null, {}, undefined, {
      meetingSegment: true,
    });
    assertEquals(result.burmeseText, 'မင်္ဂလာပါ');
    assertEquals(result.englishText, 'Hello');
    assertEquals(geminiCalls.length, 2);
    assertEquals(geminiCalls[0].url.includes('gemini-2.5-pro'), true);
    assertEquals(geminiCalls[1].url.includes('gemini-2.5-flash'), true);
    const genCfg = geminiCalls[1].body.generationConfig as { thinkingConfig?: { thinkingBudget?: number } };
    assertEquals(genCfg?.thinkingConfig?.thinkingBudget, 0);
  } finally {
    globalThis.fetch = origFetch;
    if (origVertexKey !== undefined) Deno.env.set('VERTEX_AI_API_KEY', origVertexKey);
    else Deno.env.delete('VERTEX_AI_API_KEY');
    if (origElKey !== undefined) Deno.env.set('ELEVENLABS_API_KEY', origElKey);
    else Deno.env.delete('ELEVENLABS_API_KEY');
    if (origSupaUrl !== undefined) Deno.env.set('SUPABASE_URL', origSupaUrl);
  }
});

Deno.test('Flash failure returns placeholder line without throwing', async () => {
  const origFetch = globalThis.fetch;
  const origVertexKey = Deno.env.get('VERTEX_AI_API_KEY');
  const origElKey = Deno.env.get('ELEVENLABS_API_KEY');
  const origSupaUrl = Deno.env.get('SUPABASE_URL');

  Deno.env.set('VERTEX_AI_API_KEY', 'test-gemini-key');
  Deno.env.set('ELEVENLABS_API_KEY', 'test-el-key');
  Deno.env.delete('SUPABASE_URL');

  globalThis.fetch = ((input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('api.elevenlabs.io')) {
      return Promise.resolve(
        new Response(JSON.stringify({ text: 'မင်္ဂလာပါ', language_probability: 0.95 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('gemini-2.5-pro')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('gemini-2.5-flash')) {
      return Promise.resolve(new Response('Internal error', { status: 500 }));
    }
    return Promise.reject(new Error(`Unexpected fetch: ${url}`));
  }) as typeof fetch;

  try {
    const result = await transcribeAndTranslateAudio(fakeAudioBytes(), null, {}, undefined, {
      meetingSegment: true,
    });
    assertEquals(result.burmeseText, 'မင်္ဂလာပါ');
    assertEquals(result.englishText, '[Translation unavailable for this part — see the Burmese text]');
  } finally {
    globalThis.fetch = origFetch;
    if (origVertexKey !== undefined) Deno.env.set('VERTEX_AI_API_KEY', origVertexKey);
    else Deno.env.delete('VERTEX_AI_API_KEY');
    if (origElKey !== undefined) Deno.env.set('ELEVENLABS_API_KEY', origElKey);
    else Deno.env.delete('ELEVENLABS_API_KEY');
    if (origSupaUrl !== undefined) Deno.env.set('SUPABASE_URL', origSupaUrl);
  }
});

Deno.test('ElevenLabs quota_exceeded pauses ElevenLabs for 15 minutes on subsequent calls', async () => {
  const origFetch = globalThis.fetch;
  const origElKey = Deno.env.get('ELEVENLABS_API_KEY');
  const origSa = Deno.env.get('GOOGLE_APPLICATION_CREDENTIALS_JSON');
  const origSupaUrl = Deno.env.get('SUPABASE_URL');

  Deno.env.set('ELEVENLABS_API_KEY', 'test-el-key');
  Deno.env.set('GOOGLE_APPLICATION_CREDENTIALS_JSON', await makeTestServiceAccountJson());
  Deno.env.delete('SUPABASE_URL');

  let elevenLabsCalls = 0;
  let googleSpeechCalls = 0;

  globalThis.fetch = ((input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('api.elevenlabs.io')) {
      elevenLabsCalls++;
      return Promise.resolve(
        new Response(JSON.stringify({ detail: { status: 'quota_exceeded', message: 'quota_exceeded' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('oauth2.googleapis.com/token')) {
      return Promise.resolve(
        new Response(JSON.stringify({ access_token: 'fake-google-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('speech.googleapis.com')) {
      googleSpeechCalls++;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            results: [{ alternatives: [{ transcript: 'မင်္ဂလာပါ', confidence: 0.9 }] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    return Promise.reject(new Error(`Unexpected fetch: ${url}`));
  }) as typeof fetch;

  try {
    const first = await transcribeBurmeseDetailed(fakeAudioBytes());
    assertEquals(first.transcript, 'မင်္ဂလာပါ');
    assertEquals(elevenLabsCalls, 1);
    assertEquals(googleSpeechCalls, 1);

    const second = await transcribeBurmeseDetailed(fakeAudioBytes());
    assertEquals(second.transcript, 'မင်္ဂလာပါ');
    // Second call must skip ElevenLabs completely and go straight to Google.
    assertEquals(elevenLabsCalls, 1);
    assertEquals(googleSpeechCalls, 2);
  } finally {
    globalThis.fetch = origFetch;
    if (origElKey !== undefined) Deno.env.set('ELEVENLABS_API_KEY', origElKey);
    else Deno.env.delete('ELEVENLABS_API_KEY');
    if (origSa !== undefined) Deno.env.set('GOOGLE_APPLICATION_CREDENTIALS_JSON', origSa);
    else Deno.env.delete('GOOGLE_APPLICATION_CREDENTIALS_JSON');
    if (origSupaUrl !== undefined) Deno.env.set('SUPABASE_URL', origSupaUrl);
  }
});
