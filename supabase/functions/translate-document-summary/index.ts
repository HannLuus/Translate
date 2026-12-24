import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { callGeminiJson } from '../_shared/documentGemini.ts';
import { getUserFromRequest, unauthorized } from '../_shared/supabaseAuth.ts';
import { setCurrentUsageUserId } from '../_shared/usage.ts';

export interface DocumentSummaryResult {
  title: string;
  from: string;
  what_it_is: string;
  main_points: string[];
  what_it_means: string;
  actions_deadlines: string;
  check_with_official: string;
}

function buildSummaryPrompt(englishText: string): string {
  return `Below is the English translation of a Myanmar document. Write a short plain-English briefing for a foreign reader, as JSON:
{"title":"<what this document is, one line>",
 "from":"<issuer or organization named in the text, or 'Not stated in the document'>",
 "what_it_is":"<2-3 sentences describing only what the document contains>",
 "main_points":["<short main points or section headings from the document, max 14>"],
 "what_it_means":"<2-3 sentences: practical meaning strictly based on what is written>",
 "actions_deadlines":"<any actions, dates, fees or deadlines stated in the text; if none, write 'None stated in the document.'>",
 "check_with_official":"<1 sentence on specific terms, codes, or abbreviations to confirm with the issuing office>"}

STRICT RULES:
- Use ONLY facts explicitly written in the document text below.
- Do NOT add outside interpretation, speculation, or regulatory commentary (e.g., do not invent "regulatory alignment" or motives not stated).
- If no actions, dates, or fees appear in the text, actions_deadlines MUST be exactly "None stated in the document."

Text:
${englishText}`;
}

function normalizeSummary(raw: Partial<DocumentSummaryResult>): DocumentSummaryResult {
  const str = (v: unknown, fallback: string) =>
    typeof v === 'string' && v.trim() ? v.trim() : fallback;
  const mainPoints = Array.isArray(raw.main_points)
    ? raw.main_points
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .map((p) => p.trim())
        .slice(0, 14)
    : [];

  return {
    title: str(raw.title, 'Translated Document'),
    from: str(raw.from, 'Not stated in the document'),
    what_it_is: str(raw.what_it_is, 'Translated Myanmar document.'),
    main_points: mainPoints,
    what_it_means: str(raw.what_it_means, 'See the full translation below for details.'),
    actions_deadlines: str(raw.actions_deadlines, 'None stated in the document.'),
    check_with_official: str(
      raw.check_with_official,
      'Confirm any abbreviations, reference numbers, or official terms with the issuing office.',
    ),
  };
}

export async function handleTranslateDocumentSummary(req: Request): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const user = await getUserFromRequest(req);
  if (!user) return unauthorized();
  setCurrentUsageUserId(user.id);

  let body: { english_text?: unknown };
  try {
    body = (await req.json()) as { english_text?: unknown };
  } catch {
    return new Response(JSON.stringify({ error: 'Request body must be valid JSON' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const englishText = typeof body?.english_text === 'string' ? body.english_text.trim() : '';
  if (!englishText) {
    return new Response(JSON.stringify({ error: 'english_text is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const raw = await callGeminiJson<Partial<DocumentSummaryResult>>([
      { text: buildSummaryPrompt(englishText) },
    ]);

    const result = normalizeSummary(raw);
    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Document summary failed';
    console.error('[translate-document-summary] failed:', msg);
    const status = /VERTEX_AI_API_KEY|429/.test(msg) ? 503 : 500;
    return new Response(JSON.stringify({ error: msg }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

if (import.meta.main) {
  Deno.serve(handleTranslateDocumentSummary);
}
