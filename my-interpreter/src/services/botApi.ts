import { getValidAccessToken } from '../lib/supabase';
import type { BotStatusPayload } from '../lib/botMeeting';

const SUPABASE_PROJECT_URL = import.meta.env?.VITE_SUPABASE_URL?.replace(/\/+$/, '') || 'https://translate.lucas-dev-server.tech';
const API_BASE = import.meta.env.DEV ? '/functions/v1' : `${SUPABASE_PROJECT_URL}/functions/v1`;
const SUPABASE_ANON_KEY =
  import.meta.env?.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';

async function authHeaders(): Promise<Record<string, string>> {
  const token = await getValidAccessToken();
  if (!token) throw new Error('Please sign in again.');
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function readError(res: Response, fallback: string): Promise<never> {
  let msg = fallback;
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) msg = data.error;
  } catch {
    /* keep fallback */
  }
  throw new Error(msg);
}

export async function botStart(input: {
  meetingUrl: string;
  subject?: string;
  meetingContext?: string;
  glossary?: unknown;
}): Promise<{ botMeetingId: string }> {
  const res = await fetch(`${API_BASE}/bot-start`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(input),
  });
  if (!res.ok) await readError(res, 'Could not send the bot.');
  return (await res.json()) as { botMeetingId: string };
}

export async function botStop(botMeetingId: string, savedMeetingId?: string | null): Promise<void> {
  const res = await fetch(`${API_BASE}/bot-stop`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ botMeetingId, savedMeetingId: savedMeetingId ?? undefined }),
  });
  if (!res.ok) await readError(res, 'Could not stop the bot.');
}

export async function botStatus(botMeetingId: string, afterIdx: number): Promise<BotStatusPayload> {
  const res = await fetch(`${API_BASE}/bot-status`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ botMeetingId, afterIdx }),
  });
  if (!res.ok) await readError(res, 'Could not read the bot status.');
  return (await res.json()) as BotStatusPayload;
}

export async function botSaveMeetingId(botMeetingId: string, savedMeetingId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/bot-status`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ botMeetingId, afterIdx: 0, savedMeetingId }),
  });
  if (!res.ok) await readError(res, 'Could not save the meeting.');
}
