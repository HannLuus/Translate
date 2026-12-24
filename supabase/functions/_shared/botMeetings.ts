/** Shared helpers for the Recall.ai meeting bot (task 22). */

export const BOT_NAME = 'Myanmar Meeting Assistant';
export const BOT_RELAY_SECRET_HEADER = 'X-Bot-Relay-Secret';

export type BotMeetingStatus =
  | 'creating'
  | 'joining'
  | 'lobby'
  | 'recording'
  | 'ended'
  | 'failed';

export type BotMeetingRow = {
  id: string;
  user_id: string;
  meeting_url: string | null;
  recall_bot_id: string | null;
  status: string | null;
  status_detail: string | null;
  saved_meeting_id: string | null;
  subject: string | null;
  meeting_context: string | null;
  glossary: unknown;
  started_at: string | null;
  ended_at: string | null;
  billed_seconds: number | null;
  created_at: string | null;
  meeting_key?: string | null;
};

export type BotSegmentRow = {
  idx: number;
  speaker: string | null;
  burmese: string | null;
  english: string | null;
};

const ALLOWED_HOSTS = [
  'teams.microsoft.com',
  'teams.live.com',
  'zoom.us',
  'meet.google.com',
];

export function isAllowedMeetingUrl(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/** Same meeting = same host + path (links to one meeting differ only in the query string). */
export function meetingKey(raw: string): string {
  try {
    const u = new URL(raw.trim());
    return `${u.hostname.toLowerCase()}${decodeURIComponent(u.pathname).replace(/\/+$/, '').toLowerCase()}`;
  } catch {
    return raw.trim().toLowerCase();
  }
}

export const ACTIVE_BOT_STATUSES = ['creating', 'joining', 'lobby', 'recording'] as const;

export function recallApiBase(region = 'ap-northeast-1'): string {
  const clean = region.trim() || 'ap-northeast-1';
  return `https://${clean}.recall.ai/api/v1`;
}

export function recallAuthHeader(apiKey: string): string {
  const key = apiKey.trim();
  if (key.toLowerCase().startsWith('token ')) return key;
  return `Token ${key}`;
}

export function relayWebsocketUrl(base: string, token: string): string {
  const trimmed = base.trim().replace(/\/+$/, '');
  const withPath = /\/ws$/i.test(trimmed) ? trimmed : `${trimmed}/ws`;
  return `${withPath}/?t=${encodeURIComponent(token)}`;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return bytesToHex(new Uint8Array(sig));
}

/** Token is `<botMeetingId>.<hmacHex>` so the relay can identify the meeting. */
export async function signBotRelayToken(secret: string, botMeetingId: string): Promise<string> {
  const hmac = await hmacSha256Hex(secret, botMeetingId);
  return `${botMeetingId}.${hmac}`;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export async function verifyBotRelayToken(
  secret: string,
  token: string,
): Promise<string | null> {
  const raw = token.trim();
  const dot = raw.lastIndexOf('.');
  if (dot <= 0 || dot === raw.length - 1) return null;
  const botMeetingId = raw.slice(0, dot);
  const given = raw.slice(dot + 1).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return null;
  const expected = (await hmacSha256Hex(secret, botMeetingId)).toLowerCase();
  if (!timingSafeEqual(given, expected)) return null;
  return botMeetingId;
}

export function mapRecallStatus(code: string | null | undefined): BotMeetingStatus {
  switch (code) {
    case 'joining_call':
      return 'joining';
    case 'in_waiting_room':
      return 'lobby';
    case 'in_call_not_recording':
    case 'in_call_recording':
    case 'recording_permission_allowed':
      return 'recording';
    case 'call_ended':
    case 'done':
      return 'ended';
    case 'fatal':
    case 'recording_permission_denied':
      return 'failed';
    default:
      return 'joining';
  }
}

export function plainStatusDetail(
  status: BotMeetingStatus,
  recallCode?: string | null,
  subCode?: string | null,
  existingDetail?: string | null,
): string {
  if (existingDetail === 'Your hours ran out') return existingDetail;
  const sub = (subCode ?? '').toLowerCase();
  if (
    sub.includes('waiting_room') ||
    sub === 'bot_kicked_from_waiting_room' ||
    sub === 'timeout_exceeded_waiting_room'
  ) {
    return 'The host did not admit the bot';
  }
  if (
    sub === 'meeting_not_accessible' ||
    sub === 'meeting_requires_sign_in' ||
    sub.includes('recording_denied') ||
    sub.includes('permission_denied') ||
    recallCode === 'recording_permission_denied'
  ) {
    return 'This meeting does not allow bots — use screen sharing instead';
  }
  if (status === 'lobby') {
    return 'The bot is waiting in the lobby — please admit "Myanmar Meeting Assistant" in Teams';
  }
  if (status === 'joining' || status === 'creating') return 'Sending the bot…';
  if (status === 'ended') {
    if (sub === 'meeting_ended' || sub === 'call_ended_by_host' || recallCode === 'call_ended') {
      return existingDetail && existingDetail !== 'Sending the bot…' ? existingDetail : 'The meeting has ended';
    }
    return existingDetail || 'The meeting has ended';
  }
  if (status === 'failed') {
    return 'This meeting does not allow bots — use screen sharing instead';
  }
  return existingDetail || '';
}

export function latestRecallStatus(bot: {
  status_changes?: Array<{ code?: string; sub_code?: string | null }>;
}): { code: string | null; subCode: string | null } {
  const changes = Array.isArray(bot.status_changes) ? bot.status_changes : [];
  const last = changes[changes.length - 1];
  return {
    code: last?.code ?? null,
    subCode: last?.sub_code ?? null,
  };
}

export function isBotRelayAuthorized(
  headerValue: string | null,
  envSecret: string | undefined,
): boolean {
  const expected = envSecret?.trim() ?? '';
  const given = headerValue?.trim() ?? '';
  if (!expected || !given) return false;
  return timingSafeEqual(given, expected);
}
