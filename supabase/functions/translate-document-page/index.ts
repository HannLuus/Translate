import { chargeSeconds, requireUserWithBalance } from '../_shared/billing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { callGeminiJson } from '../_shared/documentGemini.ts';

export const PAGE_TRANSLATION_PROMPT = `You are a professional Burmese→English translator. This image is ONE page of a scanned Myanmar document.
Return JSON only:
{"printed_page_number": <integer from the Burmese numeral printed at the top, or null>,
 "blocks": [ {"type":"heading"|"item"|"text", "number": "<item number in Western digits, or empty>",
             "burmese": "<exact Burmese text as written, Unicode>", "english": "<accurate English>"} ]}
Rules: keep every line, in reading order; keep sub-items (e.g. '- BYD SEALION 5 (SUV)') as items with empty number;
text already in English/Latin: copy as is; use standard trade/technical English terms; never invent content; if a word is unreadable write [unclear];
if the page uses legacy Zawgyi font encoding, convert and output standard Unicode Burmese (never Zawgyi).`;

export interface PageBlock {
  type: 'heading' | 'item' | 'text';
  number: string;
  burmese: string;
  english: string;
}

export interface PageTranslationResult {
  printed_page_number: number | null;
  blocks: PageBlock[];
}

function normalizePageResult(raw: Partial<PageTranslationResult>): PageTranslationResult {
  const num =
    typeof raw.printed_page_number === 'number' && Number.isFinite(raw.printed_page_number)
      ? Math.trunc(raw.printed_page_number)
      : null;

  const blocks: PageBlock[] = Array.isArray(raw.blocks)
    ? raw.blocks.map((b) => ({
        type: b?.type === 'heading' || b?.type === 'item' ? b.type : 'text',
        number: typeof b?.number === 'string' ? b.number : b?.number != null ? String(b.number) : '',
        burmese: typeof b?.burmese === 'string' ? b.burmese : '',
        english: typeof b?.english === 'string' ? b.english : '',
      }))
    : [];

  return { printed_page_number: num, blocks };
}

export async function handleTranslateDocumentPage(req: Request): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let billing;
  try {
    const gate = await requireUserWithBalance(req);
    if ('response' in gate) return gate.response;
    billing = gate.billing;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Auth check failed';
    console.error('[translate-document-page] auth/balance failed:', msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body: { image_base64?: unknown; mime?: unknown };
  try {
    body = (await req.json()) as { image_base64?: unknown; mime?: unknown };
  } catch {
    return new Response(JSON.stringify({ error: 'Request body must be valid JSON' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const imageBase64 = typeof body?.image_base64 === 'string' ? body.image_base64.trim() : '';
  const mime = typeof body?.mime === 'string' && body.mime.trim() ? body.mime.trim() : 'image/jpeg';

  if (!imageBase64) {
    return new Response(JSON.stringify({ error: 'image_base64 is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const raw = await callGeminiJson<Partial<PageTranslationResult>>([
      { text: PAGE_TRANSLATION_PROMPT },
      { inline_data: { mime_type: mime, data: imageBase64 } },
    ]);

    const result = normalizePageResult(raw);
    const rawEnv = Deno.env.get('DOC_SECONDS_PER_PAGE');
    const parsedEnv = rawEnv ? Number(rawEnv) : 120;
    const docSeconds = Number.isFinite(parsedEnv) && parsedEnv >= 0 ? parsedEnv : 120;

    let secondsRemaining = billing.secondsRemaining;
    if (!billing.owner && docSeconds > 0) {
      const charged = await chargeSeconds(billing.user.id, docSeconds, 'document_page');
      secondsRemaining = charged.seconds_remaining;
    }

    return new Response(JSON.stringify({ ...result, seconds_remaining: secondsRemaining }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Page translation failed';
    console.error('[translate-document-page] failed:', msg);
    const status = /VERTEX_AI_API_KEY|429/.test(msg) ? 503 : 500;
    return new Response(JSON.stringify({ error: msg }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

if (import.meta.main) {
  Deno.serve(handleTranslateDocumentPage);
}
