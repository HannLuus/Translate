import { getApiBase } from '../api';
import { getAccessToken, supabase } from '../lib/supabase';

export type CalendarProviderName = 'google' | 'microsoft';

export type CalendarLinkInfo = {
  id: string;
  provider: CalendarProviderName;
  account_email: string;
  created_at: string;
};

export type CalendarStatusResponse = {
  google: boolean;
  microsoft: boolean;
  linked: CalendarLinkInfo[];
};

export type CalendarPerson = {
  email: string;
  name: string;
};

export type CalendarEventItem = {
  id: string;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  agenda: string;
  joinUrl?: string;
  people: CalendarPerson[];
  provider?: CalendarProviderName | 'ics';
};

export type BurmeseNameItem = {
  name: string;
  burmese: string;
};

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = getAccessToken(data.session);
  const anon =
    import.meta.env?.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';
  if (!token) throw new Error('Not signed in');
  return {
    apikey: anon,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function callCalendar<T>(body: Record<string, unknown>): Promise<T> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/calendar`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Calendar request failed (${res.status})`);
  }
  return data;
}

export function getCalendarStatus(): Promise<CalendarStatusResponse> {
  return callCalendar<CalendarStatusResponse>({ op: 'status' });
}

export function startCalendarOAuth(provider: CalendarProviderName): Promise<{ url: string }> {
  return callCalendar<{ url: string }>({ op: 'start', provider });
}

export function fetchCalendarEvents(
  provider?: CalendarProviderName,
): Promise<{ events: CalendarEventItem[] }> {
  return callCalendar<{ events: CalendarEventItem[] }>({
    op: 'events',
    ...(provider ? { provider } : {}),
  });
}

export function disconnectCalendar(provider: CalendarProviderName): Promise<{ ok: boolean }> {
  return callCalendar<{ ok: boolean }>({ op: 'disconnect', provider });
}

export function fetchBurmeseNames(names: string[]): Promise<{ items: BurmeseNameItem[] }> {
  return callCalendar<{ items: BurmeseNameItem[] }>({ op: 'names', names: names.slice(0, 60) });
}
