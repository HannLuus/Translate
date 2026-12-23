import {
  downsampleTo16khz,
  floatTo16BitPcm,
  SAMPLE_RATE_TARGET,
} from './audioCapture';

const SAMPLE_RATE_CAPTURE = 48000;
const FRAME_SAMPLES = 4096;
const KEEP_MS = 40_000;

const WORKLET_URL = new URL(
  `${import.meta.env.BASE_URL}audio-processor.worklet.js`,
  import.meta.url,
).href;

export interface TabReferenceCapture {
  /** Last `durationMs` of tab audio, plus `extraMs` of earlier audio for lag search. */
  sliceLastMs: (durationMs: number, extraMs?: number) => Int16Array;
  stop: () => void;
}

function concatInt16(chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Keep a rolling 16 kHz copy of the tab-capture stream. That stream is the
 * digital reference of what the laptop speakers play.
 */
export async function startTabReferenceCapture(stream: MediaStream): Promise<TabReferenceCapture> {
  const tracks = stream.getAudioTracks();
  if (tracks.length === 0) {
    return {
      sliceLastMs: () => new Int16Array(0),
      stop: () => undefined,
    };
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

  const source = audioContext.createMediaStreamSource(new MediaStream(tracks));
  const node = new AudioWorkletNode(audioContext, 'capture-processor', {
    processorOptions: { frameSize: FRAME_SAMPLES },
  });

  const keepSamples = Math.round((KEEP_MS / 1000) * SAMPLE_RATE_TARGET);
  let chunks: Int16Array[] = [];
  let total = 0;
  let stopped = false;

  node.port.onmessage = (e: MessageEvent<{ frame: Float32Array }>) => {
    if (stopped) return;
    const pcm = downsampleTo16khz(floatTo16BitPcm(e.data.frame), SAMPLE_RATE_CAPTURE);
    chunks.push(pcm);
    total += pcm.length;
    while (total - (chunks[0]?.length ?? 0) > keepSamples && chunks.length > 1) {
      const dropped = chunks.shift();
      if (!dropped) break;
      total -= dropped.length;
    }
  };

  source.connect(node);

  return {
    sliceLastMs(durationMs: number, extraMs = 0) {
      const want = Math.max(0, Math.round(((durationMs + extraMs) / 1000) * SAMPLE_RATE_TARGET));
      if (want === 0 || chunks.length === 0) return new Int16Array(0);
      const all = concatInt16(chunks);
      if (all.length <= want) return all;
      return all.subarray(all.length - want);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        node.disconnect();
        source.disconnect();
        void audioContext.close();
      } catch {
        /* ignore teardown errors */
      }
      chunks = [];
      total = 0;
    },
  };
}
