import { describe, it, expect } from 'vitest';
import { computePcm16Rms, isSilentPcm16 } from '../audioCapture';
import { formatConversationDownload, type SavedSegmentRow } from '../lib/meetingFormat';
import type { TranslationSegment } from '../types';

describe('Task 13 — Hear My Voice', () => {
  it('silent-segment gate skips silence and low noise, keeps speech', () => {
    const silence = new Int16Array(16000); // 1s zeros
    expect(computePcm16Rms(silence)).toBe(0);
    expect(isSilentPcm16(silence)).toBe(true);

    const lowNoise = new Int16Array(16000);
    for (let i = 0; i < lowNoise.length; i++) lowNoise[i] = i % 2 === 0 ? 50 : -50;
    expect(isSilentPcm16(lowNoise)).toBe(true);

    const speech = new Int16Array(16000);
    for (let i = 0; i < speech.length; i++) {
      speech[i] = Math.round(Math.sin(i * 0.1) * 4000);
    }
    expect(computePcm16Rms(speech)).toBeGreaterThan(0.05);
    expect(isSilentPcm16(speech)).toBe(false);
  });

  it('formats conversation download as one timeline without speaker labels', () => {
    const segments: TranslationSegment[] = [
      { id: 1, segmentIndex: 1, text: 'The generator is ready.', burmeseText: 'မီးစက်အဆင်သင့်ဖြစ်ပါပြီ။', shownAt: 1000 },
      { id: 2, segmentIndex: 1, text: 'Great, please send it tomorrow.', shownAt: 2000, speaker: 'you' },
    ];
    const out = formatConversationDownload(segments);
    expect(out).toContain('The generator is ready.');
    expect(out).toContain('Great, please send it tomorrow.');
    expect(out).not.toContain('(You)');
    expect(out).not.toContain('You: Great, please send it tomorrow.');
  });

  it('SavedSegmentRow supports optional speaker for backwards compatibility', () => {
    const legacyRow: SavedSegmentRow = { segmentIndex: 1, english: 'Hello', burmese: 'မင်္ဂလာပါ' };
    const youRow: SavedSegmentRow = { segmentIndex: 2, english: 'Hi there', speaker: 'you' };
    expect(legacyRow.speaker).toBeUndefined();
    expect(youRow.speaker).toBe('you');
  });
});
