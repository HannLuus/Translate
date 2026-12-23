import type { CaptureMode } from './types';

const DESKTOP_NO_AUDIO_MESSAGE =
  'No audio in shared tab. Stop and start again: when the browser asks what to share, choose the Teams tab and check "Share tab audio" (or "Share system audio") so the app can hear the meeting.';

export const SAMPLE_RATE_TARGET = 16000;

const SAMPLE_RATE_CAPTURE = 48000;

// Worklet sends ~85ms frames (4096 samples at 48kHz).
const FRAME_SAMPLES = 4096;
const FRAME_MS = (FRAME_SAMPLES / SAMPLE_RATE_CAPTURE) * 1000; // ≈ 85 ms

/** Default rolling segment length for batch interpretation (~1 minute). Shorter segments
 *  process faster (less STT/MT work) so the queue keeps up with live speech while still
 *  maintaining ~3 min lag via queued segments. */
export const SEGMENT_MS = 60_000;
/** Audio overlap carried into the next segment so boundaries are not lost. */
export const SEGMENT_OVERLAP_MS = 5_000;
/** Emit a shorter final segment on stop if at least this much speech was buffered. */
export const MIN_FINAL_SEGMENT_MS = 5_000;

const MIN_FINAL_FRAMES = Math.ceil(MIN_FINAL_SEGMENT_MS / FRAME_MS);

// ---------------------------------------------------------------------------
// Audio helpers
// ---------------------------------------------------------------------------

export function floatTo16BitPcm(float32: Float32Array): Int16Array {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return int16;
}

/** Downsample 16-bit PCM to 16 kHz mono (required by edge functions / Speech API). */
export function downsampleTo16khz(int16AtSrcRate: Int16Array, srcSampleRate: number): Int16Array {
  if (srcSampleRate <= SAMPLE_RATE_TARGET) {
    return int16AtSrcRate;
  }
  const ratio = srcSampleRate / SAMPLE_RATE_TARGET;
  const outLen = Math.floor(int16AtSrcRate.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = i * ratio;
    const idx = Math.floor(srcIdx);
    const frac = srcIdx - idx;
    const a = int16AtSrcRate[idx] ?? 0;
    const b = int16AtSrcRate[Math.min(idx + 1, int16AtSrcRate.length - 1)] ?? 0;
    out[i] = Math.round(a + frac * (b - a));
  }
  return out;
}

function downsampleFrom48k(int16At48k: Int16Array): Int16Array {
  return downsampleTo16khz(int16At48k, SAMPLE_RATE_CAPTURE);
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

export const DEFAULT_SILENCE_RMS_THRESHOLD = 0.008;

/** Compute normalized RMS (0..1) of 16-bit signed PCM audio. */
export function computePcm16Rms(pcm16: ArrayBuffer | Int16Array): number {
  const samples = pcm16 instanceof Int16Array ? pcm16 : new Int16Array(pcm16);
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / 32768;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

/** True when a 16-bit PCM segment is below the silence RMS gate. */
export function isSilentPcm16(
  pcm16: ArrayBuffer | Int16Array,
  threshold = DEFAULT_SILENCE_RMS_THRESHOLD,
): boolean {
  return computePcm16Rms(pcm16) < threshold;
}

/** Open the user's microphone with echo cancellation / noise suppression / AGC for the "You" channel. */
export async function getSelfMicStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

function tailFrames(frames: Int16Array[], count: number): Int16Array[] {
  if (count <= 0 || frames.length === 0) return [];
  return frames.slice(Math.max(0, frames.length - count));
}

// ---------------------------------------------------------------------------
// Stream capture
// ---------------------------------------------------------------------------

export async function getCaptureStream(mode: CaptureMode): Promise<MediaStream> {
  if (mode === 'upload_recording') {
    throw new Error('Upload recording mode does not use live capture. Choose a file and Start.');
  }
  if (mode === 'desktop') {
    // A web page may not tick "Share tab audio" itself (browser security rule), so steer Chrome instead:
    // open the picker on the Tab list, ask for audio (the Teams desktop app still works via Entire screen + system audio),
    // and keep this app's own tab out of the list. Unknown keys are ignored by browsers that lack them.
    const constraints = {
      video: { displaySurface: 'browser' },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
      preferCurrentTab: false,
    } as unknown as DisplayMediaStreamOptions;
    const stream = await navigator.mediaDevices.getDisplayMedia(constraints);
    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error(DESKTOP_NO_AUDIO_MESSAGE);
    }
    return stream;
  }
  if (mode === 'record_meeting') {
    const { stream } = await getRecordMeetingCapture();
    return stream;
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

/**
 * Tab audio = other participants (Teams output). Mic = your voice.
 * Both are mixed so the saved recording is a full two-way meeting.
 */
export async function getRecordMeetingCapture(): Promise<{
  stream: MediaStream;
  cleanup: () => void;
}> {
  const tabStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  if (tabStream.getAudioTracks().length === 0) {
    tabStream.getTracks().forEach((t) => t.stop());
    throw new Error(DESKTOP_NO_AUDIO_MESSAGE);
  }

  let micStream: MediaStream;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    tabStream.getTracks().forEach((t) => t.stop());
    throw new Error(
      'Microphone access is required to record your side of the conversation. Allow the mic when the browser asks, then click Start recording again.',
    );
  }

  const mixContext = new AudioContext({ sampleRate: SAMPLE_RATE_CAPTURE });
  if (mixContext.state === 'suspended') {
    try {
      await mixContext.resume();
    } catch {
      /* ignore */
    }
  }

  const destination = mixContext.createMediaStreamDestination();
  const tabSource = mixContext.createMediaStreamSource(new MediaStream(tabStream.getAudioTracks()));
  const micSource = mixContext.createMediaStreamSource(micStream);
  tabSource.connect(destination);
  micSource.connect(destination);

  const mixedTrack = destination.stream.getAudioTracks()[0];
  if (!mixedTrack) {
    tabStream.getTracks().forEach((t) => t.stop());
    micStream.getTracks().forEach((t) => t.stop());
    await mixContext.close();
    throw new Error('Could not combine tab audio with your microphone.');
  }

  const tracks: MediaStreamTrack[] = [mixedTrack, ...tabStream.getVideoTracks()];
  const stream = new MediaStream(tracks);

  const cleanup = () => {
    tabStream.getTracks().forEach((t) => t.stop());
    micStream.getTracks().forEach((t) => t.stop());
    try {
      tabSource.disconnect();
      micSource.disconnect();
      void mixContext.close();
    } catch {
      /* ignore */
    }
  };

  return { stream, cleanup };
}

export interface SegmentCallback {
  (pcm16khz: ArrayBuffer, meta: { segmentIndex: number; durationMs: number }): void;
}

export type CaptureStallReason = 'track_ended' | 'audio_context_suspended';

export interface CaptureSegmentOptions {
  segmentMs?: number;
  overlapMs?: number;
  onStall?: (reason: CaptureStallReason) => void;
  /** Skip emitting segments whose RMS is below silenceRmsThreshold (used for "You" mic channel). */
  skipSilent?: boolean;
  silenceRmsThreshold?: number;
}

const WORKLET_URL = new URL(
  `${import.meta.env.BASE_URL}audio-processor.worklet.js`,
  import.meta.url
).href;

/**
 * Continuous capture that closes rolling ~1-minute PCM segments with overlap.
 * Capture keeps running while prior segments are translated (durable client queue).
 */
export async function captureAudioSegments(
  stream: MediaStream,
  onSegment: SegmentCallback,
  options: CaptureSegmentOptions = {},
): Promise<() => void> {
  if (stream.getAudioTracks().length === 0) throw new Error(DESKTOP_NO_AUDIO_MESSAGE);

  const segmentFrames = Math.ceil((options.segmentMs ?? SEGMENT_MS) / FRAME_MS);
  const overlapFrames = Math.ceil((options.overlapMs ?? SEGMENT_OVERLAP_MS) / FRAME_MS);

  const audioContext = new AudioContext({ sampleRate: SAMPLE_RATE_CAPTURE });
  if (audioContext.state === 'suspended') {
    try {
      await audioContext.resume();
    } catch {
      /* ignore — may resume on user gesture */
    }
  }
  await audioContext.audioWorklet.addModule(WORKLET_URL);

  const source = audioContext.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(audioContext, 'capture-processor', {
    processorOptions: { frameSize: FRAME_SAMPLES },
  });

  let stopped = false;
  let stalled = false;
  let frames: Int16Array[] = [];
  let segmentIndex = 0;

  function emitSegment(closingFrames: Int16Array[], keepOverlap: boolean) {
    if (closingFrames.length === 0) return;
    const pcm = concatenateInt16(closingFrames);
    const durationMs = Math.round((pcm.length / SAMPLE_RATE_TARGET) * 1000);
    if (keepOverlap) {
      frames = tailFrames(closingFrames, overlapFrames);
    } else {
      frames = [];
    }
    if (options.skipSilent && isSilentPcm16(pcm, options.silenceRmsThreshold)) {
      return;
    }
    const index = ++segmentIndex;
    onSegment(pcm.buffer.slice(0) as ArrayBuffer, { segmentIndex: index, durationMs });
  }

  function notifyStall(reason: CaptureStallReason) {
    if (stopped || stalled) return;
    stalled = true;
    options.onStall?.(reason);
  }

  node.port.onmessage = (e: MessageEvent<{ frame: Float32Array }>) => {
    if (stopped || stalled) return;

    const int16_16k = downsampleFrom48k(floatTo16BitPcm(e.data.frame));
    frames.push(int16_16k);

    if (frames.length >= segmentFrames) {
      emitSegment(frames, true);
    }
  };

  // Avoid feeding mic into speakers (feedback risk); worklet still receives via port.
  source.connect(node);

  const onContextState = () => {
    if (audioContext.state === 'suspended') {
      notifyStall('audio_context_suspended');
    }
  };
  audioContext.addEventListener('statechange', onContextState);

  const onTrackEnded = () => notifyStall('track_ended');
  stream.getTracks().forEach((t) => t.addEventListener('ended', onTrackEnded, { once: true }));

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (frames.length >= MIN_FINAL_FRAMES) {
      emitSegment(frames, false);
    } else {
      frames = [];
    }
    try {
      audioContext.removeEventListener('statechange', onContextState);
      node.disconnect();
      source.disconnect();
      void audioContext.close();
    } catch {
      /* ignore teardown errors */
    }
  };

  return stop;
}

/** @deprecated Prefer captureAudioSegments for meeting interpretation. Kept for short reply capture if needed. */
export async function captureAudioChunks(
  stream: MediaStream,
  onChunk: (pcm16khz: ArrayBuffer) => void,
): Promise<() => void> {
  // Thin wrapper: emit ~20s max chunks without pause VAD (simple time slices).
  return captureAudioSegments(
    stream,
    (pcm) => onChunk(pcm),
    { segmentMs: 20_000, overlapMs: 350 },
  );
}

// ---------------------------------------------------------------------------
// Speech-triggered "You" capture (task 19). captureAudioSegments stays for "them".
// ---------------------------------------------------------------------------

export const UTTERANCE_SAMPLE_RATE = SAMPLE_RATE_TARGET;
export const SPEECH_ABS_RMS = 0.012;
export const SPEECH_FLOOR_MULTIPLIER = 3;
export const NOISE_WINDOW_MS = 10_000;
export const NOISE_PERCENTILE = 0.2;
export const START_SPEECH_MS = 150;
export const PREROLL_MS = 300;
export const END_SILENCE_MS = 1_200;
export const MAX_UTTERANCE_MS = 25_000;
export const MIN_SPEECH_MS = 500;
export const ECHO_MIC_RATIO = 2.0;
export const ECHO_THEM_LOUD_RMS = 0.012;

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

/**
 * Pure voice-activity detector. Feed 16 kHz PCM chunks; it returns finished
 * utterances. Noise floor is frozen while an utterance is open so a long
 * monologue is not treated as the new "quiet".
 */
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
  let pendingSpeechFrames: Int16Array[] = [];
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
    pendingSpeechFrames = [];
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
        pendingSpeechFrames.push(frame);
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
          pendingSpeechFrames = [frame];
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

/** Run the detector over a whole 16 kHz buffer (used by tests). */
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

export interface EchoGuardInput {
  themRms: number;
  micRms: number;
  bleedMicRms: number | null;
  themLoudRms?: number;
  micRatio?: number;
}

export type EchoGuardDecision =
  | { drop: false; reason: 'meeting_quiet' | 'louder_than_bleed' | 'no_bleed_yet' }
  | { drop: true; reason: 'echo' };

/**
 * Drop an utterance only when the meeting audio was loud AND the mic is not
 * clearly louder than the learned speaker-bleed. Quiet meetings never drop.
 */
export function decideEchoGuard(input: EchoGuardInput): EchoGuardDecision {
  const themLoud = input.themLoudRms ?? ECHO_THEM_LOUD_RMS;
  const ratio = input.micRatio ?? ECHO_MIC_RATIO;
  if (input.themRms < themLoud) {
    return { drop: false, reason: 'meeting_quiet' };
  }
  if (input.bleedMicRms == null || input.bleedMicRms <= 0) {
    return { drop: false, reason: 'no_bleed_yet' };
  }
  if (input.micRms >= ratio * input.bleedMicRms) {
    return { drop: false, reason: 'louder_than_bleed' };
  }
  return { drop: true, reason: 'echo' };
}

export interface BleedEstimator {
  observe(themRms: number, micRms: number): void;
  getBleedMicRms(): number | null;
}

/** Learn mic level while only the meeting audio is playing (speaker bleed). */
export function createBleedEstimator(): BleedEstimator {
  let bleedMicRms: number | null = null;
  return {
    observe(themRms: number, micRms: number) {
      if (themRms < ECHO_THEM_LOUD_RMS) return;
      if (bleedMicRms == null) {
        // First loud meeting frames: only learn if the mic is not already shouting.
        if (micRms < 0.08) bleedMicRms = Math.max(micRms, 0.0001);
        return;
      }
      if (micRms < ECHO_MIC_RATIO * bleedMicRms) {
        bleedMicRms = bleedMicRms * 0.9 + micRms * 0.1;
      }
    },
    getBleedMicRms() {
      return bleedMicRms;
    },
  };
}

export interface SpeechUtteranceMeta {
  durationMs: number;
  speechMs: number;
  micRms: number;
  themRms: number;
  droppedAsEcho: boolean;
  capturedAt: number;
}

export interface CaptureSpeechOptions {
  themStream?: MediaStream | null;
  onLevel?: (info: { micRms: number; speaking: boolean }) => void;
  onStall?: (reason: CaptureStallReason) => void;
  onShortDrop?: () => void;
}

/**
 * Mic capture that emits one PCM buffer per spoken utterance.
 * Optional themStream is metered in the same windows for the echo guard.
 */
export async function captureSpeechUtterances(
  micStream: MediaStream,
  onUtterance: (pcm16khz: ArrayBuffer, meta: SpeechUtteranceMeta) => void,
  options: CaptureSpeechOptions = {},
): Promise<() => void> {
  if (micStream.getAudioTracks().length === 0) {
    throw new Error('No microphone audio for your voice.');
  }

  const audioContext = new AudioContext({ sampleRate: SAMPLE_RATE_CAPTURE });
  if (audioContext.state === 'suspended') {
    try {
      await audioContext.resume();
    } catch {
      /* ignore */
    }
  }
  await audioContext.audioWorklet.addModule(WORKLET_URL);

  const micSource = audioContext.createMediaStreamSource(micStream);
  const micNode = new AudioWorkletNode(audioContext, 'capture-processor', {
    processorOptions: { frameSize: FRAME_SAMPLES },
  });

  const detector = createUtteranceDetector();
  const bleed = createBleedEstimator();
  let stopped = false;
  let stalled = false;
  let latestThemRms = 0;
  let utteranceThemSum = 0;
  let utteranceThemCount = 0;
  let utteranceMicSum = 0;
  let utteranceMicCount = 0;
  let wasSpeaking = false;

  let themSource: MediaStreamAudioSourceNode | null = null;
  let themNode: AudioWorkletNode | null = null;
  const themTracks = options.themStream?.getAudioTracks() ?? [];
  if (themTracks.length > 0) {
    themSource = audioContext.createMediaStreamSource(new MediaStream(themTracks));
    themNode = new AudioWorkletNode(audioContext, 'capture-processor', {
      processorOptions: { frameSize: FRAME_SAMPLES },
    });
    themNode.port.onmessage = (e: MessageEvent<{ frame: Float32Array }>) => {
      if (stopped || stalled) return;
      latestThemRms = computePcm16Rms(downsampleFrom48k(floatTo16BitPcm(e.data.frame)));
    };
    themSource.connect(themNode);
  }

  function notifyStall(reason: CaptureStallReason) {
    if (stopped || stalled) return;
    stalled = true;
    options.onStall?.(reason);
  }

  function emitDetected(utterances: DetectedUtterance[]) {
    for (const utt of utterances) {
      const themRms = utteranceThemCount > 0 ? utteranceThemSum / utteranceThemCount : latestThemRms;
      const micRms = utteranceMicCount > 0 ? utteranceMicSum / utteranceMicCount : utt.micRms;
      const decision = decideEchoGuard({
        themRms,
        micRms,
        bleedMicRms: bleed.getBleedMicRms(),
      });
      const pcm = copyPcm(utt.pcm);
      onUtterance(pcm.buffer.slice(0) as ArrayBuffer, {
        durationMs: Math.round(utt.durationMs),
        speechMs: Math.round(utt.speechMs),
        micRms,
        themRms,
        droppedAsEcho: decision.drop,
        capturedAt: Date.now(),
      });
      utteranceThemSum = 0;
      utteranceThemCount = 0;
      utteranceMicSum = 0;
      utteranceMicCount = 0;
    }
  }

  micNode.port.onmessage = (e: MessageEvent<{ frame: Float32Array }>) => {
    if (stopped || stalled) return;
    const pcm = downsampleFrom48k(floatTo16BitPcm(e.data.frame));
    const before = detector.snapshot();
    const emitted = detector.push(pcm);
    const after = detector.snapshot();
    options.onLevel?.({ micRms: after.level, speaking: after.speaking });

    if (after.speaking) {
      utteranceThemSum += latestThemRms;
      utteranceThemCount += 1;
      utteranceMicSum += after.level;
      utteranceMicCount += 1;
    } else {
      bleed.observe(latestThemRms, after.level);
    }

    if (emitted.length > 0) {
      emitDetected(emitted);
    } else if (wasSpeaking && !after.speaking && emitted.length === 0) {
      options.onShortDrop?.();
      utteranceThemSum = 0;
      utteranceThemCount = 0;
      utteranceMicSum = 0;
      utteranceMicCount = 0;
    }
    wasSpeaking = after.speaking;
    void before;
  };

  micSource.connect(micNode);

  const onContextState = () => {
    if (audioContext.state === 'suspended') notifyStall('audio_context_suspended');
  };
  audioContext.addEventListener('statechange', onContextState);
  const onTrackEnded = () => notifyStall('track_ended');
  micStream.getAudioTracks().forEach((t) => t.addEventListener('ended', onTrackEnded, { once: true }));

  const stop = () => {
    if (stopped) return;
    stopped = true;
    const leftover = detector.flush();
    if (leftover.length > 0) emitDetected(leftover);
    try {
      audioContext.removeEventListener('statechange', onContextState);
      micNode.disconnect();
      micSource.disconnect();
      themNode?.disconnect();
      themSource?.disconnect();
      void audioContext.close();
    } catch {
      /* ignore teardown errors */
    }
  };

  return stop;
}
