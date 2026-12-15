import type { SttResult } from './sttTypes.ts';

const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

function pcmToWav(pcm16: Uint8Array, sampleRate = 16000): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * bitsPerSample / 8;
  const blockAlign = numChannels * bitsPerSample / 8;
  const dataSize = pcm16.byteLength;
  const buf = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buf);

  v.setUint32(0, 0x52494646, false);
  v.setUint32(4, 36 + dataSize, true);
  v.setUint32(8, 0x57415645, false);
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

/**
 * English batch STT via Groq Whisper — same batch provider WhisperWarp uses on the VPS.
 * Requires GROQ_API_KEY in Edge Function secrets.
 */
export async function transcribeEnglishGroq(audioBytes: Uint8Array): Promise<SttResult> {
  const apiKey = Deno.env.get('GROQ_API_KEY');
  if (!apiKey?.trim()) {
    throw new Error('GROQ_API_KEY not configured');
  }

  const model = Deno.env.get('GROQ_MODEL') ?? 'whisper-large-v3';
  const prompt = Deno.env.get('GROQ_EN_PROMPT') ?? undefined;
  const wav = pcmToWav(audioBytes);

  const form = new FormData();
  form.append('model', model);
  form.append('language', 'en');
  form.append('response_format', 'json');
  form.append('file', new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }), 'audio.wav');
  if (prompt?.trim()) form.append('prompt', prompt.trim());

  const res = await fetch(GROQ_TRANSCRIBE_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Groq STT error ${res.status}: ${err}`);
  }

  const data = await res.json() as { text?: string };
  const transcript = (data.text ?? '').trim();

  return {
    transcript,
    confidence: transcript ? 0.9 : 0,
    alternatives: transcript ? [{ transcript, confidence: 0.9 }] : [],
    model: 'groq_whisper',
  };
}

export interface GroqVerboseSegment {
  text?: string;
  no_speech_prob?: number;
  avg_logprob?: number;
}

export interface GroqSelfResult {
  transcript: string;
  language: string | null;
  noSpeechProb: number | null;
  avgLogprob: number | null;
  dropped: boolean;
  dropReason: string | null;
}

const HALLUCINATION_PHRASES = new Set([
  'thank you.',
  'thank you',
  'thanks for watching.',
  'thanks for watching',
  'you',
  'bye.',
  'bye',
  'subtitle by',
]);

/**
 * Echo & confidence guard for the "You" (self) channel.
 * Drops empty, non-English, mostly non-Latin script, or low-confidence Whisper output
 * so speaker bleed (Burmese from speakers) or silence hallucinations never appear as "You".
 */
// Everyday English words: real English speech is ~30-60% these; romanised Burmese ("De latwat raunger…") is ~0%.
const COMMON_EN = new Set(('the a an and or but if so to of in on at for from with by about as is are was were be been am ' +
  'i you he she it we they me him her us them my your our their this that these those what which who when where why how ' +
  'not no yes do does did done have has had will would can could should shall may might must let please thank thanks ' +
  'okay ok all any some more most very just also then than there here now today tomorrow next last up down out over ' +
  'agree think know want need see send get go make take give tell say said one two three four five time meeting report ' +
  'good well right sure because after before again into only other new like').split(' '));
export function englishWordShare(text: string): number {
  const toks = text.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean);
  if (toks.length === 0) return 0;
  return toks.filter((t) => COMMON_EN.has(t.replace(/'.*$/, ''))).length / toks.length;
}

const SELF_HALLUCINATIONS = [
  'thank you for watching', 'thanks for watching', 'please subscribe', 'subscribe to my channel',
  'like and subscribe', 'see you next time', 'see you in the next video', 'thank you so much for watching',
  'subtitles by', 'transcribed by', 'amara org',
];
// Only dropped when the WHOLE line is exactly this (a real "Thank you everyone, I agree" must stay).
const SELF_HALLUCINATIONS_EXACT = ['you', 'bye', 'thank you', 'thank you very much', 'okay'];

export function filterSelfChannelTranscript(params: {
  text?: string;
  language?: string;
  segments?: GroqVerboseSegment[];
}): GroqSelfResult {
  const transcript = (params.text ?? '').trim();
  const language = params.language?.trim().toLowerCase() || null;
  const segs = Array.isArray(params.segments) ? params.segments : [];

  let noSpeechProb: number | null = null;
  let avgLogprob: number | null = null;

  const noSpeechVals = segs
    .map((s) => s.no_speech_prob)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (noSpeechVals.length > 0) {
    noSpeechProb = noSpeechVals.reduce((a, b) => a + b, 0) / noSpeechVals.length;
  }

  const logprobVals = segs
    .map((s) => s.avg_logprob)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (logprobVals.length > 0) {
    avgLogprob = logprobVals.reduce((a, b) => a + b, 0) / logprobVals.length;
  }

  const drop = (reason: string): GroqSelfResult => ({
    transcript: '',
    language,
    noSpeechProb,
    avgLogprob,
    dropped: true,
    dropReason: reason,
  });

  if (!transcript) return drop('empty');

  // Well-known Whisper hallucinations on non-speech / foreign audio — never show them as "You".
  const norm = transcript.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (SELF_HALLUCINATIONS_EXACT.includes(norm) || SELF_HALLUCINATIONS.some((h) => norm === h || (norm.length < 60 && norm.includes(h)))) {
    return drop('whisper_hallucination');
  }
  // Romanised Burmese passes Whisper's language check; real English always has everyday words.
  if (norm.split(' ').length >= 5 && englishWordShare(transcript) < 0.12) {
    return drop('not_english_words');
  }

  if (language && language !== 'en' && language !== 'english') {
    return drop(`non_english_language:${language}`);
  }

  const latinLetters = (transcript.match(/[A-Za-z]/g) ?? []).length;
  const myanmarChars = (transcript.match(/[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/g) ?? []).length;
  const nonAsciiLetters = (transcript.match(/[^\x00-\x7F]/g) ?? []).length;
  const totalLetters = latinLetters + nonAsciiLetters;

  if (myanmarChars > 0 && latinLetters / Math.max(1, totalLetters) < 0.7) {
    return drop('mostly_non_english_script');
  }
  if (totalLetters > 0 && latinLetters / totalLetters < 0.6) {
    return drop('mostly_non_english_script');
  }
  if (latinLetters === 0) {
    return drop('no_latin_letters');
  }

  if (noSpeechProb !== null && noSpeechProb > 0.65) {
    return drop('high_no_speech_prob');
  }
  if (avgLogprob !== null && avgLogprob < -1.0) {
    return drop('low_avg_logprob');
  }

  if (
    HALLUCINATION_PHRASES.has(transcript.toLowerCase()) &&
    ((noSpeechProb !== null && noSpeechProb > 0.45) || (avgLogprob !== null && avgLogprob < -0.75))
  ) {
    return drop('low_confidence_hallucination');
  }

  return {
    transcript,
    language,
    noSpeechProb,
    avgLogprob,
    dropped: false,
    dropReason: null,
  };
}

/**
 * English batch STT for the user's own ("You") channel via Groq Whisper verbose_json.
 * Includes meeting context as prompt and applies echo/confidence filtering.
 */
export async function transcribeEnglishGroqSelf(
  audioBytes: Uint8Array,
  meetingContext?: string | null,
): Promise<GroqSelfResult> {
  const apiKey = Deno.env.get('GROQ_API_KEY');
  if (!apiKey?.trim()) {
    throw new Error('GROQ_API_KEY not configured');
  }

  const model = Deno.env.get('GROQ_MODEL') ?? 'whisper-large-v3';
  const envPrompt = Deno.env.get('GROQ_EN_PROMPT')?.trim() ?? '';
  const ctxPrompt = meetingContext?.trim() ? meetingContext.trim().slice(0, 400) : '';
  const combinedPrompt = [envPrompt, ctxPrompt].filter(Boolean).join('. ').slice(0, 500);

  const wav = pcmToWav(audioBytes);
  const form = new FormData();
  form.append('model', model);
  // No forced language: Whisper must DETECT it, so Burmese leaking into the mic is reported as non-English
  // and dropped (forcing 'en' made it invent English like "Thank you for watching.").
  form.append('response_format', 'verbose_json');
  form.append('file', new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }), 'audio.wav');
  if (combinedPrompt) form.append('prompt', combinedPrompt);

  const res = await fetch(GROQ_TRANSCRIBE_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Groq STT error ${res.status}: ${err}`);
  }

  const data = await res.json() as {
    text?: string;
    language?: string;
    segments?: GroqVerboseSegment[];
  };

  return filterSelfChannelTranscript(data);
}
