import { describe, expect, it } from 'vitest';
import {
  decideSpeakerBleed,
  englishWords,
  isNearDuplicateMicLine,
  isSpeakerBleed,
  rmsEnvelope,
  wordOverlapSimilarity,
} from '../lib/speakerBleed';

const SR = 16_000;

function silence(seconds: number): Int16Array {
  return new Int16Array(Math.round(seconds * SR));
}

function tone(seconds: number, amplitude = 0.18, hz = 220): Int16Array {
  const n = Math.round(seconds * SR);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / SR) * amplitude * 32767);
  }
  return out;
}

function noise(seconds: number, amplitude = 0.01): Int16Array {
  const n = Math.round(seconds * SR);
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

function mix(a: Int16Array, b: Int16Array, gainB = 1): Int16Array {
  const n = Math.max(a.length, b.length);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const va = a[i] ?? 0;
    const vb = Math.round((b[i] ?? 0) * gainB);
    out[i] = Math.max(-32768, Math.min(32767, va + vb));
  }
  return out;
}

function delay(pcm: Int16Array, ms: number): Int16Array {
  const pad = Math.round((ms / 1000) * SR);
  const out = new Int16Array(pcm.length);
  if (pad <= 0) {
    out.set(pcm);
    return out;
  }
  out.set(pcm.subarray(0, Math.max(0, pcm.length - pad)), pad);
  return out;
}

function attenuate(pcm: Int16Array, gain: number): Int16Array {
  const out = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    out[i] = Math.round(pcm[i] * gain);
  }
  return out;
}

function envelopes(mic: Int16Array, tab: Int16Array) {
  return { mic: rmsEnvelope(mic, SR), tab: rmsEnvelope(tab, SR) };
}

describe('Task 20 — speaker bleed and one conversation', () => {
  it('drops pure speaker bleed: delayed, attenuated copy plus room noise', () => {
    const tab = concat(silence(0.3), tone(1.6, 0.22, 330), silence(0.4), tone(1.4, 0.2, 410), silence(0.5));
    const mic = mix(attenuate(delay(tab, 120), 0.35), noise(tab.length / SR, 0.008));
    const { mic: micEnv, tab: tabEnv } = envelopes(mic, tab);
    const decision = decideSpeakerBleed(micEnv, tabEnv);
    expect(decision.correlation).toBeGreaterThan(0.55);
    expect(decision.tabActiveFraction).toBeGreaterThan(0.5);
    expect(isSpeakerBleed(micEnv, tabEnv)).toBe(true);
  });

  it('keeps the user speaking alone', () => {
    const tab = silence(3.2);
    const mic = concat(silence(0.4), tone(1.8, 0.2, 180), silence(1.0));
    const { mic: micEnv, tab: tabEnv } = envelopes(mic, tab);
    expect(isSpeakerBleed(micEnv, tabEnv)).toBe(false);
    expect(decideSpeakerBleed(micEnv, tabEnv).tabQuiet).toBe(true);
  });

  it('keeps the user talking over a quiet tab', () => {
    const tab = noise(3.0, 0.003);
    const mic = concat(silence(0.3), tone(1.7, 0.19, 200), silence(1.0));
    const { mic: micEnv, tab: tabEnv } = envelopes(mic, tab);
    expect(isSpeakerBleed(micEnv, tabEnv)).toBe(false);
  });

  it('keeps mixed talk when the mic has clear parts while the tab is quiet', () => {
    const tab = concat(tone(0.9, 0.22, 360), silence(0.8), tone(0.9, 0.22, 360), silence(0.8));
    const user = concat(silence(0.9), tone(0.8, 0.2, 170), silence(0.9), tone(0.8, 0.2, 170));
    const bleed = attenuate(delay(tab, 80), 0.3);
    const mic = mix(mix(user, bleed), noise(tab.length / SR, 0.006));
    const { mic: micEnv, tab: tabEnv } = envelopes(mic, tab);
    const decision = decideSpeakerBleed(micEnv, tabEnv);
    expect(decision.mixedWithGaps).toBe(true);
    expect(isSpeakerBleed(micEnv, tabEnv)).toBe(false);
  });

  it('drops a mic line that repeats recent meeting English', () => {
    const now = 1_000_000;
    const recent = [
      {
        english: 'Please send the generator report tomorrow morning.',
        shownAt: now - 12_000,
      },
    ];
    expect(
      isNearDuplicateMicLine(
        'Please send the generator report tomorrow morning.',
        recent,
        now,
      ),
    ).toBe(true);
    expect(
      isNearDuplicateMicLine('Please send the generator report tomorrow morning', recent, now),
    ).toBe(true);
  });

  it('keeps a different mic line and ignores short phrases', () => {
    const now = 1_000_000;
    const recent = [
      {
        english: 'Please send the generator report tomorrow morning.',
        shownAt: now - 5_000,
      },
    ];
    expect(isNearDuplicateMicLine('I will call the supplier after lunch today.', recent, now)).toBe(
      false,
    );
    expect(isNearDuplicateMicLine('Yes, tomorrow.', recent, now)).toBe(false);
    expect(englishWords('Yes, tomorrow.').length).toBeLessThan(5);
  });

  it('ignores meeting lines older than about 90 seconds', () => {
    const now = 1_000_000;
    const recent = [
      {
        english: 'Please send the generator report tomorrow morning.',
        shownAt: now - 120_000,
      },
    ];
    expect(
      isNearDuplicateMicLine('Please send the generator report tomorrow morning.', recent, now),
    ).toBe(false);
  });

  it('scores near-duplicate English above 0.7 on five or more words', () => {
    const sim = wordOverlapSimilarity(
      'Please send the generator report tomorrow morning',
      'Please send the generator report tomorrow morning.',
    );
    expect(sim).toBeGreaterThan(0.7);
  });
});
