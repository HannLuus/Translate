/**
 * IMA ADPCM decoder. Must match my-interpreter/src/imaAdpcm.ts.
 * 4 bits per sample, low nibble first, predictor and index start at 0.
 */

const STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17,
  19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
  50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
  130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
  337, 371, 408, 449, 494, 544, 598, 658, 724, 796,
  876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
  2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358,
  5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
  15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];

const INDEX_TABLE = [
  -1, -1, -1, -1, 2, 4, 6, 8,
  -1, -1, -1, -1, 2, 4, 6, 8,
];

export const IMA_ADPCM_CODEC = 'ima-adpcm';

type AdpcmState = { pred: number; index: number };

function decodeNibble(nibble: number, state: AdpcmState): number {
  const step = STEP_TABLE[state.index] ?? 7;
  let diff = step >> 3;
  if (nibble & 1) diff += step >> 2;
  if (nibble & 2) diff += step >> 1;
  if (nibble & 4) diff += step;
  if (nibble & 8) state.pred -= diff;
  else state.pred += diff;
  if (state.pred > 32767) state.pred = 32767;
  else if (state.pred < -32768) state.pred = -32768;
  state.index += INDEX_TABLE[nibble & 15] ?? -1;
  if (state.index < 0) state.index = 0;
  else if (state.index > 88) state.index = 88;
  return state.pred;
}

/** Packed IMA nibbles → little-endian PCM s16. */
export function decodeImaAdpcmToPcm(encoded: Uint8Array, sampleCount: number): Uint8Array {
  const count = Math.max(0, Math.min(sampleCount | 0, encoded.length * 2));
  const out = new Uint8Array(count * 2);
  const view = new DataView(out.buffer);
  const state: AdpcmState = { pred: 0, index: 0 };
  for (let i = 0; i < count; i++) {
    const byte = encoded[i >> 1] ?? 0;
    const nibble = (i & 1) === 0 ? byte & 0x0f : byte >> 4;
    view.setInt16(i * 2, decodeNibble(nibble, state), true);
  }
  return out;
}
