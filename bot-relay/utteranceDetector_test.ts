import { assertEquals } from 'jsr:@std/assert@1';
import { detectUtterancesFromPcm } from './utteranceDetector.ts';

function tone(ms: number, amp = 8000): Int16Array {
  const n = Math.round((ms / 1000) * 16000);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin(i * 0.2) * amp);
  return out;
}

function silence(ms: number): Int16Array {
  return new Int16Array(Math.round((ms / 1000) * 16000));
}

function concat(parts: Int16Array[]): Int16Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Int16Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

Deno.test('utterance detector finds a spoken sentence on 16 kHz PCM', () => {
  const pcm = concat([silence(400), tone(900), silence(1400)]);
  const found = detectUtterancesFromPcm(pcm);
  assertEquals(found.length, 1);
  assertEquals(found[0]!.speechMs >= 500, true);
});

Deno.test('utterance detector ignores a click shorter than 0.5 s', () => {
  const pcm = concat([silence(400), tone(200), silence(1400)]);
  const found = detectUtterancesFromPcm(pcm);
  assertEquals(found.length, 0);
});
