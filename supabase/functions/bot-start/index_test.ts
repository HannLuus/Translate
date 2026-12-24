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
}): { deps: BotApiDeps; meetings: BotMeetingRow[]; created: Record<string, unknown>[] } {
  const meetings = opts.meetings ?? [];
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
  assertEquals(created[0]?.bot_name, 'Vetro Junction Interpreter');
  assertEquals(meetings[0]?.recall_bot_id, 'recall-bot-1');
  const rec = created[0]?.recording_config as { audio_separate_raw?: unknown; realtime_endpoints?: Array<{ url?: string }> };
  assertEquals(Boolean(rec.audio_separate_raw), true);
  assertEquals(String(rec.realtime_endpoints?.[0]?.url).includes('/ws/?t='), true);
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
