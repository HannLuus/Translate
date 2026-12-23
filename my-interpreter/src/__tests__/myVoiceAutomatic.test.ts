import { describe, expect, it } from 'vitest';
import {
  createBleedEstimator,
  decideEchoGuard,
  detectUtterancesFromPcm,
  UTTERANCE_SAMPLE_RATE,
} from '../audioCapture';

function silence(seconds: number): Int16Array {
  return new Int16Array(Math.round(seconds * UTTERANCE_SAMPLE_RATE));
}

function tone(seconds: number, amplitude = 0.18, hz = 220): Int16Array {
  const n = Math.round(seconds * UTTERANCE_SAMPLE_RATE);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / UTTERANCE_SAMPLE_RATE) * amplitude * 32767);
  }
  return out;
}

function noise(seconds: number, amplitude = 0.012): Int16Array {
  const n = Math.round(seconds * UTTERANCE_SAMPLE_RATE);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const v = ((i * 1103515245 + 12345) >>> 0) / 0xffffffff;
    out[i] = Math.round((v * 2 - 1) * amplitude * 32767);
  }
  return out;
}

function concat(...parts: Int16Array[]): Int16Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe('Task 19 — automatic my voice', () => {
  it('emits nothing for silence', () => {
    const found = detectUtterancesFromPcm(silence(3));
    expect(found).toHaveLength(0);
  });

  it('keeps a 2 s sentence inside 60 s of quiet (the old 60 s RMS gate dropped this)', () => {
    const pcm = concat(silence(29), tone(2), silence(29));
    const found = detectUtterancesFromPcm(pcm);
    expect(found).toHaveLength(1);
    expect(found[0].speechMs).toBeGreaterThan(1500);
    expect(found[0].speechMs).toBeLessThan(2800);
    expect(found[0].durationMs).toBeGreaterThan(1800);
    expect(found[0].durationMs).toBeLessThan(4000);
  });

  it('splits two sentences separated by a pause', () => {
    const pcm = concat(silence(0.4), tone(1.4), silence(1.6), tone(1.4), silence(1.6));
    const found = detectUtterancesFromPcm(pcm);
    expect(found).toHaveLength(2);
    expect(found[0].endMs).toBeLessThan(found[1].startMs + 50);
  });

  it('still hears speech above a noisy floor', () => {
    const pcm = concat(noise(1.2, 0.01), tone(1.6, 0.2), noise(1.6, 0.01));
    const found = detectUtterancesFromPcm(pcm);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found[0].speechMs).toBeGreaterThan(1000);
  });

  it('force-ends a 30 s monologue at 25 s and continues a new utterance', () => {
    const pcm = concat(silence(0.3), tone(30), silence(1.6));
    const found = detectUtterancesFromPcm(pcm);
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(found[0].durationMs).toBeGreaterThan(24_000);
    expect(found[0].durationMs).toBeLessThan(27_000);
    const totalSpeech = found.reduce((n, u) => n + u.speechMs, 0);
    expect(totalSpeech).toBeGreaterThan(28_000);
  });

  it('drops a short click under 0.5 s of speech', () => {
    const pcm = concat(silence(0.4), tone(0.2), silence(1.6));
    const found = detectUtterancesFromPcm(pcm);
    expect(found).toHaveLength(0);
  });

  it('echo guard never drops when the meeting audio is quiet', () => {
    const decision = decideEchoGuard({ themRms: 0.002, micRms: 0.01, bleedMicRms: 0.02 });
    expect(decision).toEqual({ drop: false, reason: 'meeting_quiet' });
  });

  it('echo guard drops leakage that is not louder than twice the bleed', () => {
    const decision = decideEchoGuard({ themRms: 0.08, micRms: 0.03, bleedMicRms: 0.02 });
    expect(decision).toEqual({ drop: true, reason: 'echo' });
  });

  it('echo guard keeps a voice clearly louder than the bleed', () => {
    const decision = decideEchoGuard({ themRms: 0.08, micRms: 0.05, bleedMicRms: 0.02 });
    expect(decision).toEqual({ drop: false, reason: 'louder_than_bleed' });
  });

  it('echo guard stays conservative until bleed has been measured', () => {
    const decision = decideEchoGuard({ themRms: 0.08, micRms: 0.02, bleedMicRms: null });
    expect(decision).toEqual({ drop: false, reason: 'no_bleed_yet' });
  });

  it('learns bleed only while the meeting audio is loud', () => {
    const bleed = createBleedEstimator();
    bleed.observe(0.001, 0.04);
    expect(bleed.getBleedMicRms()).toBeNull();
    bleed.observe(0.07, 0.015);
    expect(bleed.getBleedMicRms()).toBeGreaterThan(0.01);
    const learned = bleed.getBleedMicRms() ?? 0;
    bleed.observe(0.07, 0.09);
    expect(bleed.getBleedMicRms()).toBeCloseTo(learned, 5);
  });
});
