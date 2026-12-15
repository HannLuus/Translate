import { requireUserWithBalance } from '../_shared/billing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { transcribeEnglish } from '../_shared/speech.ts';
import { translateWithGemini } from '../_shared/gemini.ts';
import { synthesizeSpeech } from '../_shared/tts.ts';

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    const gate = await requireUserWithBalance(req);
    if ('response' in gate) return gate.response;
    const { billing } = gate;

    const arrayBuffer = await req.arrayBuffer();
    const audioBytes = new Uint8Array(arrayBuffer);

    if (!audioBytes.length) {
      return new Response(
        JSON.stringify({ error: 'Request body must be raw audio bytes' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const englishText = await transcribeEnglish(audioBytes);
    if (!englishText) {
      return new Response(
        JSON.stringify({
          englishText: '',
          burmeseText: '',
          audioBase64: null,
          seconds_remaining: billing.secondsRemaining,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const burmeseText = await translateWithGemini(englishText, false);
    const audioBase64 = await synthesizeSpeech(burmeseText, 'my-MM');

    return new Response(
      JSON.stringify({
        englishText,
        burmeseText,
        audioBase64,
        seconds_remaining: billing.secondsRemaining,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Response audio failed';
    console.error('[response-audio]', err);
    const isQuotaOrKey =
      /429|quota|Quota exceeded|free_tier|billing|GOOGLE_APPLICATION_CREDENTIALS_JSON|VERTEX_AI_REGION|Vertex AI error/i.test(msg);
    const status = isQuotaOrKey ? 503 : 500;
    const userMessage = isQuotaOrKey
      ? 'Translation quota or Vertex AI config. Ensure GOOGLE_APPLICATION_CREDENTIALS_JSON and VERTEX_AI_REGION (e.g. us-central1) are set in Edge Functions → Secrets; service account needs Vertex AI User role.'
      : msg;
    return new Response(JSON.stringify({ error: userMessage }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
