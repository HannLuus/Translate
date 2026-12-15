// Read-only Google Calendar + Microsoft Graph behind one small interface.
// All URLs can be pointed elsewhere via env vars (for tests / self-hosting).

export type Person = { email: string; name: string };

export type Ev = {
  id: string;
  title: string;
  notes: string;
  allDay: boolean;
  start: string;
  end: string;
  updated: string;
  skip: boolean;
  key?: string;
  organizer?: Person | null;
  attendees?: Person[];
  join?: string;
  self?: string;
};

export type Tok = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
};

export interface Provider {
  configured: boolean;
  authUrl(state: string, redirect: string): string;
  token(params: Record<string, string>, redirect: string): Promise<Tok>;
  account(t: Tok): Promise<string>;
  list(access: string, from: Date, to: Date): Promise<Ev[]>;
  revoke?(token: string): Promise<void>;
}

const ROOM = /^(room|resource|conf|meetingroom)[-_.]|@resource\.calendar\.google\.com$/i;

export function normalizePerson(email?: string, name?: string): Person | null {
  const e = String(email ?? '').trim().toLowerCase();
  if (!e || !e.includes('@') || ROOM.test(e)) return null;
  return { email: e, name: String(name ?? '').trim() };
}

const env = (k: string, d = ''): string => {
  try {
    return (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env?.get(k) || d;
  } catch {
    return d;
  }
};

async function http(url: string, access: string, init: RequestInit = {}) {
  const r = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: `Bearer ${access}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (r.status === 404 || r.status === 410) return null;
  if (!r.ok) {
    let m = '';
    try {
      m = JSON.stringify(((await r.json()) as { error?: unknown }).error ?? '');
    } catch {
      /* ignore */
    }
    throw new Error(`${init.method ?? 'GET'} ${new URL(url).pathname} -> ${r.status} ${m}`.slice(0, 300));
  }
  return r.status === 204 ? {} : r.json();
}

async function form(url: string, body: Record<string, string>): Promise<Tok> {
  const r = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  const j = (await r.json().catch(() => ({}))) as Tok & { error?: string; error_description?: string };
  if (!r.ok || !j.access_token) {
    throw new Error(`sign-in refused: ${j.error_description ?? j.error ?? r.status}`.slice(0, 200));
  }
  return j;
}

function jwtEmail(t?: string): string {
  try {
    if (!t) return '';
    const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return String(p.email ?? p.preferred_username ?? '');
  } catch {
    return '';
  }
}

function nextDay(d: string): string {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}

export function google(envOverride?: Record<string, string | undefined>): Provider {
  const get = (k: string, d = '') => envOverride?.[k] ?? env(k, d);
  const ID = get('GOOGLE_CAL_CLIENT_ID');
  const SECRET = get('GOOGLE_CAL_CLIENT_SECRET');
  const API = get('GOOGLE_API', 'https://www.googleapis.com/calendar/v3').replace(/\/$/, '');
  const AUTH_URL = get('GOOGLE_AUTH_URL', 'https://accounts.google.com/o/oauth2/v2/auth');
  const TOKEN_URL = get('GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token');
  const REVOKE_URL = get('GOOGLE_REVOKE_URL', 'https://oauth2.googleapis.com/revoke');
  const SCOPE = 'openid email https://www.googleapis.com/auth/calendar.events.readonly';

  // deno-lint-ignore no-explicit-any
  const toEv = (e: any): Ev => {
    const allDay = !!e.start?.date;
    // deno-lint-ignore no-explicit-any
    const declined = (e.attendees ?? []).some((a: any) => a.self && a.responseStatus === 'declined');
    return {
      id: String(e.id ?? ''),
      title: String(e.summary ?? '(no title)'),
      notes: String(e.description ?? ''),
      allDay,
      start: allDay ? String(e.start.date) : new Date(e.start.dateTime).toISOString(),
      end: allDay
        ? String(e.end?.date ?? nextDay(e.start.date))
        : new Date(e.end?.dateTime ?? e.start.dateTime).toISOString(),
      updated: String(e.updated ?? ''),
      skip: e.status === 'cancelled' || declined,
      key: String(e.iCalUID || e.id || ''),
      organizer: normalizePerson(e.organizer?.email, e.organizer?.displayName),
      attendees: (e.attendees ?? [])
        // deno-lint-ignore no-explicit-any
        .filter((x: any) => !x.resource)
        // deno-lint-ignore no-explicit-any
        .map((x: any) => normalizePerson(x.email, x.displayName))
        .filter((x: Person | null): x is Person => Boolean(x)),
      self:
        // deno-lint-ignore no-explicit-any
        (e.attendees ?? []).find((x: any) => x.self)?.email?.toLowerCase() ??
        (e.organizer?.self ? String(e.organizer.email ?? '').toLowerCase() : undefined),
      join:
        e.hangoutLink ||
        // deno-lint-ignore no-explicit-any
        (e.conferenceData?.entryPoints ?? []).find((x: any) => x.entryPointType === 'video')?.uri ||
        undefined,
    };
  };

  return {
    configured: !!ID && !!SECRET,
    authUrl: (state, redirect) =>
      `${AUTH_URL}?` +
      new URLSearchParams({
        client_id: ID,
        redirect_uri: redirect,
        response_type: 'code',
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
        scope: SCOPE,
      }),
    token: (p, redirect) => form(TOKEN_URL, { client_id: ID, client_secret: SECRET, redirect_uri: redirect, ...p }),
    account: async (t) => jwtEmail(t.id_token),
    async list(access, from, to) {
      const out: Ev[] = [];
      let page = '';
      do {
        // deno-lint-ignore no-explicit-any
        const j: any = await http(
          `${API}/calendars/primary/events?` +
            new URLSearchParams({
              timeMin: from.toISOString(),
              timeMax: to.toISOString(),
              singleEvents: 'true',
              orderBy: 'startTime',
              maxResults: '250',
              ...(page ? { pageToken: page } : {}),
            }),
          access,
        );
        out.push(...(j?.items ?? []).map(toEv));
        page = j?.nextPageToken ?? '';
      } while (page);
      return out;
    },
    async revoke(token: string) {
      if (!token) return;
      await fetch(REVOKE_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      }).catch(() => {});
    },
  };
}

export function microsoft(envOverride?: Record<string, string | undefined>): Provider {
  const get = (k: string, d = '') => envOverride?.[k] ?? env(k, d);
  const ID = get('MS_CLIENT_ID');
  const SECRET = get('MS_CLIENT_SECRET');
  const TENANT = get('MS_TENANT', 'common');
  const API = get('MS_GRAPH', 'https://graph.microsoft.com/v1.0').replace(/\/$/, '');
  const AUTH_URL = get('MS_AUTH_URL', `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`);
  const TOKEN_URL = get('MS_TOKEN_URL', `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`);
  const SCOPE = 'offline_access openid email User.Read Calendars.Read';

  const utc = (s: string) => (/[zZ]|[+-]\d\d:\d\d$/.test(s) ? new Date(s) : new Date(s + 'Z')).toISOString();

  // deno-lint-ignore no-explicit-any
  const toEv = (e: any): Ev => {
    const allDay = !!e.isAllDay;
    return {
      id: String(e.id ?? ''),
      title: String(e.subject ?? '(no title)'),
      notes: String(e.bodyPreview ?? ''),
      allDay,
      start: allDay ? String(e.start.dateTime).slice(0, 10) : utc(String(e.start.dateTime)),
      end: allDay ? String(e.end.dateTime).slice(0, 10) : utc(String(e.end.dateTime)),
      updated: String(e.lastModifiedDateTime ?? ''),
      skip: !!e.isCancelled || e.responseStatus?.response === 'declined',
      key: String(e.iCalUId || e.id || ''),
      organizer: normalizePerson(e.organizer?.emailAddress?.address, e.organizer?.emailAddress?.name),
      attendees: (e.attendees ?? [])
        // deno-lint-ignore no-explicit-any
        .filter((x: any) => x.type !== 'resource')
        // deno-lint-ignore no-explicit-any
        .map((x: any) => normalizePerson(x.emailAddress?.address, x.emailAddress?.name))
        .filter((x: Person | null): x is Person => Boolean(x)),
      join: e.onlineMeeting?.joinUrl || e.onlineMeetingUrl || undefined,
    };
  };

  return {
    configured: !!ID && !!SECRET,
    authUrl: (state, redirect) =>
      `${AUTH_URL}?` +
      new URLSearchParams({
        client_id: ID,
        redirect_uri: redirect,
        response_type: 'code',
        response_mode: 'query',
        prompt: 'select_account',
        scope: SCOPE,
        state,
      }),
    token: (p, redirect) => form(TOKEN_URL, { client_id: ID, client_secret: SECRET, redirect_uri: redirect, scope: SCOPE, ...p }),
    async account(t) {
      // deno-lint-ignore no-explicit-any
      const me: any = await http(`${API}/me`, t.access_token);
      return String(me?.mail ?? me?.userPrincipalName ?? jwtEmail(t.id_token));
    },
    async list(access, from, to) {
      const out: Ev[] = [];
      let url: string | null =
        `${API}/me/calendarView?` +
        new URLSearchParams({
          startDateTime: from.toISOString(),
          endDateTime: to.toISOString(),
          $top: '250',
          $select:
            'id,subject,bodyPreview,start,end,isAllDay,lastModifiedDateTime,isCancelled,responseStatus,iCalUId,organizer,attendees,onlineMeeting,onlineMeetingUrl',
        });
      while (url) {
        // deno-lint-ignore no-explicit-any
        const j: any = await http(url, access, { headers: { Prefer: 'outlook.timezone="UTC"' } });
        out.push(...(j?.value ?? []).map(toEv));
        url = j?.['@odata.nextLink'] ?? null;
      }
      return out;
    },
  };
}
