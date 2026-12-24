import {
  captureAudioSegments,
  computePcm16Rms,
  downsampleTo16khz,
  floatTo16BitPcm,
  type CaptureSegmentOptions,
  type CaptureStallReason,
} from './audioCapture';
import { createRoomUtteranceDetector } from './lib/roomMode';

const SAMPLE_RATE_CAPTURE = 48000;
const FRAME_SAMPLES = 4096;

const WORKLET_URL = new URL(
  `${import.meta.env.BASE_URL}audio-processor.worklet.js`,
  import.meta.url,
).href;

export interface RoomUtteranceMeta {
  segmentIndex: number;
  durationMs: number;
  speechMs: number;
  micRms: number;
}

export interface CaptureRoomOptions {
  onLevel?: (info: { micRms: number; speaking: boolean }) => void;
  onStall?: (reason: CaptureStallReason) => void;
  fallback?: CaptureSegmentOptions;
}

function downsampleFrom48k(int16At48k: Int16Array): Int16Array {
  return downsampleTo16khz(int16At48k, SAMPLE_RATE_CAPTURE);
}

function copyPcm(pcm: Int16Array): Int16Array {
  const out = new Int16Array(pcm.length);
  out.set(pcm);
  return out;
}

async function captureRoomWithDetector(
  stream: MediaStream,
  onUtterance: (pcm16khz: ArrayBuffer, meta: RoomUtteranceMeta) => void,
  options: CaptureRoomOptions,
): Promise<() => void> {
  const audioContext = new AudioContext({ sampleRate: SAMPLE_RATE_CAPTURE });
  if (audioContext.state === 'suspended') {
    try {
      await audioContext.resume();
    } catch {
      /* ignore */
    }
  }
  await audioContext.audioWorklet.addModule(WORKLET_URL);

  const source = audioContext.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(audioContext, 'capture-processor', {
    processorOptions: { frameSize: FRAME_SAMPLES },
  });

  const detector = createRoomUtteranceDetector();
  let stopped = false;
  let stalled = false;
  let segmentIndex = 0;

  function notifyStall(reason: CaptureStallReason) {
    if (stopped || stalled) return;
    stalled = true;
    options.onStall?.(reason);
  }

  function emitDetected(utterances: ReturnType<typeof detector.flush>) {
    for (const utt of utterances) {
      const pcm = copyPcm(utt.pcm);
      const index = ++segmentIndex;
      onUtterance(pcm.buffer.slice(0) as ArrayBuffer, {
        segmentIndex: index,
        durationMs: Math.round(utt.durationMs),
        speechMs: Math.round(utt.speechMs),
        micRms: utt.micRms,
      });
    }
  }

  node.port.onmessage = (e: MessageEvent<{ frame: Float32Array }>) => {
    if (stopped || stalled) return;
    const pcm = downsampleFrom48k(floatTo16BitPcm(e.data.frame));
    const emitted = detector.push(pcm);
    const snap = detector.snapshot();
    options.onLevel?.({ micRms: snap.level, speaking: snap.speaking });
    if (emitted.length > 0) emitDetected(emitted);
  };

  source.connect(node);

  const onContextState = () => {
    if (audioContext.state === 'suspended') notifyStall('audio_context_suspended');
  };
  audioContext.addEventListener('statechange', onContextState);
  const onTrackEnded = () => notifyStall('track_ended');
  stream.getTracks().forEach((t) => t.addEventListener('ended', onTrackEnded, { once: true }));

  return () => {
    if (stopped) return;
    stopped = true;
    const leftover = detector.flush();
    if (leftover.length > 0) emitDetected(leftover);
    try {
      audioContext.removeEventListener('statechange', onContextState);
      node.disconnect();
      source.disconnect();
      void audioContext.close();
    } catch {
      /* ignore teardown errors */
    }
  };
}

/**
 * Room microphone capture: one interpret call per spoken sentence.
 * Falls back to the old 60-second windows if the detector cannot start.
 */
export async function captureRoomUtterances(
  stream: MediaStream,
  onUtterance: (pcm16khz: ArrayBuffer, meta: RoomUtteranceMeta) => void,
  options: CaptureRoomOptions = {},
): Promise<() => void> {
  if (stream.getAudioTracks().length === 0) {
    throw new Error('No microphone audio for the room.');
  }
  try {
    return await captureRoomWithDetector(stream, onUtterance, options);
  } catch {
    return captureAudioSegments(
      stream,
      (pcm, meta) => {
        onUtterance(pcm, {
          segmentIndex: meta.segmentIndex,
          durationMs: meta.durationMs,
          speechMs: meta.durationMs,
          micRms: computePcm16Rms(pcm),
        });
      },
      {
        onStall: options.onStall,
        ...options.fallback,
      },
    );
  }
}
