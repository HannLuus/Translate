import { chargeSecondsSafe, requireUserWithBalance } from '../_shared/billing.ts';
import { gateInterpretBotRelay } from '../_shared/botRelayAuth.ts';
import { rest } from '../_shared/supabaseAuth.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { transcribeAndTranslateAudio, translateWithGemini } from '../_shared/gemini.ts';
import { transcribeEnglishGroqSelf } from '../_shared/groqStt.ts';
import { decodeImaAdpcmToPcm, IMA_ADPCM_CODEC } from '../_shared/imaAdpcm.ts';
import { createDiagnostics, logInterpretMetrics } from '../_shared/metrics.ts';
import { transcribeEnglish } from '../_shared/speech.ts';
import { synthesizeSpeech } from '../_shared/tts.ts';
import type { TermLockMap } from '../_shared/terminology.ts';

function decodeBase64Header(raw: string | null): string | null {
  if (!raw?.trim()) return null;
  try {
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
}

function parseTermLock(raw: unknown): TermLockMap {
  if (!raw || typeof raw !== 'object') return {};
  const lock: TermLockMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && k.trim()) lock[k.toLowerCase()] = v;
  }
  return lock;
}

function parseTermLockHeader(raw: string | null): TermLockMap {
  const decoded = decodeBase64Header(raw);
  if (!decoded) return {};
  try {
    return parseTermLock(JSON.parse(decoded));
  } catch {
    return {};
  }
}

type RecentContextPair = { burmese: string; english: string };

function parseRecentContext(raw: unknown): RecentContextPair[] {
  if (!Array.isArray(raw)) return [];
  const pairs: RecentContextPair[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as RecentContextPair).burmese === 'string' &&
      typeof (item as RecentContextPair).english === 'string'
    ) {
      pairs.push({
        burmese: (item as RecentContextPair).burmese,
        english: (item as RecentContextPair).english,
      });
    }
  }
  return pairs;
}

function parseRecentContextHeader(raw: string | null): RecentContextPair[] {
  const decoded = decodeBase64Header(raw);
  if (!decoded) return [];
  try {
    return parseRecentContext(JSON.parse(decoded));
  } catch {
    return [];
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  const startedAt = Date.now();

  try {
    const contentType = req.headers.get('content-type') ?? '';
    let jsonBody: {
      audioBase64?: string;
      audioCodec?: string;
      sampleCount?: number;
      meetingContext?: string | null;
      termLock?: unknown;
      recentContext?: unknown;
      mode?: string;
      wantTts?: boolean;
      channel?: string;
      translateToBurmese?: boolean;
      botUserId?: string;
    } | null = null;
    if (contentType.includes('application/json')) {
      jsonBody = await req.json() as typeof jsonBody;
    }

    const botGate = await gateInterpretBotRelay(req, jsonBody);
    if (botGate.kind === 'deny') return botGate.response;

    let billing;
    let skipCharge = false;
    if (botGate.kind === 'bot') {
      billing = botGate.billing;
      skipCharge = true;
    } else {
      const gate = await requireUserWithBalance(req);
      if ('response' in gate) return gate.response;
      billing = gate.billing;
    }

    let audioBytes: Uint8Array;
    let meetingContext: string | null = null;
    let termLock: TermLockMap = {};
    let recentContext: RecentContextPair[] = [];

    let wantTts = false;
    let meetingSegment = false;
    let englishTranscribe = false;
    let channel: 'them' | 'self' = 'them';
    let translateToBurmese = false;

    if (contentType.includes('application/json')) {
      const body = jsonBody ?? {
        audioBase64: undefined,
        audioCodec: undefined,
        sampleCount: undefined,
        meetingContext: undefined,
        termLock: undefined,
        recentContext: undefined,
        mode: undefined,
        wantTts: undefined,
        channel: undefined,
        translateToBurmese: undefined,
      };
      if (!body?.audioBase64 || typeof body.audioBase64 !== 'string') {
        return new Response(
          JSON.stringify({ error: 'JSON body must include audioBase64 (PCM 16 kHz mono)' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      audioBytes = base64ToBytes(body.audioBase64);
      if (body.audioCodec === IMA_ADPCM_CODEC) {
        const declared = typeof body.sampleCount === 'number' ? Math.floor(body.sampleCount) : audioBytes.length * 2;
        const sampleCount = Math.max(0, Math.min(declared, 16000 * 180));
        audioBytes = decodeImaAdpcmToPcm(audioBytes, sampleCount);
      }
      meetingContext = typeof body.meetingContext === 'string' ? body.meetingContext : null;
      termLock = parseTermLock(body.termLock);
      recentContext = parseRecentContext(body.recentContext);
      wantTts = body.wantTts === true;
      meetingSegment = body.mode === 'segment';
      englishTranscribe = body.mode === 'english_transcribe';
      channel = body.channel === 'self' ? 'self' : 'them';
      translateToBurmese = body.translateToBurmese === true;
    } else {
      const arrayBuffer = await req.arrayBuffer();
      audioBytes = new Uint8Array(arrayBuffer);
      meetingContext = decodeBase64Header(req.headers.get('x-meeting-context'));
      termLock = parseTermLockHeader(req.headers.get('x-term-lock'));
      recentContext = parseRecentContextHeader(req.headers.get('x-recent-context'));
      wantTts = req.headers.get('x-want-tts') === '1';
      meetingSegment = req.headers.get('x-interpret-mode') === 'segment';
      englishTranscribe = req.headers.get('x-interpret-mode') === 'english_transcribe';
    }

    if (!audioBytes.length) {
      return new Response(
        JSON.stringify({
          burmeseText: '',
          englishText: '',
          audioBase64: null,
          diagnostics: null,
          termLock: {},
          seconds_remaining: billing.secondsRemaining,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    let burmeseText = '';
    let englishText = '';
    let partialDiagnostics;
    let updatedLock: TermLockMap = termLock;

    if (channel === 'self') {
      const selfRes = await transcribeEnglishGroqSelf(audioBytes, meetingContext);
      englishText = selfRes.dropped ? '' : selfRes.transcript;
      if (englishText && translateToBurmese) {
        try {
          burmeseText = (await translateWithGemini(englishText, false, meetingContext)).trim();
        } catch (err) {
          console.warn('[interpret:self] Optional English->Burmese translation failed:', err);
        }
      }
      partialDiagnostics = {
        sttPath: 'speech_api' as const,
        sttConfidence: selfRes.dropped ? 0 : 0.9,
        fallbackReason: selfRes.dropReason,
        secondPassUsed: false,
      };
    } else if (englishTranscribe) {
      englishText = await transcribeEnglish(audioBytes);
      partialDiagnostics = {
        sttPath: 'speech_api' as const,
        sttConfidence: englishText.trim() ? 0.85 : null,
        fallbackReason: null,
        secondPassUsed: false,
      };
    } else {
      const result = await transcribeAndTranslateAudio(
        audioBytes,
        meetingContext,
        termLock,
        recentContext,
        { meetingSegment },
      );
      burmeseText = result.burmeseText;
      englishText = result.englishText;
      partialDiagnostics = result.diagnostics;
      updatedLock = result.termLock;
    }

    const diagnostics = createDiagnostics(startedAt, partialDiagnostics, burmeseText, englishText);
    logInterpretMetrics(diagnostics);
    console.info('[interpret-path]', JSON.stringify({
      meetingSegment,
      englishTranscribe,
      wantTts,
      ttsSkipped: !wantTts || !englishText,
      latencyMs: diagnostics.latencyMs,
    }));

    const decodedSamples = audioBytes.length / 2;
    const rawSeconds = decodedSamples / 16000;
    // The 5 s credit is for the overlap of the old fixed 60 s windows only. Short pause-cut sentences (room mode) are billed in full.
    const billableSeconds = meetingSegment && rawSeconds > 40 ? Math.max(0, rawSeconds - 5) : rawSeconds;
    const roundedSeconds = Math.round(billableSeconds * 1000) / 1000;
    const modeLabel = meetingSegment
      ? 'segment'
      : englishTranscribe
      ? 'english_transcribe'
      : 'live';

    let secondsRemaining = billing.secondsRemaining;
    // "You" channel is free ONLY while the meeting (them) channel is being charged — otherwise it would be
    // unlimited free English transcription. No meeting charge in the last 3 minutes → charge it like any audio.
    let selfIsFree = false;
    if (channel === 'self' && !billing.owner) {
      try {
        const since = new Date(Date.now() - 3 * 60_000).toISOString();
        const r = await rest(
          `usage_charges?user_id=eq.${encodeURIComponent(billing.user.id)}&reason=in.(interpret:segment,interpret:live)&created_at=gte.${encodeURIComponent(since)}&select=id&limit=1`,
        );
        selfIsFree = r.ok && ((await r.json()) as unknown[]).length > 0;
      } catch {
        selfIsFree = false;
      }
    }
    if (!skipCharge && channel === 'self' && !billing.owner && !selfIsFree && roundedSeconds > 0) {
      secondsRemaining = await chargeSecondsSafe(billing.user.id, roundedSeconds, 'interpret:self', secondsRemaining);
    }
    if (!skipCharge && channel !== 'self' && !billing.owner && roundedSeconds > 0) {
      secondsRemaining = await chargeSecondsSafe(
        billing.user.id,
        roundedSeconds,
        `interpret:${modeLabel}`,
        secondsRemaining,
      );
    }

    if (!englishText && !burmeseText) {
      return new Response(
        JSON.stringify({
          burmeseText: '',
          englishText: '',
          english: '',
          audioBase64: null,
          diagnostics,
          termLock: updatedLock,
          seconds_remaining: secondsRemaining,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    let audioBase64: string | null = null;
    if (wantTts && englishText && channel !== 'self') {
      try {
        audioBase64 = await synthesizeSpeech(englishText, 'en-US');
      } catch (ttsErr) {
        console.warn('[interpret] TTS failed, returning translation without audio:', ttsErr);
      }
    }

    return new Response(
      JSON.stringify({
        burmeseText,
        englishText,
        english: englishText,
        audioBase64,
        diagnostics,
        termLock: updatedLock,
        seconds_remaining: secondsRemaining,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Interpret failed';
    console.error('[interpret]', err);

    const isQuotaOrKey =
      /429|quota|Quota exceeded|free_tier|billing|GOOGLE_APPLICATION_CREDENTIALS_JSON|VERTEX_AI_REGION|VERTEX_AI_API_KEY|VERTEX_AI_PROJECT_ID|Vertex AI error|TTS error/i.test(msg);
    const status = isQuotaOrKey ? 503 : 500;
    const userMessage = isQuotaOrKey
      ? `Vertex AI / config issue. Check Edge Functions → Secrets (VERTEX_AI_API_KEY, VERTEX_AI_PROJECT_ID, VERTEX_AI_REGION, or GOOGLE_APPLICATION_CREDENTIALS_JSON for TTS). Details: ${msg}`
      : msg;

    return new Response(JSON.stringify({ error: userMessage }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
