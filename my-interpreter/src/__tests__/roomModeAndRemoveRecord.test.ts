import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('framer-motion', () => ({
  motion: {
    div: 'div',
    button: 'button',
  },
}));

import { ModeSelect } from '../components/ModeSelect';
import { PlatformSelector } from '../components/PlatformSelector';
import { LanguageProvider } from '../i18n';
import { en } from '../i18n/en';
import { my } from '../i18n/my';
import { MODE_SELECT_OPTIONS, normalizeStoredMode } from '../lib/meetingSetup';
import {
  createLowLevelWatch,
  createOrderedDisplayBuffer,
  detectRoomUtterancesFromPcm,
  ROOM_LOW_LEVEL_MS,
  ROOM_SPEECH_ABS_RMS,
  ROOM_SPEECH_FLOOR_MULTIPLIER,
} from '../lib/roomMode';
import {
  computePcm16Rms,
  detectUtterancesFromPcm,
  SPEECH_ABS_RMS,
  UTTERANCE_SAMPLE_RATE,
} from '../audioCapture';
import type { CaptureMode } from '../types';

function wrap(node: ReturnType<typeof createElement>) {
  return renderToStaticMarkup(createElement(LanguageProvider, null, node));
}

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

function rumble(seconds: number, amplitude = 0.018): Int16Array {
  const n = Math.round(seconds * UTTERANCE_SAMPLE_RATE);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const nse = ((((i * 1664525 + 1013904223) >>> 0) / 0xffffffff) * 2 - 1) * amplitude * 0.45;
    const h1 = Math.sin((2 * Math.PI * 80 * i) / UTTERANCE_SAMPLE_RATE) * amplitude * 0.55;
    const h2 = Math.sin((2 * Math.PI * 160 * i) / UTTERANCE_SAMPLE_RATE) * amplitude * 0.25;
    out[i] = Math.round((nse + h1 + h2) * 32767);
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

function mix(a: Int16Array, b: Int16Array): Int16Array {
  const n = Math.min(a.length, b.length);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.max(-32768, Math.min(32767, a[i] + b[i]));
  return out;
}

describe('Task 26 — remove record mode and improve room mode', () => {
  it('drops Record a meeting from the start list and remaps the old saved start mode', () => {
    expect(MODE_SELECT_OPTIONS.map((o) => o.id)).toEqual([
      'desktop',
      'translate_document',
      'upload_recording',
      'face_to_face',
    ]);
    expect(normalizeStoredMode('record_meeting')).toBe('upload_recording');
    const kept: CaptureMode = 'record_meeting';
    expect(kept).toBe('record_meeting');

    const html = wrap(
      createElement(ModeSelect, {
        mode: 'desktop',
        onModeChange: () => {},
      }),
    );
    expect(html).not.toContain('Record a meeting');
    expect(html).not.toContain(en.modeSelectMinutes);
    expect(html).toContain(en.modeSelectRoom);
  });

  it('tells the user to record on a phone and upload the file', () => {
    const html = wrap(
      createElement(PlatformSelector, {
        mode: 'upload_recording',
        onModeChange: () => {},
        uploadFile: null,
        onUploadFileChange: () => {},
      }),
    );
    expect(html).toContain('upload-phone-record-hint');
    expect(html).toContain('Record the meeting with your phone');
    expect(html).toContain('then upload the file here.');
    expect(en.uploadPhoneRecordHint).toBe(
      "Record the meeting with your phone's voice recorder, then upload the file here.",
    );
    expect(my.uploadPhoneRecordHint.length).toBeGreaterThan(10);
  });

  it('keeps the phone-placement tip and low-level warning in both languages', () => {
    expect(en.roomModeTip).toContain('middle of the table');
    expect(en.roomLowWarning).toBe(
      'I can barely hear the room. Move the phone to the middle of the table.',
    );
    expect(my.roomModeTip.length).toBeGreaterThan(10);
    expect(my.roomLowWarning.length).toBeGreaterThan(10);
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
  });

  it('two speakers with a pause give two segments', () => {
    const pcm = concat(
      noise(0.5, 0.006),
      mix(tone(1.4, 0.04, 180), noise(1.4, 0.006)),
      noise(1.6, 0.006),
      mix(tone(1.4, 0.038, 260), noise(1.4, 0.006)),
      noise(1.6, 0.006),
    );
    const found = detectRoomUtterancesFromPcm(pcm);
    expect(found).toHaveLength(2);
    expect(found[0].endMs).toBeLessThan(found[1].startMs + 80);
  });

  it('cuts a long monologue at 25 s', () => {
    const pcm = concat(silence(0.3), tone(30, 0.05), silence(1.6));
    const found = detectRoomUtterancesFromPcm(pcm);
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(found[0].durationMs).toBeGreaterThan(24_000);
    expect(found[0].durationMs).toBeLessThan(27_000);
  });

  it('silence gives nothing', () => {
    expect(detectRoomUtterancesFromPcm(silence(4))).toHaveLength(0);
  });

  it('out-of-order results are displayed in speaking order', () => {
    const display = createOrderedDisplayBuffer<string>();
    expect(display.push(2, 'second')).toEqual([]);
    expect(display.push(1, 'first')).toEqual(['first', 'second']);
    expect(display.push(3, 'third')).toEqual(['third']);
  });

  it('low-level warning appears after 10 s', () => {
    const watch = createLowLevelWatch();
    expect(watch.observe(0.001, 0)).toBe(false);
    expect(watch.observe(0.001, ROOM_LOW_LEVEL_MS - 1)).toBe(false);
    expect(watch.observe(0.001, ROOM_LOW_LEVEL_MS)).toBe(true);
    expect(watch.observe(0.02, ROOM_LOW_LEVEL_MS + 50)).toBe(false);
  });

  it('hears far-field speech and does not treat air-con as a sentence', () => {
    expect(ROOM_SPEECH_ABS_RMS).toBeLessThanOrEqual(SPEECH_ABS_RMS);
    expect(ROOM_SPEECH_FLOOR_MULTIPLIER).toBeGreaterThanOrEqual(3);

    const aircon = rumble(8, 0.018);
    const louderAircon = noise(8, 0.024);
    const farQuiet = concat(
      noise(1.0, 0.005),
      mix(tone(1.6, 0.016), noise(1.6, 0.005)),
      noise(1.6, 0.005),
    );
    const farSpeech = concat(
      rumble(1.0, 0.018),
      mix(tone(1.6, 0.045), rumble(1.6, 0.018)),
      rumble(1.6, 0.018),
    );

    const airconRms = computePcm16Rms(aircon);
    const louderRms = computePcm16Rms(louderAircon);
    const farQuietRms = computePcm16Rms(farQuiet);
    const farSpeechRms = computePcm16Rms(farSpeech);

    expect(detectRoomUtterancesFromPcm(aircon)).toHaveLength(0);
    expect(detectRoomUtterancesFromPcm(louderAircon)).toHaveLength(0);
    expect(detectUtterancesFromPcm(farQuiet)).toHaveLength(0);
    expect(detectRoomUtterancesFromPcm(farQuiet).length).toBeGreaterThanOrEqual(1);
    expect(detectRoomUtterancesFromPcm(farSpeech).length).toBeGreaterThanOrEqual(1);

    // Numbers for the report: room tune vs headset default.
    expect(airconRms).toBeGreaterThan(0.005);
    expect(louderRms).toBeGreaterThan(airconRms);
    expect(farQuietRms).toBeGreaterThan(0);
    expect(farSpeechRms).toBeGreaterThan(farQuietRms);
  });
});
