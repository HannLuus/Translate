/**
 * Port of createUtteranceDetector from my-interpreter/src/audioCapture.ts.
 * Works on 16 kHz PCM. Speech start ≈150 ms, 300 ms pre-roll, end after 1.2 s
 * silence, 25 s max, ignore < 0.5 s speech.
 */

export const UTTERANCE_SAMPLE_RATE = 16000;
export const SPEECH_ABS_RMS = 0.012;
export const SPEECH_FLOOR_MULTIPLIER = 3;
export const NOISE_WINDOW_MS = 10_000;
export const NOISE_PERCENTILE = 0.2;
export const START_SPEECH_MS = 150;
export const PREROLL_MS = 300;
export const END_SILENCE_MS = 1_200;
export const MAX_UTTERANCE_MS = 25_000;
export const MIN_SPEECH_MS = 500;

export interface UtteranceDetectorConfig {
  sampleRate: number;
  noiseWindowMs: number;
  noisePercentile: number;
  speechAbsRms: number;
  speechFloorMultiplier: number;
  startSpeechMs: number;
  prerollMs: number;
  endSilenceMs: number;
  maxUtteranceMs: number;
  minSpeechMs: number;
}

export interface DetectedUtterance {
  pcm: Int16Array;
  durationMs: number;
  speechMs: number;
  startMs: number;
  endMs: number;
  micRms: number;
}

export interface UtteranceDetectorSnapshot {
  speaking: boolean;
  level: number;
  noiseFloor: number;
  speechThreshold: number;
}

export interface UtteranceDetector {
  push(pcm: Int16Array): DetectedUtterance[];
  flush(): DetectedUtterance[];
  snapshot(): UtteranceDetectorSnapshot;
}

const DEFAULT_UTTERANCE_CONFIG: UtteranceDetectorConfig = {
  sampleRate: UTTERANCE_SAMPLE_RATE,
  noiseWindowMs: NOISE_WINDOW_MS,
  noisePercentile: NOISE_PERCENTILE,
  speechAbsRms: SPEECH_ABS_RMS,
  speechFloorMultiplier: SPEECH_FLOOR_MULTIPLIER,
  startSpeechMs: START_SPEECH_MS,
  prerollMs: PREROLL_MS,
  endSilenceMs: END_SILENCE_MS,
  maxUtteranceMs: MAX_UTTERANCE_MS,
  minSpeechMs: MIN_SPEECH_MS,
};

export function computePcm16Rms(pcm16: Int16Array): number {
  if (pcm16.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < pcm16.length; i++) {
    const v = pcm16[i] / 32768;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / pcm16.length);
}

function concatenateInt16(arrays: Int16Array[]): Int16Array {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function msFromSamples(samples: number, sampleRate: number): number {
  return (samples / sampleRate) * 1000;
}

function samplesFromMs(ms: number, sampleRate: number): number {
  return Math.max(1, Math.round((ms / 1000) * sampleRate));
}

function lowPercentile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(percentile * (sorted.length - 1))));
  return sorted[idx] ?? 0;
}

function copyPcm(pcm: Int16Array): Int16Array {
  const out = new Int16Array(pcm.length);
  out.set(pcm);
  return out;
}

export function createUtteranceDetector(
  partial: Partial<UtteranceDetectorConfig> = {},
): UtteranceDetector {
  const cfg: UtteranceDetectorConfig = { ...DEFAULT_UTTERANCE_CONFIG, ...partial };
  const prerollKeep = samplesFromMs(cfg.prerollMs + cfg.startSpeechMs, cfg.sampleRate);
  const noiseWindowSamples = samplesFromMs(cfg.noiseWindowMs, cfg.sampleRate);

  let elapsedSamples = 0;
  let noiseFloor = 0;
  let lastLevel = 0;
  const noiseFrames: { rms: number; samples: number }[] = [];
  let noiseSamples = 0;

  let preroll: Int16Array[] = [];
  let prerollSamples = 0;

  let inUtterance = false;
  let pendingSpeechSamples = 0;
  let utteranceFrames: Int16Array[] = [];
  let utteranceSamples = 0;
  let utteranceSpeechSamples = 0;
  let silenceSamples = 0;
  let utteranceStartSample = 0;
  let utteranceSumSq = 0;

  function speechThreshold(): number {
    return Math.max(cfg.speechAbsRms, noiseFloor * cfg.speechFloorMultiplier);
  }

  function rememberNoise(rms: number, samples: number) {
    noiseFrames.push({ rms, samples });
    noiseSamples += samples;
    while (noiseSamples > noiseWindowSamples && noiseFrames.length > 1) {
      const dropped = noiseFrames.shift();
      if (!dropped) break;
      noiseSamples -= dropped.samples;
    }
    noiseFloor = lowPercentile(
      noiseFrames.map((f) => f.rms),
      cfg.noisePercentile,
    );
  }

  function pushPreroll(frame: Int16Array) {
    preroll.push(frame);
    prerollSamples += frame.length;
    while (prerollSamples - (preroll[0]?.length ?? 0) >= prerollKeep && preroll.length > 1) {
      const dropped = preroll.shift();
      if (!dropped) break;
      prerollSamples -= dropped.length;
    }
  }

  function resetPending() {
    pendingSpeechSamples = 0;
  }

  function beginUtterance() {
    inUtterance = true;
    const prerollCopy = preroll.map(copyPcm);
    utteranceFrames = prerollCopy;
    utteranceSamples = prerollCopy.reduce((n, f) => n + f.length, 0);
    utteranceSpeechSamples = pendingSpeechSamples;
    silenceSamples = 0;
    utteranceStartSample = Math.max(0, elapsedSamples - utteranceSamples);
    utteranceSumSq = 0;
    for (const frame of utteranceFrames) {
      for (let i = 0; i < frame.length; i++) {
        const v = frame[i] / 32768;
        utteranceSumSq += v * v;
      }
    }
    resetPending();
  }

  function finishUtterance(force: boolean): DetectedUtterance | null {
    if (!inUtterance) return null;
    const speechMs = msFromSamples(utteranceSpeechSamples, cfg.sampleRate);
    const pcm = concatenateInt16(utteranceFrames);
    const durationMs = msFromSamples(pcm.length, cfg.sampleRate);
    const startMs = msFromSamples(utteranceStartSample, cfg.sampleRate);
    const endMs = startMs + durationMs;
    const micRms = pcm.length === 0 ? 0 : Math.sqrt(utteranceSumSq / pcm.length);
    inUtterance = false;
    utteranceFrames = [];
    utteranceSamples = 0;
    utteranceSpeechSamples = 0;
    silenceSamples = 0;
    utteranceSumSq = 0;
    if (!force && speechMs < cfg.minSpeechMs) return null;
    if (speechMs < cfg.minSpeechMs) return null;
    return { pcm, durationMs, speechMs, startMs, endMs, micRms };
  }

  function appendUtteranceFrame(frame: Int16Array, isSpeech: boolean) {
    utteranceFrames.push(frame);
    utteranceSamples += frame.length;
    if (isSpeech) {
      utteranceSpeechSamples += frame.length;
      silenceSamples = 0;
    } else {
      silenceSamples += frame.length;
    }
    for (let i = 0; i < frame.length; i++) {
      const v = frame[i] / 32768;
      utteranceSumSq += v * v;
    }
  }

  function push(pcm: Int16Array): DetectedUtterance[] {
    const frame = copyPcm(pcm);
    const rms = computePcm16Rms(frame);
    lastLevel = rms;
    const threshold = speechThreshold();
    const isSpeech = rms > threshold;
    const emitted: DetectedUtterance[] = [];

    if (!inUtterance) {
      rememberNoise(rms, frame.length);
      pushPreroll(frame);
      if (isSpeech) {
        pendingSpeechSamples += frame.length;
        if (msFromSamples(pendingSpeechSamples, cfg.sampleRate) >= cfg.startSpeechMs) {
          beginUtterance();
        }
      } else {
        resetPending();
      }
    } else {
      appendUtteranceFrame(frame, isSpeech);
      const durationMs = msFromSamples(utteranceSamples, cfg.sampleRate);
      const silenceMs = msFromSamples(silenceSamples, cfg.sampleRate);
      if (silenceMs >= cfg.endSilenceMs || durationMs >= cfg.maxUtteranceMs) {
        const done = finishUtterance(durationMs >= cfg.maxUtteranceMs);
        if (done) emitted.push(done);
        if (durationMs >= cfg.maxUtteranceMs && isSpeech) {
          pendingSpeechSamples = frame.length;
          pushPreroll(frame);
          beginUtterance();
        }
      }
    }

    elapsedSamples += frame.length;
    return emitted;
  }

  function flush(): DetectedUtterance[] {
    const emitted: DetectedUtterance[] = [];
    if (inUtterance) {
      const done = finishUtterance(false);
      if (done) emitted.push(done);
    } else {
      resetPending();
    }
    return emitted;
  }

  function snapshot(): UtteranceDetectorSnapshot {
    return {
      speaking: inUtterance || pendingSpeechSamples > 0,
      level: lastLevel,
      noiseFloor,
      speechThreshold: speechThreshold(),
    };
  }

  return { push, flush, snapshot };
}

export function detectUtterancesFromPcm(
  pcm: Int16Array,
  partial: Partial<UtteranceDetectorConfig> = {},
  frameMs = 20,
): DetectedUtterance[] {
  const cfg: UtteranceDetectorConfig = { ...DEFAULT_UTTERANCE_CONFIG, ...partial };
  const frameSamples = samplesFromMs(frameMs, cfg.sampleRate);
  const detector = createUtteranceDetector(cfg);
  const out: DetectedUtterance[] = [];
  for (let offset = 0; offset < pcm.length; offset += frameSamples) {
    const slice = pcm.subarray(offset, Math.min(pcm.length, offset + frameSamples));
    out.push(...detector.push(slice));
  }
  out.push(...detector.flush());
  return out;
}

export function pcmBytesToInt16(bytes: Uint8Array): Int16Array {
  const samples = Math.floor(bytes.byteLength / 2);
  const out = new Int16Array(samples);
  const view = new DataView(bytes.buffer, bytes.byteOffset, samples * 2);
  for (let i = 0; i < samples; i++) out[i] = view.getInt16(i * 2, true);
  return out;
}

export function int16ToPcmBytes(pcm: Int16Array): Uint8Array {
  const out = new Uint8Array(pcm.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < pcm.length; i++) view.setInt16(i * 2, pcm[i] ?? 0, true);
  return out;
}
