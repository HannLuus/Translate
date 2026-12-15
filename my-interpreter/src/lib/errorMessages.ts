import { getSavedLang, t, type Lang } from '../i18n';

function hasStatus(err: unknown, code: number): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    (err as { status?: unknown }).status === code
  );
}

export type ErrorContext =
  | 'recording_segment'
  | 'recording_segment_kept'
  | 'document'
  | 'upload'
  | 'general';

const TECHNICAL_PATTERN =
  /HTTP \d{3}|VERTEX_AI|GOOGLE_APPLICATION|AI backend unavailable|Server error \(\d+\)|Failed to fetch|NetworkError|ERR_CONNECTION|connection closed|Load failed|AbortError|TypeError:|ReferenceError:|SyntaxError:|at \S+\.(ts|tsx|js|mjs):\d+/i;

const NETWORK_PATTERN =
  /failed to fetch|networkerror|network request failed|err_connection|connection closed|load failed|net::err/i;

const TIMEOUT_PATTERN = /timed out|timeout|AbortError/i;

const SERVER_PATTERN =
  /500|502|503|504|429|VERTEX_AI|GOOGLE_APPLICATION|AI backend unavailable|Server error|quota|rate limit|billing|Gateway/i;

const MIC_PATTERN = /NotAllowedError|Permission denied|permission.*denied|mic.*blocked/i;
const TAB_AUDIO_PATTERN = /share tab audio|no audio track|audio track/i;

/**
 * Logs technical error details to the console and returns a plain-language
 * user-facing message without stack traces, HTTP codes, or internal provider names.
 */
export function formatUserError(
  err: unknown,
  context: ErrorContext = 'general',
  lang: Lang = getSavedLang(),
): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (raw) {
    console.error(`[${context}]`, err);
  }

  if (hasStatus(err, 401)) {
    return t(lang, 'errAuthRequired');
  }
  if (hasStatus(err, 402)) {
    return t(lang, 'errOutOfMinutes');
  }

  if (NETWORK_PATTERN.test(raw)) {
    return context === 'recording_segment' || context === 'recording_segment_kept'
      ? t(lang, 'errNetworkRecording')
      : t(lang, 'errNetworkGeneral');
  }

  if (TIMEOUT_PATTERN.test(raw)) {
    return t(lang, 'errTimeout');
  }

  if (MIC_PATTERN.test(raw)) {
    return t(lang, 'errMicBlocked');
  }

  if (TAB_AUDIO_PATTERN.test(raw)) {
    return t(lang, 'errTabAudioMissing');
  }

  if (SERVER_PATTERN.test(raw)) {
    if (context === 'recording_segment_kept') {
      return t(lang, 'errServerSegmentKept');
    }
    if (context === 'recording_segment') {
      return t(lang, 'errServerSegmentNext');
    }
    if (context === 'document') {
      return t(lang, 'errDocFailed');
    }
    return t(lang, 'errServerGeneral');
  }

  if (!raw.trim() || TECHNICAL_PATTERN.test(raw)) {
    if (context === 'recording_segment_kept') {
      return t(lang, 'errServerSegmentKept');
    }
    if (context === 'recording_segment') {
      return t(lang, 'errServerSegmentNext');
    }
    if (context === 'document') {
      return t(lang, 'errDocFailed');
    }
    return t(lang, 'errGeneric');
  }

  return raw;
}
