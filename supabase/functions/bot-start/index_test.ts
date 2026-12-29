import { assertEquals } from 'jsr:@std/assert@1';
import { handleBotStart, handleBotStatus, handleBotStop, type BotApiDeps } from '../_shared/botApi.ts';
import type { BotMeetingRow } from '../_shared/botMeetings.ts';

function jsonReq(path: string, body: unknown, token = 'user-token'): Request {
  return new Request(`http://local/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function makeDeps(opts: {
  userId?: string;
  balance?: number;
  owner?: boolean;
  meetings?: BotMeetingRow[];
  attendees?: Array<Record<string, unknown>>;
  directory?: Array<Record<string, unknown>>;
}): { deps: BotApiDeps; meetings: BotMeetingRow[]; created: Record<string, unknown>[] } {
  const meetings = opts.meetings ?? [];
  const attendees = opts.attendees ?? [];
  const directory = opts.directory ?? [];
  const created: Record<string, unknown>[] = [];
  const userId = opts.userId ?? 'user-1';
  const deps: BotApiDeps = {
    requireUser: async (req) => {
      const auth = req.headers.get('Authorization');
      if (!auth?.startsWith('Bearer ')) {
        return {
          response: new Response(JSON.stringify({ error: 'login_required' }), { status: 401 }),
        };
      }
      return { user: { id: userId } };
    },
    requireUserWithBalance: async (req) => {
      const auth = req.headers.get('Authorization');
      if (!auth?.startsWith('Bearer ')) {
        return {
          response: new Response(JSON.stringify({ error: 'login_required' }), { status: 401 }),
        };
      }
      if (!opts.owner && (opts.balance ?? 100) <= 0) {
        return {
          response: new Response(JSON.stringify({ error: 'no_balance' }), { status: 402 }),
        };
      }
      return {
        billing: {
          user: { id: userId },
          owner: Boolean(opts.owner),
          secondsRemaining: opts.owner ? null : (opts.balance ?? 100),
        },
      };
    },
    rest: async (path, init = {}) => {
      const method = (init.method ?? 'GET').toUpperCase();
      if (path === 'bot_meetings' && method === 'POST') {
        const row = {
          id: 'meet-1',
          billed_seconds: 0,
          saved_meeting_id: null,
          recall_bot_id: null,
          ended_at: null,
          created_at: new Date().toISOString(),
          ...(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>),
        } as BotMeetingRow;
        meetings.push(row);
        return new Response(JSON.stringify([row]), { status: 201 });
      }
      if (path.startsWith('bot_meetings?meeting_key=eq.') && method === 'GET') {
        const key = decodeURIComponent(path.split('meeting_key=eq.')[1]?.split('&')[0] ?? '');
        const active = ['creating', 'joining', 'lobby', 'recording'];
        const hit = meetings.filter((m) => m.meeting_key === key && active.includes(String(m.status)));
        return new Response(JSON.stringify(hit), { status: 200 });
      }
      if (path.startsWith('bot_meetings?id=eq.') && method === 'PATCH') {
        const id = decodeURIComponent(path.split('id=eq.')[1]?.split('&')[0] ?? '');
        const patch = JSON.parse(String(init.body ?? '{}')) as Partial<BotMeetingRow>;
        const row = meetings.find((m) => m.id === id);
        if (row) Object.assign(row, patch);
        return new Response(null, { status: 204 });
      }
      if (path.startsWith('bot_meetings?id=eq.')) {
        const id = decodeURIComponent(path.split('id=eq.')[1]?.split('&')[0] ?? '');
        const row = meetings.find((m) => m.id === id);
        return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
      }
      if (path.startsWith('bot_segments')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (path.startsWith('bot_attendees')) {
        return new Response(JSON.stringify(attendees), { status: 200 });
      }
      if (path.startsWith('interpreter_workspace')) {
        return new Response(JSON.stringify([{ people_directory: directory }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    },
    recall: {
      async createBot(body) {
        created.push(body);
        return { id: 'recall-bot-1' };
      },
      async getBot() {
        return { status_changes: [{ code: 'in_waiting_room' }] };
      },
      async leaveCall() {},
    },
    relaySecret: () => 'relay-secret',
    relayWsBase: () => 'wss://relay.example',
    now: () => Date.now(),
    statusCache: new Map(),
  };
  return { deps, meetings, created };
}

Deno.test('bot-start rejects a bad link', async () => {
  const { deps } = makeDeps({});
  const res = await handleBotStart(jsonReq('bot-start', { meetingUrl: 'https://example.com/x' }), deps);
  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(String(body.error).includes('Teams, Zoom, or Google Meet'), true);
});

Deno.test('bot-start rejects no balance', async () => {
  const { deps } = makeDeps({ balance: 0 });
  const res = await handleBotStart(
    jsonReq('bot-start', { meetingUrl: 'https://teams.microsoft.com/l/meetup-join/abc' }),
    deps,
  );
  assertEquals(res.status, 402);
});

Deno.test('bot-start happy path creates a Recall bot and returns the meeting id', async () => {
  const { deps, created, meetings } = makeDeps({});
  const res = await handleBotStart(
    jsonReq('bot-start', {
      meetingUrl: 'https://teams.microsoft.com/l/meetup-join/abc',
      subject: 'Fuel',
    }),
    deps,
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.botMeetingId, 'meet-1');
  assertEquals(created.length, 1);
  assertEquals(created[0]?.bot_name, 'Myanmar Meeting Assistant');
  assertEquals(meetings[0]?.recall_bot_id, 'recall-bot-1');
  const rec = created[0]?.recording_config as {
    retention?: unknown;
    audio_separate_raw?: unknown;
    realtime_endpoints?: Array<{ url?: string; events?: string[] }>;
  };
  assertEquals(rec.retention, { type: 'timed', hours: 120 });
  assertEquals(Boolean(rec.audio_separate_raw), true);
  assertEquals(String(rec.realtime_endpoints?.[0]?.url).includes('/ws/?t='), true);
  const events = rec.realtime_endpoints?.[0]?.events ?? [];
  assertEquals(events.includes('audio_separate_raw.data'), true);
  assertEquals(events.includes('participant_events.join'), true);
  assertEquals(events.includes('participant_events.leave'), true);
  assertEquals(events.includes('participant_events.update'), true);
});

Deno.test('bot-status wrong owner is not found', async () => {
  const { deps } = makeDeps({
    userId: 'user-2',
    meetings: [
      {
        id: 'meet-1',
        user_id: 'user-1',
        meeting_url: 'https://teams.microsoft.com/x',
        recall_bot_id: 'recall-bot-1',
        status: 'joining',
        status_detail: 'Sending the bot…',
        saved_meeting_id: null,
        subject: null,
        meeting_context: null,
        glossary: null,
        started_at: null,
        ended_at: null,
        billed_seconds: 0,
        created_at: null,
      },
    ],
  });
  const res = await handleBotStatus(jsonReq('bot-status', { botMeetingId: 'meet-1', afterIdx: 0 }), deps);
  assertEquals(res.status, 404);
});

Deno.test('bot-status returns attendees only to the owner', async () => {
  const meeting: BotMeetingRow = {
    id: 'meet-1',
    user_id: 'user-1',
    meeting_url: 'https://teams.microsoft.com/x',
    recall_bot_id: 'recall-bot-1',
    status: 'recording',
    status_detail: '2',
    saved_meeting_id: null,
    subject: null,
    meeting_context: null,
    glossary: null,
    started_at: '2026-12-24T04:00:00.000Z',
    ended_at: null,
    billed_seconds: 0,
    created_at: null,
  };
  const attendees = [
    {
      participant_id: 1,
      name: 'Aye Chan',
      is_host: true,
      joined_at: '2026-12-24T04:00:00.000Z',
      left_at: null,
    },
    {
      participant_id: 2,
      name: '09111222333',
      is_host: false,
      joined_at: '2026-12-24T04:01:00.000Z',
      left_at: null,
    },
  ];
  const directory = [{ id: 'p1', name: 'Aye Chan', position: 'Branch Manager' }];

  const owner = makeDeps({ meetings: [meeting], attendees, directory });
  const ownerRes = await handleBotStatus(jsonReq('bot-status', { botMeetingId: 'meet-1', afterIdx: 0 }), owner.deps);
  assertEquals(ownerRes.status, 200);
  const ownerBody = await ownerRes.json();
  assertEquals(Array.isArray(ownerBody.attendees), true);
  assertEquals(ownerBody.attendees.length, 2);
  assertEquals(ownerBody.attendees[0].matchedPersonId, 'p1');
  assertEquals(ownerBody.attendees[0].position, 'Branch Manager');
  assertEquals(ownerBody.attendees[1].matchedPersonId, null);
  assertEquals(ownerBody.attendees[1].displayName, 'Phone caller');

  const stranger = makeDeps({ userId: 'user-2', meetings: [meeting], attendees, directory });
  const strangerRes = await handleBotStatus(
    jsonReq('bot-status', { botMeetingId: 'meet-1', afterIdx: 0 }),
    stranger.deps,
  );
  assertEquals(strangerRes.status, 404);
  const strangerBody = await strangerRes.json();
  assertEquals(strangerBody.attendees, undefined);
});

Deno.test('bot-stop marks the meeting ended for the owner', async () => {
  const { deps, meetings } = makeDeps({
    meetings: [
      {
        id: 'meet-1',
        user_id: 'user-1',
        meeting_url: 'https://teams.microsoft.com/x',
        recall_bot_id: 'recall-bot-1',
        status: 'recording',
        status_detail: '2',
        saved_meeting_id: null,
        subject: null,
        meeting_context: null,
        glossary: null,
        started_at: null,
        ended_at: null,
        billed_seconds: 60,
        created_at: null,
      },
    ],
  });
  const res = await handleBotStop(jsonReq('bot-stop', { botMeetingId: 'meet-1' }), deps);
  assertEquals(res.status, 200);
  assertEquals(meetings[0]?.status, 'ended');
});

Deno.test('bot-start: same link twice returns the SAME bot, never a second one', async () => {
  const { deps, created } = makeDeps({});
  const link = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a1%7d';
  const a = await handleBotStart(jsonReq('bot-start', { meetingUrl: link }), deps);
  const first = await a.json();
  const again = link.replace('context=%7b%22Tid%22%3a1%7d', 'context=%7b%22Tid%22%3a2%7d');
  const b = await handleBotStart(jsonReq('bot-start', { meetingUrl: again }), deps);
  const second = await b.json();
  assertEquals(b.status, 200);
  assertEquals(second.botMeetingId, first.botMeetingId);
  assertEquals(second.alreadyRunning, true);
  assertEquals(created.length, 1);
});

Deno.test('bot-start: a different user cannot add a second bot to a meeting already covered', async () => {
  const shared: BotMeetingRow[] = [];
  const one = makeDeps({ userId: 'user-1', meetings: shared });
  const two = makeDeps({ userId: 'user-2', meetings: shared });
  const link = 'https://meet.google.com/abc-defg-hij';
  await handleBotStart(jsonReq('bot-start', { meetingUrl: link }), one.deps);
  const res = await handleBotStart(jsonReq('bot-start', { meetingUrl: link }), two.deps);
  assertEquals(res.status, 409);
  assertEquals(two.created.length, 0);
});

Deno.test('bot-start: an ended meeting does not block starting again', async () => {
  const { deps, meetings, created } = makeDeps({});
  const link = 'https://meet.google.com/xyz-abcd-efg';
  await handleBotStart(jsonReq('bot-start', { meetingUrl: link }), deps);
  meetings[0].status = 'ended';
  const res = await handleBotStart(jsonReq('bot-start', { meetingUrl: link }), deps);
  assertEquals(res.status, 200);
  assertEquals(created.length, 2);
});
