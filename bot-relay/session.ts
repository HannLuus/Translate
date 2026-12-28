import { chargeSecondsSafe, getBalanceSeconds, isOwner } from '../supabase/functions/_shared/billing.ts';
import {
  latestRecallStatus,
  mapRecallStatus,
  plainStatusDetail,
  type BotMeetingRow,
} from '../supabase/functions/_shared/botMeetings.ts';
import { rest } from '../supabase/functions/_shared/supabaseAuth.ts';
import {
  applyParticipantEvent,
  attendeeRowFromRecord,
  attendeesStillInCall,
  isBotParticipant,
  type AttendeeRecord,
  type ParticipantInfo,
} from '../supabase/functions/_shared/botAttendees.ts';
import {
  createBillingState,
  finishBilling,
  markInCall,
  tickBilling,
  type BillingState,
} from './billingClock.ts';
import { bytesToBase64, encodePcm16ToImaAdpcm, IMA_ADPCM_CODEC, base64ToBytes } from './imaAdpcmEncode.ts';
import { readInterpretResult, shouldDropInterpretResult } from './textFilters.ts';
import {
  createUtteranceDetector,
  int16ToPcmBytes,
  pcmBytesToInt16,
  type DetectedUtterance,
  type UtteranceDetector,
} from './utteranceDetector.ts';

export type InterpretFn = (input: {
  pcm: Int16Array;
  meetingContext: string;
  recentContext: Array<{ burmese: string; english: string }>;
  botUserId: string;
}) => Promise<{ englishText: string; burmeseText: string; fallbackReason?: string | null }>;

export type RelayDeps = {
  loadMeeting: (id: string) => Promise<BotMeetingRow | null>;
  patchMeeting: (id: string, patch: Record<string, unknown>) => Promise<void>;
  insertSegment: (row: {
    bot_meeting_id: string;
    idx: number;
    speaker: string;
    participant_id: number;
    started_at_rel: number;
    burmese: string;
    english: string;
  }) => Promise<void>;
  upsertAttendee: (row: Record<string, unknown>) => Promise<void>;
  interpret: InterpretFn;
  leaveCall: (recallBotId: string) => Promise<void>;
  getBot: (recallBotId: string) => Promise<{ status_changes?: Array<{ code?: string; sub_code?: string | null }> }>;
  charge: (userId: string, seconds: number) => Promise<{ remaining: number | null; insufficient: boolean }>;
  isOwner: (userId: string) => Promise<boolean>;
  balance: (userId: string) => Promise<number>;
  now: () => number;
};

type ParticipantState = {
  detector: UtteranceDetector;
  name: string;
  lastSeen: number;
};

type QueuedUtterance = {
  idx: number;
  participantId: number;
  speaker: string;
  startedAtRel: number;
  pcm: Int16Array;
};

export type MeetingRuntime = {
  meeting: BotMeetingRow;
  participants: Map<number, ParticipantState>;
  attendees: Map<number, AttendeeRecord>;
  nextIdx: number;
  inFlight: number;
  queue: QueuedUtterance[];
  recent: Array<{ burmese: string; english: string }>;
  lastEnglish: Map<number, string>;
  billing: BillingState;
  counts: { heard: number; sent: number; dropped: number; errors: number };
  closedAt: number | null;
  sockets: number;
};

const MAX_IN_FLIGHT = 3;
const KEEP_DETECTOR_MS = 30_000;
const EMPTY_SILENCE = new Int16Array(320); // 20 ms at 16 kHz

export function createMeetingRuntime(meeting: BotMeetingRow): MeetingRuntime {
  return {
    meeting,
    participants: new Map(),
    attendees: new Map(),
    nextIdx: 1,
    inFlight: 0,
    queue: [],
    recent: [],
    lastEnglish: new Map(),
    billing: createBillingState(),
    counts: { heard: 0, sent: 0, dropped: 0, errors: 0 },
    closedAt: null,
    sockets: 0,
  };
}

function speakerName(participantId: number, name: string | null | undefined): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  return `Participant ${participantId}`;
}

function glossaryText(glossary: unknown): string {
  if (!glossary) return '';
  if (typeof glossary === 'string') return glossary;
  try {
    return JSON.stringify(glossary);
  } catch {
    return '';
  }
}

export async function defaultRelayDeps(): Promise<RelayDeps> {
  return {
    async loadMeeting(id) {
      const res = await rest(`bot_meetings?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
      if (!res.ok) return null;
      const rows = (await res.json()) as BotMeetingRow[];
      return rows[0] ?? null;
    },
    async patchMeeting(id, patch) {
      await rest(`bot_meetings?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        prefer: 'return=minimal',
        body: JSON.stringify(patch),
      });
    },
    async insertSegment(row) {
      await rest('bot_segments', {
        method: 'POST',
        prefer: 'return=minimal',
        body: JSON.stringify(row),
      });
    },
    async upsertAttendee(row) {
      await rest('bot_attendees', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: JSON.stringify(row),
      });
    },
    async interpret(input) {
      const pcmBytes = int16ToPcmBytes(input.pcm);
      const packed = encodePcm16ToImaAdpcm(
        pcmBytes.buffer.slice(pcmBytes.byteOffset, pcmBytes.byteOffset + pcmBytes.byteLength) as ArrayBuffer,
      );
      const interpretUrl =
        Deno.env.get('INTERPRET_URL')?.trim() ||
        `${(Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')}/functions/v1/interpret`;
      const secret = Deno.env.get('BOT_RELAY_SECRET') ?? '';
      const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      const res = await fetch(interpretUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bot-Relay-Secret': secret,
          apikey: anon,
          Authorization: `Bearer ${anon}`,
        },
        body: JSON.stringify({
          audioBase64: bytesToBase64(packed.bytes),
          audioCodec: IMA_ADPCM_CODEC,
          sampleCount: packed.sampleCount,
          sampleRate: 16000,
          meetingContext: input.meetingContext,
          recentContext: input.recentContext.slice(-4),
          mode: 'segment',
          channel: 'them',
          botUserId: input.botUserId,
        }),
      });
      if (!res.ok) throw new Error(`interpret ${res.status}`);
      const data = (await res.json()) as {
        englishText?: string;
        burmeseText?: string;
        diagnostics?: { fallbackReason?: string | null };
      };
      return {
        englishText: data.englishText ?? '',
        burmeseText: data.burmeseText ?? '',
        fallbackReason: data.diagnostics?.fallbackReason ?? null,
      };
    },
    async leaveCall(recallBotId) {
      const key = Deno.env.get('RECALL_API_KEY')?.trim() ?? '';
      const region = Deno.env.get('RECALL_REGION')?.trim() || 'ap-northeast-1';
      if (!key) return;
      await fetch(`https://${region}.recall.ai/api/v1/bot/${encodeURIComponent(recallBotId)}/leave_call`, {
        method: 'POST',
        headers: {
          Authorization: key.toLowerCase().startsWith('token ') ? key : `Token ${key}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
    },
    async getBot(recallBotId) {
      const key = Deno.env.get('RECALL_API_KEY')?.trim() ?? '';
      const region = Deno.env.get('RECALL_REGION')?.trim() || 'ap-northeast-1';
      const res = await fetch(`https://${region}.recall.ai/api/v1/bot/${encodeURIComponent(recallBotId)}`, {
        headers: { Authorization: key.toLowerCase().startsWith('token ') ? key : `Token ${key}` },
      });
      if (!res.ok) throw new Error(`get bot ${res.status}`);
      return (await res.json()) as { status_changes?: Array<{ code?: string; sub_code?: string | null }> };
    },
    async charge(userId, seconds) {
      const owner = await isOwner(userId);
      if (owner) return { remaining: null, insufficient: false };
      const before = await getBalanceSeconds(userId);
      const remaining = await chargeSecondsSafe(userId, seconds, 'bot:meeting', before);
      return { remaining, insufficient: remaining != null && remaining <= 0 };
    },
    isOwner,
    balance: getBalanceSeconds,
    now: () => Date.now(),
  };
}

function pruneDetectors(runtime: MeetingRuntime, now: number) {
  for (const [id, p] of runtime.participants) {
    if (now - p.lastSeen > KEEP_DETECTOR_MS && runtime.sockets === 0) {
      runtime.participants.delete(id);
    }
  }
}

async function drainQueue(runtime: MeetingRuntime, deps: RelayDeps) {
  while (runtime.inFlight < MAX_IN_FLIGHT && runtime.queue.length > 0) {
    const job = runtime.queue.shift()!;
    runtime.inFlight += 1;
    void processJob(runtime, deps, job).finally(() => {
      runtime.inFlight -= 1;
      void drainQueue(runtime, deps);
    });
  }
}

async function processJob(runtime: MeetingRuntime, deps: RelayDeps, job: QueuedUtterance) {
  runtime.counts.heard += 1;
  try {
    const contextParts = [
      runtime.meeting.meeting_context ?? '',
      runtime.meeting.subject ? `Subject: ${runtime.meeting.subject}` : '',
      glossaryText(runtime.meeting.glossary),
      `Speaker: ${job.speaker}`,
    ].filter(Boolean);
    const result = await deps.interpret({
      pcm: job.pcm,
      meetingContext: contextParts.join('\n'),
      recentContext: runtime.recent,
      botUserId: runtime.meeting.user_id,
    });
    const line = readInterpretResult(result);
    // Compare with this person's own last line only: two people may both say "Yes, I agree".
    const lastEnglish = runtime.lastEnglish.get(job.participantId) ?? '';
    const drop = line.failure ?? shouldDropInterpretResult(line.english, line.burmese, lastEnglish);
    if (drop) {
      runtime.counts.dropped += 1;
      // Reason and person number only, never the words: a lost voice must be visible in the log.
      console.warn(JSON.stringify({ event: 'bot_line_dropped', participant: job.participantId, reason: drop.slice(0, 80) }));
      return;
    }
    await deps.insertSegment({
      bot_meeting_id: runtime.meeting.id,
      idx: job.idx,
      speaker: job.speaker,
      participant_id: job.participantId,
      started_at_rel: job.startedAtRel,
      burmese: line.burmese,
      english: line.english,
    });
    if (line.english) runtime.lastEnglish.set(job.participantId, line.english);
    runtime.recent = [
      ...runtime.recent,
      { burmese: line.burmese, english: line.english },
    ].slice(-6);
    runtime.counts.sent += 1;
  } catch {
    runtime.counts.errors += 1;
  }
}

function enqueueUtterance(
  runtime: MeetingRuntime,
  deps: RelayDeps,
  participantId: number,
  speaker: string,
  utt: DetectedUtterance,
  relative: number,
) {
  const idx = runtime.nextIdx++;
  runtime.queue.push({
    idx,
    participantId,
    speaker,
    startedAtRel: relative,
    pcm: utt.pcm,
  });
  void drainQueue(runtime, deps);
}

function persistAttendee(runtime: MeetingRuntime, deps: RelayDeps, row: AttendeeRecord) {
  void deps.upsertAttendee(attendeeRowFromRecord(runtime.meeting.id, row)).catch(() => {
    runtime.counts.errors += 1;
  });
}

function refreshPeopleCount(runtime: MeetingRuntime, deps: RelayDeps) {
  const people = attendeesStillInCall(runtime.attendees) || runtime.participants.size;
  if (runtime.meeting.status !== 'ended' && runtime.meeting.status !== 'failed') {
    const prevPeople = Number(runtime.meeting.status_detail);
    runtime.meeting.status = 'recording';
    if (prevPeople !== people) {
      runtime.meeting.status_detail = String(people);
      void deps.patchMeeting(runtime.meeting.id, { status: 'recording', status_detail: String(people) });
    }
  }
}

export function handleParticipantEvent(
  runtime: MeetingRuntime,
  deps: RelayDeps,
  payload: {
    event?: string;
    data?: {
      data?: {
        timestamp?: { absolute?: string; relative?: number };
        participant?: ParticipantInfo;
      };
    };
  },
) {
  const event = payload.event ?? '';
  if (
    event !== 'participant_events.join' &&
    event !== 'participant_events.leave' &&
    event !== 'participant_events.update'
  ) {
    return;
  }
  const inner = payload.data?.data;
  const row = applyParticipantEvent(
    runtime.attendees,
    event,
    inner?.participant,
    inner?.timestamp,
    new Date(deps.now()).toISOString(),
  );
  if (!row) return;
  persistAttendee(runtime, deps, row);
  refreshPeopleCount(runtime, deps);
  markInCall(runtime.billing, deps.now());
}

export function handleRelayEvent(
  runtime: MeetingRuntime,
  deps: RelayDeps,
  payload: {
    event?: string;
    data?: {
      data?: {
        buffer?: string;
        timestamp?: { absolute?: string; relative?: number };
        participant?: ParticipantInfo;
      };
    };
  },
) {
  const event = payload.event ?? '';
  if (event.startsWith('participant_events.')) {
    handleParticipantEvent(runtime, deps, payload);
    return;
  }
  handleAudioEvent(runtime, deps, payload);
}

export function handleAudioEvent(
  runtime: MeetingRuntime,
  deps: RelayDeps,
  payload: {
    event?: string;
    data?: {
      data?: {
        buffer?: string;
        timestamp?: { absolute?: string; relative?: number };
        participant?: ParticipantInfo;
      };
    };
  },
) {
  if (payload.event !== 'audio_separate_raw.data') return;
  const inner = payload.data?.data;
  const participantId = inner?.participant?.id;
  if (typeof participantId !== 'number') return;
  if (isBotParticipant(inner?.participant)) return;
  const now = deps.now();
  let part = runtime.participants.get(participantId);
  if (!part) {
    part = {
      detector: createUtteranceDetector(),
      name: speakerName(participantId, inner?.participant?.name),
      lastSeen: now,
    };
    runtime.participants.set(participantId, part);
  } else {
    part.lastSeen = now;
    if (inner?.participant?.name?.trim()) part.name = inner.participant.name.trim();
  }

  if (!runtime.attendees.has(participantId) && inner?.participant) {
    const joined = applyParticipantEvent(
      runtime.attendees,
      'participant_events.join',
      inner.participant,
      inner.timestamp,
      new Date(now).toISOString(),
    );
    if (joined) persistAttendee(runtime, deps, joined);
  }

  refreshPeopleCount(runtime, deps);
  markInCall(runtime.billing, now);

  let pcm: Int16Array;
  const buf = inner?.buffer ?? '';
  if (!buf) {
    pcm = EMPTY_SILENCE;
  } else {
    pcm = pcmBytesToInt16(base64ToBytes(buf));
  }
  const emitted = part.detector.push(pcm);
  const relative = typeof inner?.timestamp?.relative === 'number' ? inner.timestamp.relative : 0;
  for (const utt of emitted) {
    enqueueUtterance(runtime, deps, participantId, part.name, utt, relative);
  }
}

export async function flushMeeting(runtime: MeetingRuntime, deps: RelayDeps) {
  for (const [participantId, part] of runtime.participants) {
    for (const utt of part.detector.flush()) {
      enqueueUtterance(runtime, deps, participantId, part.name, utt, 0);
    }
  }
  const started = deps.now();
  while ((runtime.inFlight > 0 || runtime.queue.length > 0) && deps.now() - started < 30_000) {
    await new Promise((r) => setTimeout(r, 20));
  }
}

export async function tickMeeting(runtime: MeetingRuntime, deps: RelayDeps) {
  const now = deps.now();
  pruneDetectors(runtime, now);
  if (runtime.meeting.status === 'ended' || runtime.meeting.status === 'failed') return;

  if (runtime.meeting.recall_bot_id) {
    try {
      const bot = await deps.getBot(runtime.meeting.recall_bot_id);
      const latest = latestRecallStatus(bot);
      const mapped = mapRecallStatus(latest.code);
      if (mapped === 'lobby' || mapped === 'joining' || mapped === 'recording') {
        runtime.meeting.status = mapped;
        if (mapped !== 'recording') {
          const detail = plainStatusDetail(mapped, latest.code, latest.subCode, runtime.meeting.status_detail);
          runtime.meeting.status_detail = detail;
          await deps.patchMeeting(runtime.meeting.id, { status: mapped, status_detail: detail });
        }
        if (mapped === 'recording') markInCall(runtime.billing, now);
      }
      if (mapped === 'ended' || mapped === 'failed') {
        await endMeeting(runtime, deps, mapped, plainStatusDetail(mapped, latest.code, latest.subCode, runtime.meeting.status_detail));
        return;
      }
    } catch {
      /* keep going */
    }
  }

  const billed = await tickBilling(runtime.billing, now, (seconds) => deps.charge(runtime.meeting.user_id, seconds));
  if (billed.charged > 0) {
    runtime.meeting.billed_seconds = runtime.billing.billedSeconds;
    await deps.patchMeeting(runtime.meeting.id, { billed_seconds: runtime.billing.billedSeconds });
  }
  if (billed.ranOut) {
    if (runtime.meeting.recall_bot_id) {
      try {
        await deps.leaveCall(runtime.meeting.recall_bot_id);
      } catch {
        /* ignore */
      }
    }
    await endMeeting(runtime, deps, 'ended', 'Your hours ran out');
  }
}

export async function endMeeting(
  runtime: MeetingRuntime,
  deps: RelayDeps,
  status: 'ended' | 'failed',
  detail: string,
) {
  if (runtime.meeting.status === 'ended' || runtime.meeting.status === 'failed') return;
  await flushMeeting(runtime, deps);
  const finished = await finishBilling(runtime.billing, deps.now(), (seconds) =>
    deps.charge(runtime.meeting.user_id, seconds),
  );
  runtime.meeting.status = status;
  runtime.meeting.status_detail = detail;
  runtime.meeting.billed_seconds = runtime.billing.billedSeconds;
  await deps.patchMeeting(runtime.meeting.id, {
    status,
    status_detail: detail,
    billed_seconds: runtime.billing.billedSeconds,
    ended_at: new Date(deps.now()).toISOString(),
  });
  void finished;
  console.info(
    JSON.stringify({
      event: 'bot_meeting_end',
      heard: runtime.counts.heard,
      sent: runtime.counts.sent,
      dropped: runtime.counts.dropped,
      errors: runtime.counts.errors,
    }),
  );
}

export function onSocketOpen(runtime: MeetingRuntime) {
  runtime.sockets += 1;
  runtime.closedAt = null;
}

export function onSocketClose(runtime: MeetingRuntime, deps: RelayDeps) {
  runtime.sockets = Math.max(0, runtime.sockets - 1);
  if (runtime.sockets === 0) runtime.closedAt = deps.now();
}
