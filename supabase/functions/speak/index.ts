import { requireUserWithBalance } from '../_shared/billing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { synthesizeSpeech } from '../_shared/tts.ts';

/**
 * POST /functions/v1/speak
 * Body: { text: string, language?: 'en-US' | 'my-MM' }
 * Returns: { audioBase64: string | null }  (MP3)
 *
 * Read-aloud endpoint for meeting minutes / translated scripts. The client
 * chunks long documents and calls this once per chunk (synthesizeSpeech caps
 * input at ~4500 bytes), so keep per-request text small.
 */
const MAX_TEXT_CHARS = 5000;

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    const gate = await requireUserWithBalance(req);
    if ('response' in gate) return gate.response;
    const { billing } = gate;

    const body = await req.json() as { text?: unknown; language?: unknown };
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text) {
      return new Response(
        JSON.stringify({ error: 'JSON body must include text' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }
    if (text.length > MAX_TEXT_CHARS) {
      return new Response(
        JSON.stringify({ error: `Text too long (${text.length} chars) — send <= ${MAX_TEXT_CHARS} chars per request` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const language = body.language === 'my-MM' ? 'my-MM' : 'en-US';
    const audioBase64 = await synthesizeSpeech(text, language);
    if (!audioBase64) {
      return new Response(
        JSON.stringify({ error: 'TTS returned no audio' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({ audioBase64, seconds_remaining: billing.secondsRemaining }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Speech synthesis failed';
    console.error('[speak]', err);
    const isQuotaOrKey =
      /429|quota|Quota exceeded|free_tier|billing|GOOGLE_APPLICATION_CREDENTIALS_JSON|TTS error/i.test(msg);
    const status = isQuotaOrKey ? 503 : 500;
    const userMessage = isQuotaOrKey
      ? `TTS quota or config issue. Check Edge Functions → Secrets (GOOGLE_APPLICATION_CREDENTIALS_JSON for TTS). Details: ${msg}`
      : msg;
    return new Response(JSON.stringify({ error: userMessage }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
