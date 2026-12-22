import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { my } from '../i18n/my';
import { t } from '../i18n';
import { detectDevice, isTabAudioMode } from '../lib/deviceDetect';
import { formatUserError } from '../lib/errorMessages';

describe('i18n', () => {
  it('has 100% key parity between en and my', () => {
    const enKeys = Object.keys(en).sort();
    const myKeys = Object.keys(my).sort();
    expect(myKeys).toEqual(enKeys);
  });

  it('interpolates variables cleanly in both languages', () => {
    expect(t('en', 'heroCta', { minutes: 30 })).toBe('Try 30 min free (companies)');
    expect(t('my', 'heroCta', { minutes: 30 })).toContain('30');
  });

  it('uses honest positioning without face-to-face or real-time claims', () => {
    const banned = /face-to-face|real-time|real time|in-person|site visit|as they happen/i;
    for (const [key, val] of Object.entries(en)) {
      expect(val, `en.${key} matched banned phrase`).not.toMatch(banned);
    }
    expect(en.faq10Q).toBe('How fast is the translation?');
    expect(en.faq10A).toContain('About one minute behind the speaker');
    expect(en.modeDesktopRecommended).toBe('Recommended');
    expect(en.modeMicTitle).toBe('Microphone (phone call on speaker or recording in the room)');
    expect(en.modeMicDesc).toBe('About a minute behind — best for listening, not for quick back-and-forth.');
  });
});

describe('deviceDetect', () => {
  it('flags iPhone Safari as unsupported for tab audio', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const info = detectDevice(ua);
    expect(info.os).toBe('ios');
    expect(info.isIosSafari).toBe(true);
    expect(info.supportsTabAudio).toBe(false);
    expect(isTabAudioMode('desktop')).toBe(true);
    expect(isTabAudioMode('face_to_face')).toBe(false);
  });

  it('flags Firefox desktop as unsupported for tab audio', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
    const info = detectDevice(ua);
    expect(info.browser).toBe('firefox');
    expect(info.isFirefox).toBe(true);
    expect(info.supportsTabAudio).toBe(false);
  });

  it('allows Chrome desktop for tab audio', () => {
    const ua =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    const info = detectDevice(ua);
    expect(info.browser).toBe('chrome');
    expect(info.supportsTabAudio).toBe(true);
  });
});

describe('formatUserError', () => {
  it('turns Failed to fetch during recording into plain durable-queue message', () => {
    const msg = formatUserError(new TypeError('Failed to fetch'), 'recording_segment', 'en');
    expect(msg).toBe('Connection lost — we keep recording and catch up when it is back.');
    expect(msg).not.toMatch(/fetch/i);
  });

  it('turns Vertex / HTTP 500 server errors into plain messages without technical text', () => {
    const msg = formatUserError(
      new Error('AI backend unavailable (503): VERTEX_AI quota exceeded'),
      'recording_segment_kept',
      'en',
    );
    expect(msg).toBe('This part could not be translated; the Burmese text is kept.');
    expect(msg).not.toMatch(/VERTEX_AI|503/);
  });

  it('returns Burmese plain error when lang is my', () => {
    const msg = formatUserError(new Error('HTTP 500'), 'general', 'my');
    expect(msg).not.toMatch(/HTTP 500/);
    expect(msg.length).toBeGreaterThan(5);
  });
});
