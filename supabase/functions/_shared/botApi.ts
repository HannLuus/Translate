import { corsHeaders, handleCors } from './cors.ts';
import { requireUser, requireUserWithBalance } from './billing.ts';
import { rest } from './supabaseAuth.ts';
import {
  BOT_NAME,
  isAllowedMeetingUrl,
  latestRecallStatus,
  ACTIVE_BOT_STATUSES,
  meetingKey,
  mapRecallStatus,
  plainStatusDetail,
  recallApiBase,
  recallAuthHeader,
  relayWebsocketUrl,
  signBotRelayToken,
  type BotMeetingRow,
  type BotMeetingStatus,
  type BotSegmentRow,
} from './botMeetings.ts';
import { matchAttendees, type DirectoryPerson } from './botAttendees.ts';

const JSON_HEADERS = { ...corsHeaders, 'Content-Type': 'application/json' };

export type RecallClient = {
  createBot: (body: Record<string, unknown>) => Promise<{ id: string }>;
  getBot: (id: string) => Promise<{ status_changes?: Array<{ code?: string; sub_code?: string | null }> }>;
  leaveCall: (id: string) => Promise<void>;
};

export type BotApiDeps = {
  requireUserWithBalance: typeof requireUserWithBalance;
  requireUser: typeof requireUser;
  rest: typeof rest;
  recall: RecallClient;
  relaySecret: () => string;
  relayWsBase: () => string;
  now: () => number;
  statusCache: Map<string, { at: number; bot: { status_changes?: Array<{ code?: string; sub_code?: string | null }> } }>;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function envRecall(): RecallClient {
  const key = Deno.env.get('RECALL_API_KEY')?.trim() ?? '';
  const region = Deno.env.get('RECALL_REGION')?.trim() || 'ap-northeast-1';
  const base = recallApiBase(region);
  const headers = {
    Authorization: recallAuthHeader(key),
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  return {
    async createBot(body) {
      if (!key) throw new Error('Recall is not configured');
      const res = await fetch(`${base}/bot`, { method: 'POST', headers, body: JSON.stringify(body) });
      if (!res.ok) {
        throw new Error(`Could not send the bot (${res.status})`);
      }
      const data = (await res.json()) as { id?: string };
      if (!data?.id) throw new Error('Could not send the bot');
      return { id: data.id };
    },
    async getBot(id) {
      if (!key) throw new Error('Recall is not configured');
      const res = await fetch(`${base}/bot/${encodeURIComponent(id)}`, { method: 'GET', headers });
      if (!res.ok) throw new Error(`Could not read bot status (${res.status})`);
      return (await res.json()) as { status_changes?: Array<{ code?: string; sub_code?: string | null }> };
    },
    async leaveCall(id) {
      if (!key) throw new Error('Recall is not configured');
      const res = await fetch(`${base}/bot/${encodeURIComponent(id)}/leave_call`, {
        method: 'POST',
        headers,
        body: '{}',
      });
      if (!res.ok && res.status !== 400) {
        throw new Error(`Could not stop the bot (${res.status})`);
      }
    },
  };
}

const defaultCache = new Map<string, { at: number; bot: { status_changes?: Array<{ code?: string; sub_code?: string | null }> } }>();

export function defaultBotApiDeps(): BotApiDeps {
  return {
    requireUserWithBalance,
    requireUser,
    rest,
    recall: envRecall(),
    relaySecret: () => Deno.env.get('BOT_RELAY_SECRET')?.trim() ?? '',
    relayWsBase: () => Deno.env.get('BOT_RELAY_WS_URL')?.trim() ?? '',
    now: () => Date.now(),
    statusCache: defaultCache,
  };
}

async function loadOwnedMeeting(
  deps: BotApiDeps,
  botMeetingId: string,
  userId: string,
): Promise<BotMeetingRow | null> {
  const res = await deps.rest(
    `bot_meetings?id=eq.${encodeURIComponent(botMeetingId)}&select=*&limit=1`,
  );
  if (!res.ok) throw new Error('Could not load the meeting');
  const rows = (await res.json()) as BotMeetingRow[];
  const row = rows[0];
  if (!row || row.user_id !== userId) return null;
  return row;
}

async function patchMeeting(deps: BotApiDeps, id: string, patch: Record<string, unknown>): Promise<void> {
  const res = await deps.rest(`bot_meetings?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error('Could not update the meeting');
}

/** How long Recall.ai keeps a meeting recording. */
export const RECORDING_KEPT_HOURS = 5 * 24;

export async function handleBotStart(req: Request, deps: BotApiDeps = defaultBotApiDeps()): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const gate = await deps.requireUserWithBalance(req);
  if ('response' in gate) return gate.response;

  let body: { meetingUrl?: unknown; subject?: unknown; meetingContext?: unknown; glossary?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: 'Please paste a Teams, Zoom, or Meet link.' }, 400);
  }

  const meetingUrl = typeof body.meetingUrl === 'string' ? body.meetingUrl.trim() : '';
  if (!isAllowedMeetingUrl(meetingUrl)) {
    return json({ error: 'Please paste a Teams, Zoom, or Google Meet link that starts with https.' }, 400);
  }

  const secret = deps.relaySecret();
  const wsBase = deps.relayWsBase();
  if (!secret || !wsBase) {
    return json({ error: 'The meeting bot is not set up yet.' }, 503);
  }

  // One assistant per meeting: never send a second bot to the same meeting.
  const key = meetingKey(meetingUrl);
  const findActive = async (): Promise<BotMeetingRow | null> => {
    const res = await deps.rest(
      `bot_meetings?meeting_key=eq.${encodeURIComponent(key)}&status=in.(${ACTIVE_BOT_STATUSES.join(',')})&select=*&order=created_at.desc&limit=1`,
    );
    if (!res.ok) return null;
    return ((await res.json()) as BotMeetingRow[])[0] ?? null;
  };
  const existing = await findActive();
  if (existing) {
    let live = true;
    const ageMs = deps.now() - Date.parse(existing.created_at ?? '');
    if (Number.isFinite(ageMs) && ageMs > 8 * 3600 * 1000) live = false;
    else if (existing.recall_bot_id) {
      try {
        const refreshed = await refreshFromRecall(deps, existing);
        if (refreshed.status === 'ended' || refreshed.status === 'failed') live = false;
      } catch {
        /* if Recall cannot be asked, trust our record */
      }
    }
    if (live) {
      if (existing.user_id === gate.billing.user.id) {
        return json({ botMeetingId: existing.id, alreadyRunning: true });
      }
      return json({ error: 'The Myanmar Meeting Assistant is already in this meeting.' }, 409);
    }
    await patchMeeting(deps, existing.id, {
      status: 'ended',
      status_detail: 'The meeting has ended',
      ended_at: new Date(deps.now()).toISOString(),
    });
  }

  const insert = await deps.rest('bot_meetings', {
    method: 'POST',
    prefer: 'return=representation',
    body: JSON.stringify({
      user_id: gate.billing.user.id,
      meeting_url: meetingUrl,
      meeting_key: key,
      status: 'creating',
      status_detail: 'Sending the bot…',
      subject: typeof body.subject === 'string' ? body.subject : null,
      meeting_context: typeof body.meetingContext === 'string' ? body.meetingContext : null,
      glossary: body.glossary ?? null,
      started_at: new Date(deps.now()).toISOString(),
    }),
  });
  if (!insert.ok) {
    // Two taps at the same moment: the database allows only one active bot per meeting.
    const raced = await findActive();
    if (raced && raced.user_id === gate.billing.user.id) return json({ botMeetingId: raced.id, alreadyRunning: true });
    if (raced) return json({ error: 'The Myanmar Meeting Assistant is already in this meeting.' }, 409);
    return json({ error: 'Could not start the meeting bot.' }, 500);
  }
  const rows = (await insert.json()) as BotMeetingRow[];
  const row = rows[0];
  if (!row?.id) return json({ error: 'Could not start the meeting bot.' }, 500);

  try {
    const token = await signBotRelayToken(secret, row.id);
    const created = await deps.recall.createBot({
      meeting_url: meetingUrl,
      bot_name: BOT_NAME,
      recording_config: {
        // Sound and picture are deleted by Recall.ai 5 days after the meeting (Lucas, 29 Dec 2026).
        // The privacy texts promise this: change both together.
        retention: { type: 'timed', hours: RECORDING_KEPT_HOURS },
        audio_separate_raw: {},
        realtime_endpoints: [
          {
            type: 'websocket',
            url: relayWebsocketUrl(wsBase, token),
            events: [
              'audio_separate_raw.data',
              'participant_events.join',
              'participant_events.leave',
              'participant_events.update',
            ],
          },
        ],
      },
    });
    await patchMeeting(deps, row.id, {
      recall_bot_id: created.id,
      status: 'joining',
      status_detail: 'Sending the bot…',
    });
    return json({ botMeetingId: row.id });
  } catch (err) {
    await patchMeeting(deps, row.id, {
      status: 'failed',
      status_detail: 'This meeting does not allow bots — use screen sharing instead',
      ended_at: new Date(deps.now()).toISOString(),
    }).catch(() => {});
    const msg = err instanceof Error ? err.message : 'Could not send the bot';
    return json({ error: msg }, 502);
  }
}

export async function handleBotStop(req: Request, deps: BotApiDeps = defaultBotApiDeps()): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const gate = await deps.requireUserWithBalance(req);
  if ('response' in gate) {
    // Stopping is allowed even with no balance; fall back to login-only by retrying require via the same gate.
    // requireUserWithBalance already returned 401/402. For 402 we still want the owner to stop.
    if (gate.response.status !== 402) return gate.response;
  }

  const authGate = 'response' in gate ? null : gate;
  let userId = authGate?.billing.user.id ?? null;
  if (!userId) {
    const auth = await deps.requireUser(req);
    if ('response' in auth) return auth.response;
    userId = auth.user.id;
  }

  let body: { botMeetingId?: unknown; savedMeetingId?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: 'Missing meeting id' }, 400);
  }
  const botMeetingId = typeof body.botMeetingId === 'string' ? body.botMeetingId.trim() : '';
  if (!botMeetingId) return json({ error: 'Missing meeting id' }, 400);

  const row = await loadOwnedMeeting(deps, botMeetingId, userId);
  if (!row) return json({ error: 'Meeting not found' }, 404);

  if (row.recall_bot_id && row.status !== 'ended' && row.status !== 'failed') {
    try {
      await deps.recall.leaveCall(row.recall_bot_id);
    } catch {
      /* still mark ended so the app can save */
    }
  }

  const patch: Record<string, unknown> = {
    status: row.status === 'failed' ? 'failed' : 'ended',
    status_detail: row.status_detail === 'Your hours ran out' ? row.status_detail : 'The meeting has ended',
    ended_at: new Date(deps.now()).toISOString(),
  };
  if (typeof body.savedMeetingId === 'string' && body.savedMeetingId.trim()) {
    patch.saved_meeting_id = body.savedMeetingId.trim();
  }
  await patchMeeting(deps, row.id, patch);
  return json({ ok: true, status: patch.status, statusDetail: patch.status_detail });
}

async function refreshFromRecall(
  deps: BotApiDeps,
  row: BotMeetingRow,
): Promise<BotMeetingRow> {
  if (!row.recall_bot_id) return row;
  if (row.status === 'ended' || row.status === 'failed') return row;
  const cached = deps.statusCache.get(row.recall_bot_id);
  let bot = cached && deps.now() - cached.at < 5000 ? cached.bot : null;
  if (!bot) {
    bot = await deps.recall.getBot(row.recall_bot_id);
    deps.statusCache.set(row.recall_bot_id, { at: deps.now(), bot });
  }
  const latest = latestRecallStatus(bot);
  const mapped = mapRecallStatus(latest.code);
  const detail = plainStatusDetail(mapped, latest.code, latest.subCode, row.status_detail);
  const patch: Record<string, unknown> = {};
  if (mapped !== row.status) patch.status = mapped;
  if (detail && detail !== row.status_detail && mapped !== 'recording') patch.status_detail = detail;
  if ((mapped === 'ended' || mapped === 'failed') && !row.ended_at) {
    patch.ended_at = new Date(deps.now()).toISOString();
    patch.status_detail = detail;
  }
  if (Object.keys(patch).length > 0) {
    await patchMeeting(deps, row.id, patch);
    return { ...row, ...patch } as BotMeetingRow;
  }
  return row;
}

export async function handleBotStatus(req: Request, deps: BotApiDeps = defaultBotApiDeps()): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'GET or POST only' }, 405);

  const auth = await deps.requireUser(req);
  if ('response' in auth) return auth.response;

  let botMeetingId = '';
  let afterIdx = 0;
  let savedMeetingId: string | null = null;
  if (req.method === 'GET') {
    const url = new URL(req.url);
    botMeetingId = url.searchParams.get('botMeetingId')?.trim() ?? '';
    afterIdx = Number(url.searchParams.get('afterIdx') ?? '0') || 0;
  } else {
    try {
      const body = (await req.json()) as { botMeetingId?: unknown; afterIdx?: unknown; savedMeetingId?: unknown };
      botMeetingId = typeof body.botMeetingId === 'string' ? body.botMeetingId.trim() : '';
      afterIdx = typeof body.afterIdx === 'number' ? body.afterIdx : Number(body.afterIdx ?? 0) || 0;
      savedMeetingId = typeof body.savedMeetingId === 'string' ? body.savedMeetingId : null;
    } catch {
      return json({ error: 'Missing meeting id' }, 400);
    }
  }
  if (!botMeetingId) return json({ error: 'Missing meeting id' }, 400);

  let row = await loadOwnedMeeting(deps, botMeetingId, auth.user.id);
  if (!row) return json({ error: 'Meeting not found' }, 404);

  if (savedMeetingId) {
    await patchMeeting(deps, row.id, { saved_meeting_id: savedMeetingId });
    row = { ...row, saved_meeting_id: savedMeetingId };
  }

  try {
    row = await refreshFromRecall(deps, row);
  } catch {
    /* keep last stored status */
  }

  const segRes = await deps.rest(
    `bot_segments?bot_meeting_id=eq.${encodeURIComponent(row.id)}&idx=gt.${afterIdx}&select=idx,speaker,burmese,english&order=idx.asc`,
  );
  const segments = segRes.ok ? ((await segRes.json()) as BotSegmentRow[]) : [];

  let attendees: ReturnType<typeof matchAttendees> = [];
  try {
    const attRes = await deps.rest(
      `bot_attendees?bot_meeting_id=eq.${encodeURIComponent(row.id)}&select=participant_id,name,is_host,joined_at,left_at&order=joined_at.asc`,
    );
    const attRows = attRes.ok ? ((await attRes.json()) as Array<Record<string, unknown>>) : [];
    let directory: DirectoryPerson[] = [];
    try {
      const dirRes = await deps.rest(
        `interpreter_workspace?user_id=eq.${encodeURIComponent(auth.user.id)}&select=people_directory&limit=1`,
      );
      if (dirRes.ok) {
        const dirRows = (await dirRes.json()) as Array<{ people_directory?: DirectoryPerson[] }>;
        directory = Array.isArray(dirRows[0]?.people_directory) ? dirRows[0]!.people_directory! : [];
      }
    } catch {
      directory = [];
    }
    attendees = matchAttendees(attRows, directory);
  } catch {
    attendees = [];
  }

  const status = (row.status ?? 'joining') as BotMeetingStatus;
  let statusDetail = row.status_detail ?? '';
  if (status === 'lobby') {
    statusDetail = 'The bot is waiting in the lobby — please admit "Myanmar Meeting Assistant" in Teams';
  } else if (status === 'recording') {
    const present = attendees.filter((a) => !a.leftAt).length;
    const n = Number(row.status_detail);
    const people = present > 0
      ? present
      : Number.isFinite(n) && n > 0
        ? n
        : Math.max(1, new Set(segments.map((s) => s.speaker).filter(Boolean)).size);
    statusDetail = `Listening — ${people} ${people === 1 ? 'person' : 'people'}`;
  } else if (status === 'joining' || status === 'creating') {
    statusDetail = 'Sending the bot…';
  }

  return json({
    status,
    statusDetail,
    segments: segments.map((s) => ({
      idx: s.idx,
      speaker: s.speaker || 'Participant',
      burmese: s.burmese ?? '',
      english: s.english ?? '',
    })),
    attendees: attendees.map((a) => ({
      participantId: a.participantId,
      name: a.name,
      isHost: a.isHost,
      joinedAt: a.joinedAt,
      leftAt: a.leftAt,
      matchedPersonId: a.matchedPersonId,
      position: a.position,
      displayName: a.displayName,
    })),
    secondsBilled: row.billed_seconds ?? 0,
  });
}
