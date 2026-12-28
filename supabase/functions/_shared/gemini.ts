import { getAccessToken, getProjectId } from './googleAuth.ts';
import type { InterpretDiagnostics } from './metrics.ts';
import { recordUsage } from './usage.ts';
import {
  applyTermLock,
  buildTerminologyPrompt,
  parseGlossaryHints,
  type TermLockMap,
} from './terminology.ts';
import {
  refineBurmeseTranscription,
  STT_CONFIDENCE_THRESHOLD,
  transcribeBurmeseDetailed,
  type SttResult,
} from './speech.ts';

import {
  buildMeetingSource,
  chunkLines,
  joinSections,
  parseDiscussion,
  parseJsonObject,
  parseSections,
  renderDiscussion,
  type DiscussionTopic,
  type TranscriptSection,
} from './minutesText.ts';

/** Strong model for paragraph MT + meeting minutes (overridable via secrets). */
const GEMINI_DEV_MODEL = Deno.env.get('GEMINI_DEV_MODEL') ?? 'gemini-2.5-pro';
const VERTEX_MODEL = Deno.env.get('VERTEX_AI_MODEL') ?? 'gemini-2.5-pro';

const GENERATION_CONFIG = {
  temperature: 0.1,
  topP: 0.95,
  candidateCount: 1,
  maxOutputTokens: 16384,
};

/** Minutes and transcripts are long answers; 16k could cut them off half way. */
const LONG_ANSWER_TOKENS = 32768;

const MIN_AUDIO_BYTES = 16000 * 0.5 * 2;
/** Skip Gemini multimodal audio fallback above ~30s (too large / unreliable). */
const GEMINI_AUDIO_FALLBACK_MAX_BYTES = 16000 * 30 * 2;

function isConfidenceRoutingEnabled(): boolean {
  const flag = Deno.env.get('CONFIDENCE_ROUTING');
  return flag !== '0';
}

function isSecondPassRefineEnabled(): boolean {
  const flag = Deno.env.get('SECOND_PASS_REFINE');
  return flag !== '0';
}

// ---------------------------------------------------------------------------
// System instructions
// ---------------------------------------------------------------------------

const AUDIO_INTERPRET_SYSTEM =
  'You are a clinical Burmese-to-English audio interpreter. Your ONLY goal is to convey the sounds heard in the audio into English meaning. ' +
  'You have NO outside knowledge of Burmese news, politics, or health departments.\n\n' +
  'STRICT RULES:\n' +
  '1. Listen ONLY to the sound waves. DO NOT autocomplete or guess based on common phrases.\n' +
  '2. NEVER mention: "Ministry of Health", "COVID-19", "U Zaw Min Tun", or any specific Government Official or Ministry UNLESS those exact specific nouns are spoken with 100% clarity.\n' +
  '3. If the audio is about a storm, stay ONLY on the topic of the storm. If you hear an ambiguous word, DO NOT map it to a health or political term. Map it to the most simple, everyday meaning.\n' +
  '4. Ignore stammers, background noise, or garbled sounds. DO NOT output phonetic babble (like [na] [la] [ta] [ba]). ONLY use phonetic brackets for clear, deliberate proper nouns (like places or names) that you cannot translate.\n' +
  '5. The speaker is giving information TO the listener. Convey the CONCEPT and INTENT, but stay strictly grounded in the audio provided.\n' +
  '6. Output ONLY raw JSON:\n' +
  '  {"burmese":"<literal transcript>","english":"<interpreted meaning>"}';

const BURMESE_TO_ENGLISH_SYSTEM =
  'You are a professional Burmese-to-English meeting interpreter. You receive a complete Burmese passage ' +
  '(typically up to about a minute of speech from a rolling meeting segment). The Burmese may be raw STT ' +
  'without punctuation.\n\n' +
  'Rules:\n' +
  '- Infer sentence boundaries from meaning and translate into natural, fluent English paragraphs.\n' +
  '- Preserve meaning, tone, and register.\n' +
  '- Burmese is SOV: complete thoughts often end with the verb — translate the full passage as a unit, not word-by-word fragments.\n' +
  '- Use prior conversation context only to resolve pronouns/names continuity; do not invent content absent from the current Burmese.\n' +
  '- Fix obvious STT issues silently; do not add speakers or topics that were not said.\n' +
  '- Output ONLY the English translation, no explanations or brackets.';

const ENGLISH_TO_BURMESE_SYSTEM =
  'You are an experienced English-to-Burmese conference interpreter working in a live meeting. ' +
  'Your job is to convey the concept and intent of what was said in natural, clear Burmese — not word-for-word translation.\n\n' +
  'Rules:\n' +
  '- Output ONLY the Burmese interpretation in Burmese script. No romanization, no explanations, no brackets.\n' +
  '- Use natural spoken Burmese that a local listener will understand immediately.\n' +
  '- Match the register: formal English gets formal Burmese with appropriate honorifics.\n' +
  '- Convey the full idea — rephrase freely, but never add content that was not said and never invert the meaning.';

const BURMESE_PUNCTUATION_SYSTEM =
  'You are a Burmese text post-processor. You receive raw unpunctuated Burmese text from a speech-to-text engine and add sentence boundaries only.\n\n' +
  'Rules:\n' +
  '- Add ။ (U+104A) at the end of complete sentences\n' +
  '- Add ၊ (U+104B) for clause-level pauses where natural\n' +
  '- Do NOT change any words, only add punctuation marks\n' +
  '- Do NOT translate or rephrase anything\n' +
  '- If the input is a sentence fragment (no complete thought), return it as-is with no punctuation added\n' +
  '- Output only the punctuated Burmese text, nothing else';

export type RecentContextPair = { burmese: string; english: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pcmToWav(pcm16: Uint8Array, sampleRate = 16000): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * bitsPerSample / 8;
  const blockAlign = numChannels * bitsPerSample / 8;
  const dataSize = pcm16.byteLength;
  const buf = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buf);

  v.setUint32(0,  0x52494646, false);
  v.setUint32(4,  36 + dataSize, true);
  v.setUint32(8,  0x57415645, false);
  v.setUint32(12, 0x666d7420, false);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, numChannels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, byteRate, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bitsPerSample, true);
  v.setUint32(36, 0x64617461, false);
  v.setUint32(40, dataSize, true);
  new Uint8Array(buf).set(pcm16, 44);
  return new Uint8Array(buf);
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

function buildUserMessage(
  currentText: string,
  meetingContextStr?: string | null,
  recentConversation?: RecentContextPair[],
): string {
  const trimmed = currentText.trim();
  const parts: string[] = [];

  if (recentConversation?.length) {
    const lines = recentConversation.map(
      (p) => `[Burmese]: ${p.burmese.trim()}\n[English]: ${p.english.trim()}`,
    );
    parts.push('Recent conversation:\n' + lines.join('\n'));
  }

  if (meetingContextStr?.trim()) {
    parts.push(`Meeting briefing & glossary:\n${meetingContextStr.trim()}`);
  }

  if (parts.length === 0) return trimmed;
  return parts.join('\n\n') + `\n\nCurrent Burmese passage to translate:\n${trimmed}`;
}

function buildTranslationContext(
  meetingContext?: string | null,
  termLock?: TermLockMap,
): string | null {
  const hints = parseGlossaryHints(meetingContext);
  const terminology = buildTerminologyPrompt(hints, termLock);
  if (!terminology && !meetingContext?.trim()) return meetingContext ?? null;
  if (!terminology) return meetingContext ?? null;
  return [meetingContext?.trim(), terminology].filter(Boolean).join('\n\n');
}

function getVertexRegion(): string {
  return Deno.env.get('VERTEX_AI_REGION') ?? 'us-central1';
}

interface VertexPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

interface VertexContent {
  role: string;
  parts: VertexPart[];
}

interface VertexGenerateRequest {
  contents: VertexContent[];
  systemInstruction?: { parts: VertexPart[] };
  generationConfig?: Record<string, unknown>;
}

interface VertexGenerateResponse {
  candidates?: Array<{
    content?: { parts?: VertexPart[] };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
}

interface GenerateOptions {
  /** Override the model (used by the translation safety net). */
  model?: string;
  /** Gemini thinking budget in tokens; 0 = off (Flash only). */
  thinkingBudget?: number;
  maxOutputTokens?: number;
  /** Ask the model for a JSON answer. */
  json?: boolean;
}

/**
 * Cap on Gemini 2.5 "thinking" tokens. Thinking is billed as output and was ~85% of the translation bill
 * (Dec 2026 test: same quality on 10 real meeting segments, 84% cheaper, 3x faster). GEMINI_THINKING_BUDGET=-1
 * restores the model's own dynamic thinking; any other number is the cap (default 1024).
 */
export function defaultThinkingBudget(): number | undefined {
  const raw = Deno.env.get('GEMINI_THINKING_BUDGET');
  if (raw === undefined || raw.trim() === '') return 1024;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.floor(n);
}

async function vertexGenerateContent(
  contents: VertexContent[],
  systemInstruction?: string | null,
  opts: GenerateOptions = {},
): Promise<{ text: string; blockReason?: string; finishReason?: string }> {
  const apiKey = Deno.env.get('VERTEX_AI_API_KEY');
  const model = opts.model ?? (apiKey ? GEMINI_DEV_MODEL : VERTEX_MODEL);

  let url: string;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (apiKey) {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  } else {
    const region = getVertexRegion();
    const projectId = getProjectId();
    url = `https://${region}-aiplatform.googleapis.com/v1/projects/${projectId}/locations/${region}/publishers/google/models/${model}:generateContent`;
    headers['Authorization'] = `Bearer ${await getAccessToken()}`;
  }

  const generationConfig: Record<string, unknown> = { ...GENERATION_CONFIG };
  if (opts.maxOutputTokens) generationConfig.maxOutputTokens = opts.maxOutputTokens;
  if (opts.json) generationConfig.responseMimeType = 'application/json';
  const thinkingBudget = opts.thinkingBudget ?? defaultThinkingBudget();
  if (thinkingBudget !== undefined) {
    generationConfig.thinkingConfig = { thinkingBudget };
  }
  const body = {
    contents,
    generationConfig,
  } as VertexGenerateRequest;
  if (systemInstruction?.trim()) {
    body.systemInstruction = { parts: [{ text: systemInstruction.trim() }] };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    const apiLabel = apiKey ? 'Gemini API' : 'Vertex AI';
    recordUsage({ provider: 'gemini', op: 'generate', ok: false, error_code: `http_${res.status}` });
    throw new Error(`${apiLabel} error ${res.status}: ${errText}`);
  }

  const data = (await res.json()) as VertexGenerateResponse;
  const blockReason = data.promptFeedback?.blockReason;
  const candidate = data.candidates?.[0];
  const finishReason = candidate?.finishReason;
  const text = candidate?.content?.parts?.[0]?.text ?? '';
  const um = (data as { usageMetadata?: Record<string, number> }).usageMetadata ?? {};
  recordUsage({
    provider: 'gemini',
    op: 'generate',
    ok: !blockReason && (finishReason === 'STOP' || (finishReason === 'MAX_TOKENS' && !!text)),
    error_code: blockReason ?? (finishReason && finishReason !== 'STOP' ? finishReason : null),
    detail: {
      model,
      in_tokens: um.promptTokenCount ?? null,
      out_tokens: um.candidatesTokenCount ?? null,
      thinking_tokens: um.thoughtsTokenCount ?? null,
      empty: !text,
    },
  });

  return { text: text.trim(), blockReason, finishReason };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /429|quota|Quota exceeded|resource_exhausted|rate limit|RESOURCE_EXHAUSTED|too many requests/i.test(msg);
}

const RETRY_DELAYS_MS = [2000, 4000, 8000];

export interface InterpretPipelineResult {
  burmeseText: string;
  englishText: string;
  termLock: TermLockMap;
  diagnostics: Omit<InterpretDiagnostics, 'latencyMs' | 'emptyOutput'>;
}

async function translateBurmeseToEnglish(
  burmeseText: string,
  meetingContext?: string | null,
  termLock: TermLockMap = {},
  recentContext?: RecentContextPair[],
): Promise<{ englishText: string; termLock: TermLockMap }> {
  const context = buildTranslationContext(meetingContext, termLock);
  let englishText: string;
  try {
    englishText = (await translateWithGemini(burmeseText, true, context, recentContext)).trim();
  } catch (primaryErr) {
    // Safety net (2026-11-27 outage): Pro returned MAX_TOKENS-with-nothing / PROHIBITED_CONTENT
    // and the whole segment failed. Retry once on Flash with thinking off; if that also fails,
    // still return the Burmese so the meeting keeps flowing.
    const reason = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    console.warn('[translate] primary model failed, trying fallback model:', reason);
    try {
      englishText = (await translateWithGemini(burmeseText, true, context, recentContext, {
        model: TRANSLATE_FALLBACK_MODEL,
        thinkingBudget: 0,
      })).trim();
      recordUsage({ provider: 'gemini', op: 'translate_fallback', ok: true, error_code: reason.slice(0, 60) });
    } catch (fallbackErr) {
      const why = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
      console.warn('[translate] fallback model failed too; returning Burmese only:', why);
      recordUsage({ provider: 'gemini', op: 'translate_fallback', ok: false, error_code: why.slice(0, 60) });
      return { englishText: TRANSLATION_UNAVAILABLE, termLock };
    }
  }
  const hints = parseGlossaryHints(meetingContext);
  return applyTermLock(burmeseText, englishText, hints, termLock);
}

const TRANSLATE_FALLBACK_MODEL = Deno.env.get('TRANSLATE_FALLBACK_MODEL') ?? 'gemini-2.5-flash';
const TRANSLATION_UNAVAILABLE = '[Translation unavailable for this part — see the Burmese text]';

export async function restoreBurmesePunctuation(
  rawTranscript: string,
  recentBurmese?: string,
): Promise<string> {
  const trimmed = rawTranscript?.trim() ?? '';
  if (!trimmed) return rawTranscript;

  try {
    let userMessage = trimmed;
    if (recentBurmese?.trim()) {
      userMessage = `Recent Burmese context:\n${recentBurmese.trim()}\n\nRaw transcript to punctuate:\n${trimmed}`;
    }

    const contents: VertexContent[] = [{ role: 'user', parts: [{ text: userMessage }] }];
    const { text: out, blockReason } = await vertexGenerateContent(contents, BURMESE_PUNCTUATION_SYSTEM);

    if (blockReason || !out?.trim()) return rawTranscript;
    return out.trim();
  } catch (err) {
    console.warn('[interpret] Burmese punctuation restoration failed, using raw transcript:', err);
    return rawTranscript;
  }
}

async function runGeminiAudioFallback(
  audioBytes: Uint8Array,
  meetingContext?: string | null,
): Promise<{ burmeseText: string; englishText: string }> {
  const wavBytes = pcmToWav(audioBytes);
  const audioBase64 = bytesToBase64(wavBytes);

  let systemPrompt = AUDIO_INTERPRET_SYSTEM;
  if (meetingContext?.trim()) {
    systemPrompt += '\n\nIMPORTANT MEETING CONTEXT & GLOSSARY:\n' +
      'The following information is provided to help you correctly spell and identify names, acronyms, and industry terms that might be spoken in the audio.\n' +
      'RULE: Use this to guide your transcription of difficult words, BUT DO NOT hallucinate these terms if they are not actually spoken.\n' +
      '---\n' +
      meetingContext.trim() +
      '\n---';
  }

  const textPart = 'Listen to this Burmese audio clip. Transcribe what was said, then interpret it. STAY RIGIDLY GROUNDED in the audio. DO NOT hallucinate common phrases or news reports. If a word is unclear, use phonetic brackets [like this]. DO NOT add ANY outside information.';
  const contents: VertexContent[] = [{
    role: 'user',
    parts: [
      { inlineData: { mimeType: 'audio/wav', data: audioBase64 } },
      { text: textPart },
    ],
  }];

  const maxAttempts = 1 + RETRY_DELAYS_MS.length;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      if (attempt > 0) {
        await delay(RETRY_DELAYS_MS[attempt - 1]);
        console.warn(`[vertex] Retry ${attempt}/${maxAttempts - 1} after rate limit`);
      }

      const { text: raw, blockReason, finishReason } = await vertexGenerateContent(contents, systemPrompt);

      if (blockReason) throw new Error(`Vertex blocked: ${blockReason}`);
      if (finishReason === 'MAX_TOKENS' && raw) {
        console.warn('[interpret] Response truncated (MAX_TOKENS); returning partial result');
      } else if (finishReason && finishReason !== 'STOP') {
        throw new Error(`Vertex stopped with reason: ${finishReason}`);
      }
      if (!raw) return { burmeseText: '', englishText: '' };

      try {
        const json = raw.replace(/^```[a-z]*\n?/i, '').replace(/```$/, '').trim();
        const parsed = JSON.parse(json) as { burmese?: string; english?: string };
        return {
          burmeseText: (parsed.burmese ?? '').trim(),
          englishText: (parsed.english ?? '').trim(),
        };
      } catch {
        return { burmeseText: '', englishText: raw };
      }
    } catch (e) {
      lastError = e;
      if (attempt === maxAttempts - 1 || !isRetryableError(e)) throw e;
    }
  }

  throw lastError;
}

export type InterpretPipelineOptions = {
  /** Meeting batch mode: skip second-pass STT and the separate punctuation Gemini call. */
  meetingSegment?: boolean;
};

async function resolveSttResult(
  audioBytes: Uint8Array,
  meetingContext?: string | null,
  skipRefine = false,
): Promise<{ stt: SttResult; secondPassUsed: boolean; sttPath: InterpretDiagnostics['sttPath'] }> {
  let stt = await transcribeBurmeseDetailed(audioBytes, meetingContext);
  let secondPassUsed = false;
  let sttPath: InterpretDiagnostics['sttPath'] = stt.model === 'elevenlabs_scribe'
    ? 'elevenlabs_scribe'
    : 'speech_api';

  const routingEnabled = isConfidenceRoutingEnabled();
  const refineEnabled = !skipRefine && isSecondPassRefineEnabled();

  if (
    routingEnabled &&
    refineEnabled &&
    stt.transcript &&
    stt.confidence < STT_CONFIDENCE_THRESHOLD
  ) {
    stt = await refineBurmeseTranscription(audioBytes, stt, meetingContext);
    secondPassUsed = true;
    sttPath = stt.model === 'elevenlabs_scribe' ? 'elevenlabs_scribe' : 'speech_api_refined';
  }

  return { stt, secondPassUsed, sttPath };
}

/**
 * Burmese audio -> English translation with confidence-aware STT routing.
 * Meeting segments use a slim path: one STT pass + one Gemini MT call (no punctuate pass).
 */
export async function transcribeAndTranslateAudio(
  audioBytes: Uint8Array,
  meetingContext?: string | null,
  termLock: TermLockMap = {},
  recentContext?: RecentContextPair[],
  options: InterpretPipelineOptions = {},
): Promise<InterpretPipelineResult> {
  const meetingSegment = options.meetingSegment === true;

  if (audioBytes.length < MIN_AUDIO_BYTES) {
    return {
      burmeseText: '',
      englishText: '',
      termLock,
      diagnostics: {
        sttConfidence: null,
        sttPath: 'speech_api',
        fallbackReason: null,
        secondPassUsed: false,
      },
    };
  }

  try {
    const { stt, secondPassUsed, sttPath } = await resolveSttResult(
      audioBytes,
      meetingContext,
      meetingSegment,
    );

    if (stt.model === 'groq_whisper' && stt.transcript) {
      return {
        burmeseText: '',
        englishText: `[English] ${stt.transcript.trim()}`,
        termLock,
        diagnostics: {
          sttConfidence: stt.confidence,
          sttPath: 'speech_api',
          fallbackReason: 'english_detected',
          secondPassUsed,
        },
      };
    }

    if (stt.transcript) {
      let burmeseText = stt.transcript.trim();
      if (!meetingSegment) {
        const recentBurmeseContext = recentContext
          ?.slice(-3)
          .map((p) => p.burmese)
          .filter(Boolean)
          .join(' ') || undefined;
        burmeseText = await restoreBurmesePunctuation(burmeseText, recentBurmeseContext);
      }

      const { englishText, termLock: updatedLock } = await translateBurmeseToEnglish(
        burmeseText,
        meetingContext,
        termLock,
        recentContext,
      );

      return {
        burmeseText,
        englishText,
        termLock: updatedLock,
        diagnostics: {
          sttConfidence: stt.confidence,
          sttPath,
          fallbackReason: null,
          secondPassUsed,
        },
      };
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (audioBytes.length > GEMINI_AUDIO_FALLBACK_MAX_BYTES) {
      console.warn('[interpret] STT failed on long segment; skipping Gemini audio fallback:', reason);
      throw err instanceof Error ? err : new Error(reason);
    }
    console.warn('[interpret] Burmese Speech API path failed, falling back to Gemini audio:', reason);

    try {
      const fallback = await runGeminiAudioFallback(audioBytes, meetingContext);
      return {
        ...fallback,
        termLock,
        diagnostics: {
          sttConfidence: null,
          sttPath: 'gemini_audio_fallback',
          fallbackReason: reason,
          secondPassUsed: false,
        },
      };
    } catch (fallbackErr) {
      throw fallbackErr;
    }
  }

  // STT succeeded but found no speech — do not run Gemini audio (it hallucinates on silence/noise).
  return {
    burmeseText: '',
    englishText: '',
    termLock,
    diagnostics: {
      sttConfidence: 0,
      sttPath: 'speech_api',
      fallbackReason: 'empty_stt_transcript',
      secondPassUsed: false,
    },
  };
}

const NAME_RULES =
  'NAMES: each line shows the name of the connected computer. Several people can share one computer in a meeting room, ' +
  'so when the words make clear that somebody else is talking (they are addressed by name, they introduce themselves, ' +
  'they answer their own question), do not credit the computer owner: use the right name if it is certain, otherwise "Speaker in the room". ' +
  'Correct misheard names, places, brands and product terms using the meeting context. Never invent a name, number or date, and never add a year that was not said.\n';

const MEETING_MINUTES_SYSTEM =
  'You are an expert meeting secretary. You receive the full bilingual Burmese–English transcript of a business meeting ' +
  '(machine-transcribed and machine-translated, so it contains errors and repetition). Write professional minutes that a ' +
  'person who was not there can understand and act on.\n\n' +
  'STYLE: plain business English, short complete sentences, concrete facts (who, what, how many, how much, when). ' +
  'No filler such as "the team discussed various matters". Cover the WHOLE meeting from the first line to the last with equal care.\n' +
  NAME_RULES + '\n' +
  'TASKS:\n' +
  '1. executiveSummary: 3–6 sentences capturing purpose and outcomes.\n' +
  '2. discussion: the record of the meeting, split by topic in the order discussed (usually 5–12 topics). Each topic has a short ' +
  'specific title, 2–7 bullet points (one idea each, at most 2 sentences, with the speaker\'s name in "speaker" when it matters who said it, ' +
  'otherwise leave "speaker" out) and an "outcome" of one sentence when something was concluded (omit it if nothing was). ' +
  'Do not repeat the speaker\'s name at the start of "text".\n' +
  '3. decisions: concrete decisions stated or clearly agreed.\n' +
  '4. actionItems: array of objects {"task":"...","owner":"...","due":"..."}. Take owner from the attendee names in the meeting context when said (omit owner if not stated). Set due ONLY when a date or day was actually said in the meeting — never invent a due date (omit due if not stated).\n' +
  '5. openQuestions: unresolved questions or follow-ups.\n' +
  '6. keyPoints: 3–8 bullets of the most important takeaways, not a repeat of the decisions.\n\n' +
  'OUTPUT: Reply with ONLY valid JSON, no markdown:\n' +
  '{"executiveSummary":"...","discussion":[{"topic":"...","points":[{"speaker":"...","text":"..."}],"outcome":"..."}],"decisions":["..."],' +
  '"actionItems":[{"task":"...","owner":"...","due":"..."}],"openQuestions":["..."],"keyPoints":["..."]}';

const READABLE_TRANSCRIPT_SYSTEM =
  'You are a professional transcript editor. You receive one part of a business meeting that was machine-transcribed from Burmese ' +
  'and English and machine-translated. Turn it into a clean transcript that reads well and makes sense to someone who was not there.\n\n' +
  'RULES:\n' +
  '1. Keep the order and everything of substance: every fact, number, name, question, answer, objection, promise and reason. This is an edited transcript, not a summary.\n' +
  '2. Remove noise: false starts, repeated words and sentences, "yes yes", "okay", greetings, microphone checks, and stray remarks that have nothing to do with the discussion (often mis-heard speech).\n' +
  '3. Join the broken pieces of one person\'s thought into complete, clear sentences in plain business English. Fix obvious translation errors using the Burmese original.\n' +
  '4. If a passage cannot be understood, leave it out, or write [unclear] when something important is clearly missing. Never guess.\n' +
  '5. Split into sections by topic. Each section has a short specific heading, a one-sentence "gist", and the turns in order. Start a new turn when the speaker changes. Write turns in the first person, as the speaker said it.\n' +
  '6. "PREVIOUS LINES" are only there for context: do not output them.\n' +
  NAME_RULES + '\n' +
  'OUTPUT: Reply with ONLY valid JSON, no markdown:\n' +
  '{"sections":[{"heading":"...","gist":"...","turns":[{"speaker":"...","text":"..."}]}]}';

export type MeetingSegmentInput = {
  burmese?: string;
  english: string;
  segmentIndex?: number;
  /** 'them' | 'you' in listening mode, or the person's name in a bot meeting. */
  speaker?: string;
};

export type ActionItem = {
  task: string;
  owner?: string;
  due?: string;
};

export type MeetingMinutesResult = {
  executiveSummary: string;
  chronologicalRecord: string;
  decisions: string[];
  actionItems: string[];
  actionItemsDetailed?: ActionItem[];
  openQuestions: string[];
  keyPoints: string[];
  cleanedTranscript: string;
  summary: string;
  discussion?: DiscussionTopic[];
};

function asStringArray(v: unknown, max = 20): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).map((s) => s.trim()).slice(0, max);
}

export function formatActionItemLabel(item: ActionItem): string {
  const base = item.owner ? `${item.owner} — ${item.task}` : item.task;
  return item.due ? `${base} (${item.due})` : base;
}

export function parseActionItems(
  v: unknown,
  max = 20,
): { actionItems: string[]; actionItemsDetailed: ActionItem[] } {
  if (!Array.isArray(v)) return { actionItems: [], actionItemsDetailed: [] };
  const detailed: ActionItem[] = [];
  for (const raw of v) {
    if (detailed.length >= max) break;
    if (typeof raw === 'string') {
      const task = raw.trim();
      if (task) detailed.push({ task });
      continue;
    }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const task = typeof obj.task === 'string' ? obj.task.trim() : '';
      if (!task) continue;
      const owner = typeof obj.owner === 'string' && obj.owner.trim() ? obj.owner.trim() : undefined;
      const due = typeof obj.due === 'string' && obj.due.trim() ? obj.due.trim() : undefined;
      detailed.push({
        task,
        ...(owner ? { owner } : {}),
        ...(due ? { due } : {}),
      });
    }
  }
  return {
    actionItems: detailed.map(formatActionItemLabel),
    actionItemsDetailed: detailed,
  };
}

export async function generateMeetingMinutes(
  transcript: string,
  meetingContext?: string | null,
  segments?: MeetingSegmentInput[] | null,
): Promise<MeetingMinutesResult> {
  const trimmed = transcript?.trim() ?? '';
  const segmentBlock = buildMeetingSource(segments ?? []);

  const source = segmentBlock || trimmed;
  if (!source) {
    return {
      executiveSummary: '',
      chronologicalRecord: '',
      decisions: [],
      actionItems: [],
      actionItemsDetailed: [],
      openQuestions: [],
      keyPoints: [],
      cleanedTranscript: '',
      summary: '',
    };
  }

  let systemPrompt = MEETING_MINUTES_SYSTEM;
  if (meetingContext?.trim()) {
    systemPrompt += '\n\nMEETING CONTEXT (glossary / briefing — use to correct names and terms):\n---\n' +
      meetingContext.trim() + '\n---';
  }
  const userMessage =
    'Produce structured meeting minutes from this interpreted meeting transcript. ' +
    'Reflect the real flow of discussion. Output only the JSON object.\n\nTRANSCRIPT:\n\n' + source;
  const contents: VertexContent[] = [{ role: 'user', parts: [{ text: userMessage }] }];

  const parsed = await generateJson(contents, systemPrompt, 'meeting-minutes');
  const discussion = parseDiscussion(parsed.discussion);
  const chronological = renderDiscussion(discussion) ||
    (typeof parsed.chronologicalRecord === 'string' && parsed.chronologicalRecord.trim()) || '';
  const executive = (typeof parsed.executiveSummary === 'string' && parsed.executiveSummary.trim()) ||
    (typeof parsed.summary === 'string' && parsed.summary.trim()) || '';
  if (!chronological && !executive) throw new Error('The minutes came back empty. Please try again.');
  const decisions = asStringArray(parsed.decisions);
  const { actionItems, actionItemsDetailed } = parseActionItems(parsed.actionItems);
  const keyPoints = asStringArray(parsed.keyPoints, 10);
  return {
    executiveSummary: executive || 'Summary unavailable.',
    chronologicalRecord: chronological,
    decisions,
    actionItems,
    actionItemsDetailed,
    openQuestions: asStringArray(parsed.openQuestions),
    keyPoints: keyPoints.length ? keyPoints : [...decisions, ...actionItems].slice(0, 8),
    cleanedTranscript: chronological,
    summary: executive || 'Summary unavailable.',
    ...(discussion.length ? { discussion } : {}),
  };
}

/**
 * One AI call that must return a complete JSON object. An answer that is cut off, empty or broken is asked again;
 * if it still fails the caller gets an error, never half a meeting dressed up as a finished document.
 */
async function generateJson(
  contents: VertexContent[],
  systemPrompt: string,
  label: string,
): Promise<Record<string, unknown>> {
  let badAnswers = 0;
  let rateLimits = 0;
  while (true) {
    try {
      const { text, blockReason, finishReason } = await vertexGenerateContent(contents, systemPrompt, {
        maxOutputTokens: LONG_ANSWER_TOKENS,
        json: true,
      });
      if (blockReason) throw new Error(`Vertex blocked: ${blockReason}`);
      if (finishReason && finishReason !== 'STOP') throw new Error(`The answer was not complete (${finishReason})`);
      return parseJsonObject(text);
    } catch (e) {
      const wait = isRetryableError(e) ? RETRY_DELAYS_MS[rateLimits++] : badAnswers++ < 2 ? 500 : undefined;
      if (wait === undefined) throw e;
      console.warn(`[${label}] retry: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      await delay(wait);
    }
  }
}

/** Edited, readable transcript of the whole meeting, by topic and speaker. Long meetings are done in parts, side by side. */
export async function generateReadableTranscript(
  segments: MeetingSegmentInput[],
  meetingContext?: string | null,
): Promise<TranscriptSection[]> {
  const chunks = chunkLines(segments);
  const context = meetingContext?.trim()
    ? '\n\nMEETING CONTEXT (glossary / briefing — use to correct names and terms):\n---\n' + meetingContext.trim() + '\n---'
    : '';
  const parts: TranscriptSection[][] = new Array(chunks.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, chunks.length) }, async () => {
    while (next < chunks.length) {
      const i = next++;
      const before = i > 0 ? `PREVIOUS LINES:\n${buildMeetingSource(chunks[i - 1].slice(-3))}\n\n` : '';
      const text = `${before}PART ${i + 1} OF ${chunks.length} OF THE MEETING:\n\n${buildMeetingSource(chunks[i])}`;
      const parsed = await generateJson([{ role: 'user', parts: [{ text }] }], READABLE_TRANSCRIPT_SYSTEM + context, 'readable-transcript');
      parts[i] = parseSections(parsed.sections);
    }
  }));
  return joinSections(parts);
}

/** @deprecated Use generateMeetingMinutes */
export async function cleanTranscriptAndSummarize(
  transcript: string,
  meetingContext?: string | null,
): Promise<MeetingMinutesResult> {
  return generateMeetingMinutes(transcript, meetingContext, null);
}

export async function translateWithGemini(
  text: string,
  toEnglish: boolean,
  meetingContextStr?: string | null,
  recentConversation?: RecentContextPair[],
  genOpts: GenerateOptions = {},
): Promise<string> {
  if (!text?.trim()) return '';

  const userMessage = toEnglish
    ? buildUserMessage(text, meetingContextStr, recentConversation)
    : buildUserMessage(text);
  const contents: VertexContent[] = [{ role: 'user', parts: [{ text: userMessage }] }];

  const maxAttempts = 1 + RETRY_DELAYS_MS.length;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      if (attempt > 0) {
        await delay(RETRY_DELAYS_MS[attempt - 1]);
        console.warn(`[vertex] Retry ${attempt}/${maxAttempts - 1} after rate limit`);
      }

      const systemInstruction = toEnglish ? BURMESE_TO_ENGLISH_SYSTEM : ENGLISH_TO_BURMESE_SYSTEM;
      const { text: out, blockReason, finishReason } = await vertexGenerateContent(contents, systemInstruction, genOpts);

      if (blockReason) {
        throw new Error(`Vertex blocked: ${blockReason}`);
      }
      if (finishReason === 'MAX_TOKENS' && out) {
        console.warn('[translate] Response truncated (MAX_TOKENS); returning partial translation');
      } else if (finishReason && finishReason !== 'STOP') {
        throw new Error(`Vertex stopped with reason: ${finishReason}`);
      }

      return out ?? '';
    } catch (e) {
      lastError = e;
      if (attempt === maxAttempts - 1 || !isRetryableError(e)) throw e;
    }
  }

  throw lastError;
}
