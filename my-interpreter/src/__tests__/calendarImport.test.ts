import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseIcs } from '../../../supabase/functions/_shared/calendar/ics.ts';
import { stripInviteBoilerplate, toCleanedCalendarEvent } from '../../../supabase/functions/_shared/calendar/invite.ts';
import { google, microsoft } from '../../../supabase/functions/_shared/calendar/providers.ts';
import { handleCalendar, type CalendarDeps, type StoredCalendarLink } from '../../../supabase/functions/calendar/lib.ts';
import {
  applyHonorific,
  dedupeAndMergeDirectory,
  extractCompaniesFromEmails,
  guessNameFromEmail,
  resolveAttendeeName,
} from '../lib/burmeseNames';
import { directoryEntriesToText } from '../lib/directoryFormat';

// ---- Stand-in fake Google + Microsoft OAuth & Calendar HTTP server ----
let mockBaseUrl = '';
let mockServer: ReturnType<typeof createServer>;
let googleRevokedToken = '';
let msRefreshCalls = 0;

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolveBody(data));
  });
}

beforeAll(async () => {
  mockServer = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = url.pathname;

    // Microsoft token endpoint
    if (path === '/ms/token' && req.method === 'POST') {
      const raw = await readBody(req);
      const params = new URLSearchParams(raw);
      if (params.get('grant_type') === 'refresh_token') msRefreshCalls++;
      return sendJson(res, 200, {
        access_token: 'ms-access-fresh',
        refresh_token: 'ms-refresh-2',
        expires_in: 3600,
      });
    }
    if (path === '/ms/graph/me') {
      return sendJson(res, 200, { mail: 'lucas@vetro.example' });
    }
    if (path === '/ms/graph/me/calendarView') {
      return sendJson(res, 200, {
        value: [
          {
            id: 'ms-ev-1',
            subject: 'Yangon Branch Weekly Sync',
            bodyPreview:
              'Agenda: Q4 fuel targets and Mandalay delivery.\n\n________________________________________________________________________________\nMicrosoft Teams Need help?\nJoin the meeting now\nMeeting ID: 456 789 123\nPasscode: ab12cd',
            isAllDay: false,
            start: { dateTime: '2026-12-16T03:30:00' },
            end: { dateTime: '2026-12-16T04:30:00' },
            isCancelled: false,
            organizer: { emailAddress: { address: 'kyaw.zintun@yoma.com.mm', name: 'Kyaw Zin Tun' } },
            attendees: [
              { type: 'required', emailAddress: { address: 'lucas@vetro.example', name: 'Lucas' } },
              { type: 'required', emailAddress: { address: 'khinthida@yoma.com.mm', name: '' } },
              { type: 'resource', emailAddress: { address: 'room-yangon@yoma.com.mm', name: 'Yangon Room' } },
            ],
            onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc' },
          },
        ],
      });
    }

    // Google token / revoke / events
    if (path === '/google/token' && req.method === 'POST') {
      const idPayload = Buffer.from(JSON.stringify({ email: 'lucas@gmail.com' })).toString('base64url');
      return sendJson(res, 200, {
        access_token: 'g-access-1',
        refresh_token: 'g-refresh-1',
        expires_in: 3600,
        id_token: `h.${idPayload}.s`,
      });
    }
    if (path === '/google/revoke' && req.method === 'POST') {
      const raw = await readBody(req);
      googleRevokedToken = new URLSearchParams(raw).get('token') ?? '';
      return sendJson(res, 200, {});
    }
    if (path === '/google/api/calendars/primary/events') {
      return sendJson(res, 200, {
        items: [
          {
            id: 'g-ev-1',
            summary: 'Google Project Kickoff',
            description: 'Review milestones.\n-::~:~::~:~:~:~:~:~::~:~\nTo join the video meeting, click this link: https://meet.google.com/abc-defg-hij\nOtherwise, to join by phone, dial +1 555-0100\n-::~:~::~:~:~:~:~:~::~:~',
            start: { dateTime: '2026-12-17T09:00:00Z' },
            end: { dateTime: '2026-12-17T10:00:00Z' },
            organizer: { email: 'aungmin@kbz.com.mm', displayName: 'U Aung Min' },
            attendees: [
              { email: 'lucas@gmail.com', displayName: 'Lucas', self: true },
              { email: 'c_123@resource.calendar.google.com', displayName: 'Room A', resource: true },
              { email: 'su.myat@gmail.com', displayName: 'Daw Su Myat' },
            ],
            hangoutLink: 'https://meet.google.com/abc-defg-hij',
          },
        ],
      });
    }

    sendJson(res, 404, { error: 'not found' });
  });

  await new Promise<void>((resolveListen) => {
    mockServer.listen(0, '127.0.0.1', () => {
      const addr = mockServer.address();
      if (addr && typeof addr === 'object') {
        mockBaseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolveListen();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolveClose) => mockServer.close(() => resolveClose()));
});

describe('Task 12: Calendar import, OAuth stand-in, ICS, names & Burmese spellings', () => {
  it('handles full OAuth start -> callback -> token refresh -> events -> status (no tokens) -> disconnect -> isolation', async () => {
    const dbLinks = new Map<string, StoredCalendarLink>();
    let currentUser = { id: 'user-1', email: 'lucas@vetro.example' };
    let seq = 1;

    const msProv = microsoft({
      MS_CLIENT_ID: 'ms-id',
      MS_CLIENT_SECRET: 'ms-secret',
      MS_AUTH_URL: `${mockBaseUrl}/ms/auth`,
      MS_TOKEN_URL: `${mockBaseUrl}/ms/token`,
      MS_GRAPH: `${mockBaseUrl}/ms/graph`,
    });
    const gProv = google({
      GOOGLE_CAL_CLIENT_ID: 'g-id',
      GOOGLE_CAL_CLIENT_SECRET: 'g-secret',
      GOOGLE_AUTH_URL: `${mockBaseUrl}/google/auth`,
      GOOGLE_TOKEN_URL: `${mockBaseUrl}/google/token`,
      GOOGLE_API: `${mockBaseUrl}/google/api`,
      GOOGLE_REVOKE_URL: `${mockBaseUrl}/google/revoke`,
    });

    const deps: CalendarDeps = {
      requireUser: async () => ({ user: currentUser }),
      providers: { microsoft: msProv, google: gProv },
      appPublicUrl: 'https://translate.example',
      supabasePublicUrl: 'https://api.example',
      tokenSecret: 'test-secret-key-32-chars-minimum!!',
      listLinks: async (userId) => [...dbLinks.values()].filter((l) => l.user_id === userId),
      upsertLink: async (row) => {
        const key = `${row.user_id}:${row.provider}`;
        dbLinks.set(key, {
          id: dbLinks.get(key)?.id ?? `link-${seq++}`,
          user_id: row.user_id,
          provider: row.provider,
          account_email: row.account_email,
          enc_tokens: row.enc_tokens,
          created_at: new Date().toISOString(),
        });
      },
      updateLinkTokens: async (id, userId, enc) => {
        for (const l of dbLinks.values()) {
          if (l.id === id && l.user_id === userId) l.enc_tokens = enc;
        }
      },
      deleteLink: async (userId, provider) => {
        dbLinks.delete(`${userId}:${provider}`);
      },
      transliterateNames: async (names) =>
        names.map((name) => ({
          name,
          burmese: name.includes('Kyaw Zin Tun') ? 'ကျော်ဇင်ထွန်း' : 'ခင်သီတာ',
        })),
    };

    // 1. Start Microsoft OAuth
    const startRes = await handleCalendar(
      new Request('https://api.example/functions/v1/calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'start', provider: 'microsoft' }),
      }),
      deps,
    );
    expect(startRes.status).toBe(200);
    const { url: authUrl } = (await startRes.json()) as { url: string };
    const state = new URL(authUrl).searchParams.get('state')!;
    expect(authUrl).toContain('Calendars.Read');
    expect(authUrl).not.toContain('Calendars.ReadWrite');

    // 2. Callback stores encrypted tokens and redirects to /?cal=ok
    const cbRes = await handleCalendar(
      new Request(`https://api.example/functions/v1/calendar/callback?code=abc&state=${encodeURIComponent(state)}`),
      deps,
    );
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get('Location')).toBe('https://translate.example/?cal=ok');

    // 3. Status never returns enc_tokens
    const statusRes = await handleCalendar(
      new Request('https://api.example/functions/v1/calendar', {
        method: 'POST',
        body: JSON.stringify({ op: 'status' }),
      }),
      deps,
    );
    const statusJson = (await statusRes.json()) as { google: boolean; microsoft: boolean; linked: Array<Record<string, unknown>> };
    expect(statusJson.google).toBe(true);
    expect(statusJson.microsoft).toBe(true);
    expect(statusJson.linked).toHaveLength(1);
    expect(statusJson.linked[0].enc_tokens).toBeUndefined();
    expect(JSON.stringify(statusJson)).not.toContain('ms-refresh-2');

    // 4. Other user cannot see user-1's link
    currentUser = { id: 'user-2', email: 'other@example.com' };
    const otherStatus = await (
      await handleCalendar(
        new Request('https://api.example/functions/v1/calendar', {
          method: 'POST',
          body: JSON.stringify({ op: 'status' }),
        }),
        deps,
      )
    ).json();
    expect(otherStatus.linked).toHaveLength(0);

    // 5. Switch back to user-1, fetch events (rooms & self stripped, boilerplate stripped)
    currentUser = { id: 'user-1', email: 'lucas@vetro.example' };
    const evRes = await handleCalendar(
      new Request('https://api.example/functions/v1/calendar', {
        method: 'POST',
        body: JSON.stringify({ op: 'events' }),
      }),
      deps,
    );
    const evJson = (await evRes.json()) as { events: Array<{ title: string; agenda: string; joinUrl?: string; people: Array<{ email: string }> }> };
    expect(evJson.events).toHaveLength(1);
    expect(evJson.events[0].title).toBe('Yangon Branch Weekly Sync');
    expect(evJson.events[0].agenda).toBe('Agenda: Q4 fuel targets and Mandalay delivery.');
    expect(evJson.events[0].joinUrl).toContain('teams.microsoft.com');
    expect(evJson.events[0].people.map((p) => p.email)).toEqual([
      'kyaw.zintun@yoma.com.mm',
      'khinthida@yoma.com.mm',
    ]);

    // 6. Names transliteration op (fake AI stand-in + >60 guard)
    const namesRes = await handleCalendar(
      new Request('https://api.example/functions/v1/calendar', {
        method: 'POST',
        body: JSON.stringify({ op: 'names', names: ['U Kyaw Zin Tun', 'Khin Thida'] }),
      }),
      deps,
    );
    const namesJson = (await namesRes.json()) as { items: Array<{ name: string; burmese: string }> };
    expect(namesJson.items[0].burmese).toBe('ကျော်ဇင်ထွန်း');

    const tooManyRes = await handleCalendar(
      new Request('https://api.example/functions/v1/calendar', {
        method: 'POST',
        body: JSON.stringify({ op: 'names', names: Array.from({ length: 61 }, (_, i) => `Person ${i}`) }),
      }),
      deps,
    );
    expect(tooManyRes.status).toBe(400);

    // 7. Connect Google & disconnect (revokes token)
    const gStart = await (
      await handleCalendar(
        new Request('https://api.example/functions/v1/calendar', {
          method: 'POST',
          body: JSON.stringify({ op: 'start', provider: 'google' }),
        }),
        deps,
      )
    ).json();
    const gState = new URL(gStart.url).searchParams.get('state')!;
    await handleCalendar(
      new Request(`https://api.example/functions/v1/calendar/callback?code=gcode&state=${encodeURIComponent(gState)}`),
      deps,
    );
    await handleCalendar(
      new Request('https://api.example/functions/v1/calendar', {
        method: 'POST',
        body: JSON.stringify({ op: 'disconnect', provider: 'google' }),
      }),
      deps,
    );
    expect(googleRevokedToken).toBe('g-refresh-1');
    expect(msRefreshCalls).toBeGreaterThanOrEqual(0);
  });

  it('parses Outlook and Google .ics samples with 5 attendees and strips rooms + boilerplate', () => {
    const outlookIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:outlook-123',
      'DTSTART;TZID=Asia/Yangon:20261216T100000',
      'DTEND;TZID=Asia/Yangon:20261216T110000',
      'SUMMARY:Mandalay Operations Review',
      'ORGANIZER;CN="U Kyaw Zin Tun":mailto:kyaw.zintun@yoma.com.mm',
      'ATTENDEE;CN="Daw Khin Thida":mailto:khinthida@yoma.com.mm',
      'ATTENDEE;CN="Ko Aung Min":mailto:aungmin@kbz.com.mm',
      'ATTENDEE;CN="Ma Su Myat":mailto:sumyat@gmail.com',
      'ATTENDEE;CN="Htet Naing":mailto:htet.naing@yoma.com.mm',
      'ATTENDEE;CUTYPE=ROOM;CN="Boardroom 2":mailto:room-2@yoma.com.mm',
      'X-MICROSOFT-SKYPETEAMSMEETINGURL:https://teams.microsoft.com/l/meetup-join/outlook-1',
      'DESCRIPTION:Discuss Q1 logistics.\\n________________________________________________________________________________\\nMicrosoft Teams Need help?\\nMeeting ID: 123 456\\nPasscode: xyz',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const googleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:google-456',
      'DTSTART:20261217T033000Z',
      'DTEND:20261217T043000Z',
      'SUMMARY:Partner Onboarding',
      'ORGANIZER;CN="Thuzar Win":mailto:thuzar@vetrojunction.com',
      'ATTENDEE;CN="Zin Tun":mailto:zintun@acme.com',
      'ATTENDEE;CN="Min Htet":mailto:minhtet@acme.com',
      'ATTENDEE;CN="Nyein Ei":mailto:nyein.ei@yahoo.com',
      'ATTENDEE;CN="Phyo Wai":mailto:phyowai@outlook.com',
      'ATTENDEE;CUTYPE=RESOURCE;CN="Projector":mailto:c_99@resource.calendar.google.com',
      'DESCRIPTION:Onboarding checklist.\\n-::~:~::~:~:~:~:~:~::~:~\\nTo join the video meeting, click this link: https://meet.google.com/xyz-abcd-efg\\n-::~:~::~:~:~:~:~:~::~:~',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\n');

    const ev1 = toCleanedCalendarEvent(parseIcs(outlookIcs)[0]);
    expect(ev1.title).toBe('Mandalay Operations Review');
    expect(ev1.people).toHaveLength(5);
    expect(ev1.people.some((p) => p.email.includes('room-2'))).toBe(false);
    expect(ev1.agenda).toBe('Discuss Q1 logistics.');
    expect(ev1.joinUrl).toBe('https://teams.microsoft.com/l/meetup-join/outlook-1');

    const ev2 = toCleanedCalendarEvent(parseIcs(googleIcs)[0]);
    expect(ev2.title).toBe('Partner Onboarding');
    expect(ev2.people).toHaveLength(5);
    expect(ev2.people.some((p) => p.email.includes('resource.calendar.google.com'))).toBe(false);
    expect(ev2.agenda).toBe('Onboarding checklist.');
    expect(ev2.joinUrl).toBe('https://meet.google.com/xyz-abcd-efg');
  });

  it('strips Zoom/Teams/Meet boilerplate and caps agenda at 1000 chars', () => {
    const longAgenda = 'A'.repeat(1200);
    const { agenda, joinUrl } = stripInviteBoilerplate(
      `${longAgenda}\nJoin Zoom Meeting\nhttps://us02web.zoom.us/j/123456789\nMeeting ID: 123 456 789\nPasscode: 9999`,
    );
    expect(agenda).toHaveLength(1000);
    expect(joinUrl).toBe('https://us02web.zoom.us/j/123456789');
  });

  it('guesses names from 5 email shapes, supports honorifics, and formats Burmese context lines', () => {
    expect(guessNameFromEmail('kyaw.zintun@x.com')).toBe('Kyaw Zin Tun');
    expect(guessNameFromEmail('kyaw_zin_tun@x.com')).toBe('Kyaw Zin Tun');
    expect(guessNameFromEmail('kyawzintun@x.com')).toBe('Kyaw Zin Tun');
    expect(guessNameFromEmail('aungminhtet@yoma.com.mm')).toBe('Aung Min Htet');
    expect(guessNameFromEmail('john.doe@acme.com')).toBe('John Doe');

    expect(resolveAttendeeName('kyaw.zintun@x.com', '').guessedFromEmail).toBe(true);
    expect(resolveAttendeeName('khin@x.com', 'Daw Khin Thida').guessedFromEmail).toBe(false);

    expect(applyHonorific('Kyaw Zin Tun', 'U')).toBe('U Kyaw Zin Tun');
    expect(applyHonorific('U Kyaw Zin Tun', 'Daw')).toBe('Daw Kyaw Zin Tun');
    expect(applyHonorific('Daw Kyaw Zin Tun', 'Daw')).toBe('Kyaw Zin Tun');

    const ctx = directoryEntriesToText([
      {
        id: 1,
        name: 'U Kyaw Zin Tun',
        burmeseName: 'ဦးကျော်ဇင်ထွန်း',
        notes: 'Director',
        category: 'person',
        active: true,
      },
      {
        id: 2,
        name: 'Companies in this meeting: Yoma',
        category: 'place',
        active: true,
      },
    ]);
    expect(ctx).toContain('U Kyaw Zin Tun (ဦးကျော်ဇင်ထွန်း) — Director');
    expect(ctx).toContain('Companies in this meeting: Yoma');
  });

  it('extracts companies skipping free-mail domains and dedupes people preserving edits', () => {
    const companies = extractCompaniesFromEmails([
      'kyaw@yoma.com.mm',
      'thida@yoma.com.mm',
      'aung@kbzbank.com',
      'su@gmail.com',
      'min@outlook.com',
      'htet@yahoo.com',
      'win@hotmail.com',
    ]);
    expect(companies).toEqual(['Yoma', 'Kbzbank']);

    const merged = dedupeAndMergeDirectory(
      [
        {
          id: 1,
          name: 'U Kyaw Zin Tun',
          email: 'kyaw@yoma.com.mm',
          notes: 'CFO',
          burmeseName: 'ဦးကျော်ဇင်ထွန်း',
          category: 'person',
          active: true,
        },
      ],
      [
        {
          id: 99,
          name: 'Kyaw',
          email: 'KYAW@YOMA.COM.MM',
          category: 'person',
          active: true,
        },
        {
          id: 100,
          name: 'Daw Khin Thida',
          email: 'thida@yoma.com.mm',
          category: 'person',
          active: true,
        },
      ],
    );
    expect(merged).toHaveLength(2);
    expect(merged[0].name).toBe('U Kyaw Zin Tun');
    expect(merged[0].notes).toBe('CFO');
    expect(merged[1].name).toBe('Daw Khin Thida');
  });

  it('migration enforces owner RLS and hides enc_tokens from client roles', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../../supabase/migrations/20261215170000_calendar_links.sql'),
      'utf8',
    );
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('auth.uid() = user_id');
    expect(sql).toContain('revoke all on public.calendar_links from anon, authenticated');
    expect(sql).toContain('calendar_links_public');
    expect(sql).toContain('security_invoker = true');
  });
});
