import {
  createUtteranceDetector,
  detectUtterancesFromPcm,
  END_SILENCE_MS,
  MAX_UTTERANCE_MS,
  type DetectedUtterance,
  type UtteranceDetectorConfig,
} from '../audioCapture';

/**
 * Far-field room tuning. Absolute gate is a little lower than the headset
 * default so a phone on a table still hears quiet speech. The noise-floor
 * multiplier is a little higher so steady air-con does not open a segment.
 */
export const ROOM_SPEECH_ABS_RMS = 0.01;
export const ROOM_SPEECH_FLOOR_MULTIPLIER = 3.2;
export const ROOM_END_SILENCE_MS = END_SILENCE_MS;
export const ROOM_MAX_UTTERANCE_MS = MAX_UTTERANCE_MS;
export const ROOM_LOW_LEVEL_RMS = 0.004;
export const ROOM_LOW_LEVEL_MS = 10_000;

export const ROOM_DETECTOR_CONFIG: Partial<UtteranceDetectorConfig> = {
  speechAbsRms: ROOM_SPEECH_ABS_RMS,
  speechFloorMultiplier: ROOM_SPEECH_FLOOR_MULTIPLIER,
  endSilenceMs: ROOM_END_SILENCE_MS,
  maxUtteranceMs: ROOM_MAX_UTTERANCE_MS,
};

export function createRoomUtteranceDetector() {
  return createUtteranceDetector(ROOM_DETECTOR_CONFIG);
}

export function detectRoomUtterancesFromPcm(pcm: Int16Array, frameMs = 20): DetectedUtterance[] {
  return detectUtterancesFromPcm(pcm, ROOM_DETECTOR_CONFIG, frameMs);
}

export interface LowLevelWatch {
  observe(rms: number, nowMs: number): boolean;
  reset(): void;
}

/** True after the mic stays quieter than the room floor for holdMs. */
export function createLowLevelWatch(
  threshold = ROOM_LOW_LEVEL_RMS,
  holdMs = ROOM_LOW_LEVEL_MS,
): LowLevelWatch {
  let lowSince: number | null = null;
  return {
    observe(rms: number, nowMs: number) {
      if (rms < threshold) {
        if (lowSince == null) lowSince = nowMs;
        return nowMs - lowSince >= holdMs;
      }
      lowSince = null;
      return false;
    },
    reset() {
      lowSince = null;
    },
  };
}

export interface OrderedDisplayBuffer<T> {
  push(index: number, value: T): T[];
  reset(nextIndex?: number): void;
}

/** Hold finished translations until every earlier sentence is ready. */
export function createOrderedDisplayBuffer<T>(startIndex = 1): OrderedDisplayBuffer<T> {
  let next = startIndex;
  const pending = new Map<number, T>();
  const flushed = new Set<number>();
  return {
    push(index: number, value: T) {
      if (flushed.has(index) || index < next) return [];
      pending.set(index, value);
      const ready: T[] = [];
      while (pending.has(next)) {
        ready.push(pending.get(next) as T);
        pending.delete(next);
        flushed.add(next);
        next += 1;
      }
      return ready;
    },
    reset(nextIndex = 1) {
      next = nextIndex;
      pending.clear();
      flushed.clear();
    },
  };
}
