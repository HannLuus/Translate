import type { CaptureMode } from '../types';

export type BrowserKind = 'chrome' | 'edge' | 'safari' | 'firefox' | 'other';
export type OsKind = 'ios' | 'android' | 'windows' | 'mac' | 'linux' | 'other';

export interface DeviceInfo {
  browser: BrowserKind;
  os: OsKind;
  label: string;
  isIosSafari: boolean;
  isFirefox: boolean;
  supportsTabAudio: boolean;
}

export function detectDevice(uaOverride?: string): DeviceInfo {
  const ua =
    uaOverride ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');

  let os: OsKind = 'other';
  if (/iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua))) {
    os = 'ios';
  } else if (/Android/i.test(ua)) {
    os = 'android';
  } else if (/Windows/i.test(ua)) {
    os = 'windows';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = 'mac';
  } else if (/Linux/i.test(ua)) {
    os = 'linux';
  }

  let browser: BrowserKind = 'other';
  if (/Edg\//i.test(ua)) {
    browser = 'edge';
  } else if (/Firefox|FxiOS/i.test(ua)) {
    browser = 'firefox';
  } else if (/Chrome|CriOS/i.test(ua) && !/Edg\//i.test(ua)) {
    browser = 'chrome';
  } else if (/Safari/i.test(ua) && !/Chrome|CriOS|Edg\//i.test(ua)) {
    browser = 'safari';
  }

  const isIos = os === 'ios';
  // On iOS, all browsers use WebKit and cannot capture tab audio via getDisplayMedia.
  const isIosSafari = isIos;
  const isFirefox = browser === 'firefox';
  const supportsTabAudio = !isIos && !isFirefox && os !== 'android';

  const browserLabel =
    browser === 'edge'
      ? 'Edge'
      : browser === 'chrome'
        ? 'Chrome'
        : browser === 'firefox'
          ? 'Firefox'
          : browser === 'safari'
            ? 'Safari'
            : 'Browser';

  const osLabel =
    os === 'ios'
      ? 'iPhone / iPad'
      : os === 'android'
        ? 'Android'
        : os === 'windows'
          ? 'Windows'
          : os === 'mac'
            ? 'Mac'
            : os === 'linux'
              ? 'Linux'
              : 'Device';

  return {
    browser,
    os,
    label: `${browserLabel} · ${osLabel}`,
    isIosSafari,
    isFirefox,
    supportsTabAudio,
  };
}

export function isTabAudioMode(mode: CaptureMode): boolean {
  return mode === 'desktop' || mode === 'record_meeting';
}
