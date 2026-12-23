/** Envelope correlation and text-duplicate checks for speaker bleed (task 20). */

export const ENVELOPE_WINDOW_MS = 20;
export const MAX_LAG_MS = 400;
export const BLEED_CORRELATION = 0.55;
export const TAB_ACTIVE_FRACTION = 0.5;
export const TEXT_DUP_SIMILARITY = 0.7;
export const TEXT_DUP_MIN_WORDS = 5;
export const TEXT_DUP_WINDOW_MS = 90_000;
export const DEFAULT_SAMPLE_RATE = 16_000;

export interface SpeakerBleedOptions {
  sampleRate?: number;
  windowMs?: number;
  maxLagMs?: number;
  correlationThreshold?: number;
  tabActiveFraction?: number;
}

export interface SpeakerBleedDecision {
  drop: boolean;
  correlation: number;
  lagMs: number;
  tabActiveFraction: number;
  tabQuiet: boolean;
  mixedWithGaps: boolean;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function lowPercentile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(percentile * (sorted.length - 1))));
  return sorted[idx] ?? 0;
}

/** 20 ms RMS envelope of 16-bit PCM (values in 0..1). */
export function rmsEnvelope(
  pcm: Int16Array,
  sampleRate = DEFAULT_SAMPLE_RATE,
  windowMs = ENVELOPE_WINDOW_MS,
): number[] {
  const win = Math.max(1, Math.round((windowMs / 1000) * sampleRate));
  if (pcm.length === 0) return [];
  const out: number[] = [];
  for (let offset = 0; offset < pcm.length; offset += win) {
    const end = Math.min(pcm.length, offset + win);
    let sumSq = 0;
    for (let i = offset; i < end; i++) {
      const v = pcm[i] / 32768;
      sumSq += v * v;
    }
    out.push(Math.sqrt(sumSq / (end - offset)));
  }
  return out;
}

function pearson(a: number[], b: number[], aStart: number, bStart: number, n: number): number {
  if (n < 3) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[aStart + i] ?? 0;
    sumB += b[bStart + i] ?? 0;
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = (a[aStart + i] ?? 0) - meanA;
    const db = (b[bStart + i] ?? 0) - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  if (denA < 1e-12 || denB < 1e-12) return 0;
  return num / Math.sqrt(denA * denB);
}

function bestLagCorrelation(
  mic: number[],
  tab: number[],
  maxLagFrames: number,
): { correlation: number; lagFrames: number } {
  if (mic.length < 3 || tab.length < 3) return { correlation: 0, lagFrames: 0 };
  let best = -1;
  let bestLag = 0;
  const maxLag = Math.min(maxLagFrames, Math.min(mic.length, tab.length) - 3);
  for (let lag = 0; lag <= maxLag; lag++) {
    const len = Math.min(mic.length, tab.length) - lag;
    if (len < 3) break;
    // End-align both streams, then slide by `lag` frames (0-400 ms).
    const micEnd = mic.length;
    const tabEnd = tab.length;
    const delayedMic = pearson(mic, tab, micEnd - len, tabEnd - len - lag, len);
    const delayedTab = lag === 0 ? delayedMic : pearson(mic, tab, micEnd - len - lag, tabEnd - len, len);
    const corr = Math.max(delayedMic, delayedTab);
    if (corr > best) {
      best = corr;
      bestLag = lag;
    }
  }
  return { correlation: best < 0 ? 0 : best, lagFrames: bestLag };
}

function tabNoiseFloor(tabEnvelope: number[]): number {
  return lowPercentile(tabEnvelope, 0.2);
}

function tabActiveMask(tabEnvelope: number[]): boolean[] {
  const floor = tabNoiseFloor(tabEnvelope);
  const gate = Math.max(floor * 2, floor + 0.003, 0.004);
  return tabEnvelope.map((v) => v > gate);
}

function micSpeechMask(micEnvelope: number[]): boolean[] {
  const floor = lowPercentile(micEnvelope, 0.2);
  const gate = Math.max(floor * 3, 0.012);
  return micEnvelope.map((v) => v > gate);
}

/**
 * True when the mic utterance is the meeting audio coming back out of the
 * speakers. Quiet tab audio never counts as bleed. Mixed talk is kept when
 * the mic still has clear speech in the gaps where the tab is quiet.
 */
export function isSpeakerBleed(
  micEnvelope: number[],
  tabEnvelope: number[],
  options: SpeakerBleedOptions = {},
): boolean {
  return decideSpeakerBleed(micEnvelope, tabEnvelope, options).drop;
}

export function decideSpeakerBleed(
  micEnvelope: number[],
  tabEnvelope: number[],
  options: SpeakerBleedOptions = {},
): SpeakerBleedDecision {
  const windowMs = options.windowMs ?? ENVELOPE_WINDOW_MS;
  const maxLagMs = options.maxLagMs ?? MAX_LAG_MS;
  const corrMin = options.correlationThreshold ?? BLEED_CORRELATION;
  const activeMin = options.tabActiveFraction ?? TAB_ACTIVE_FRACTION;
  const maxLagFrames = Math.max(0, Math.round(maxLagMs / windowMs));

  const n = Math.min(micEnvelope.length, tabEnvelope.length);
  const mic = micEnvelope.slice(micEnvelope.length - n);
  const tab = tabEnvelope.slice(tabEnvelope.length - n);
  const active = tabActiveMask(tab);
  const activeCount = active.filter(Boolean).length;
  const tabActiveFraction = n === 0 ? 0 : activeCount / n;
  const tabPeak = tab.reduce((m, v) => Math.max(m, v), 0);
  const tabQuiet = tabActiveFraction <= activeMin || tabPeak < 0.008;

  const speech = micSpeechMask(mic);
  // After the tab goes quiet, speaker bleed can linger for the lag window.
  // Only count mic speech that remains after that hangover as the user talking.
  const hangoverFrames = Math.max(1, Math.round(maxLagMs / windowMs));
  let gapSpeech = 0;
  let quietRun = 0;
  for (let i = 0; i < n; i++) {
    if (!active[i]) {
      quietRun += 1;
      if (quietRun > hangoverFrames && speech[i]) gapSpeech += 1;
    } else {
      quietRun = 0;
    }
  }
  const mixedWithGaps = gapSpeech >= Math.max(3, Math.round(150 / windowMs));

  const { correlation, lagFrames } = bestLagCorrelation(mic, tab, maxLagFrames);
  const lagMs = lagFrames * windowMs;

  if (tabQuiet) {
    return {
      drop: false,
      correlation,
      lagMs,
      tabActiveFraction,
      tabQuiet: true,
      mixedWithGaps,
    };
  }
  if (mixedWithGaps) {
    return {
      drop: false,
      correlation,
      lagMs,
      tabActiveFraction,
      tabQuiet: false,
      mixedWithGaps: true,
    };
  }
  const drop = correlation > corrMin && tabActiveFraction > activeMin;
  return {
    drop,
    correlation: clamp01(correlation),
    lagMs,
    tabActiveFraction,
    tabQuiet: false,
    mixedWithGaps: false,
  };
}

export function pcmFromBuffer(pcm: ArrayBuffer | Int16Array): Int16Array {
  return pcm instanceof Int16Array ? pcm : new Int16Array(pcm);
}

/** Convenience: envelopes from PCM, then the bleed decision. */
export function isSpeakerBleedPcm(
  micPcm: ArrayBuffer | Int16Array,
  tabPcm: ArrayBuffer | Int16Array,
  options: SpeakerBleedOptions = {},
): boolean {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const windowMs = options.windowMs ?? ENVELOPE_WINDOW_MS;
  return isSpeakerBleed(
    rmsEnvelope(pcmFromBuffer(micPcm), sampleRate, windowMs),
    rmsEnvelope(pcmFromBuffer(tabPcm), sampleRate, windowMs),
    options,
  );
}

export function normalizeEnglish(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function englishWords(text: string): string[] {
  const norm = normalizeEnglish(text);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean);
}

/** Overlap / max(word counts). 1 = same bag of words. */
export function wordOverlapSimilarity(a: string, b: string): number {
  const wa = englishWords(a);
  const wb = englishWords(b);
  if (wa.length === 0 || wb.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const w of wb) counts.set(w, (counts.get(w) ?? 0) + 1);
  let overlap = 0;
  for (const w of wa) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      overlap += 1;
      counts.set(w, c - 1);
    }
  }
  return overlap / Math.max(wa.length, wb.length);
}

export interface RecentMeetingLine {
  english: string;
  shownAt: number;
}

/** Drop a mic line when it repeats a recent meeting-audio English line. */
export function isNearDuplicateMicLine(
  micEnglish: string,
  recentMeetingLines: RecentMeetingLine[],
  now = Date.now(),
  windowMs = TEXT_DUP_WINDOW_MS,
): boolean {
  const micWords = englishWords(micEnglish);
  if (micWords.length < TEXT_DUP_MIN_WORDS) return false;
  for (const line of recentMeetingLines) {
    if (now - line.shownAt > windowMs) continue;
    const themWords = englishWords(line.english);
    if (themWords.length < TEXT_DUP_MIN_WORDS) continue;
    if (wordOverlapSimilarity(micEnglish, line.english) > TEXT_DUP_SIMILARITY) {
      return true;
    }
  }
  return false;
}
