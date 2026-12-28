import { assertEquals } from 'jsr:@std/assert@1';
import { signBotRelayToken, type BotMeetingRow } from '../supabase/functions/_shared/botMeetings.ts';
import { startRelay } from './main.ts';
import { createMeetingRuntime, type RelayDeps } from './session.ts';
import { int16ToPcmBytes } from './utteranceDetector.ts';
import { bytesToBase64 } from './imaAdpcmEncode.ts';

function tone(ms: number, amp = 9000): Int16Array {
  const n = Math.round((ms / 1000) * 16000);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin(i * 0.17) * amp);
  return out;
}

function silence(ms: number): Int16Array {
  return new Int16Array(Math.round((ms / 1000) * 16000));
}

function concat(parts: Int16Array[]): Int16Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Int16Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function recallEvent(participantId: number, name: string, pcm: Int16Array, relative: number) {
  return JSON.stringify({
    event: 'audio_separate_raw.data',
    data: {
      data: {
        buffer: bytesToBase64(int16ToPcmBytes(pcm)),
        timestamp: { absolute: new Date().toISOString(), relative },
        participant: { id: participantId, name, is_host: participantId === 1 },
      },
      bot: { id: 'bot-1' },
      recording: { id: 'rec-1' },
    },
  });
}

Deno.test('relay integration: two participants become two named bot_segments in order', async () => {
  const secret = 'integration-secret';
  const meeting: BotMeetingRow = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    user_id: 'user-1',
    meeting_url: 'https://teams.microsoft.com/l/meetup-join/abc',
    recall_bot_id: 'bot-1',
    status: 'recording',
    status_detail: '0',
    saved_meeting_id: null,
    subject: 'Fuel',
    meeting_context: 'Branch meeting',
    glossary: null,
    started_at: new Date().toISOString(),
    ended_at: null,
    billed_seconds: 0,
    created_at: new Date().toISOString(),
  };
  const segments: Array<{ idx: number; speaker: string; english: string }> = [];
  const deps: RelayDeps = {
    loadMeeting: async (id) => (id === meeting.id ? meeting : null),
    patchMeeting: async (_id, patch) => {
      Object.assign(meeting, patch);
    },
    insertSegment: async (row) => {
      segments.push({ idx: row.idx, speaker: row.speaker, english: row.english });
    },
    upsertAttendee: async () => {},
    interpret: async (input) => {
      // Ko Ko speaks English: interpret() marks that as 'english_detected' and it must still be kept.
      return input.meetingContext.includes('Aye')
        ? { englishText: 'Aye said the generator is ready.', burmeseText: 'မြန်မာ', fallbackReason: null }
        : { englishText: '[English] Can I quickly say something?', burmeseText: '', fallbackReason: 'english_detected' };
    },
    leaveCall: async () => {},
    getBot: async () => ({ status_changes: [{ code: 'in_call_recording' }] }),
    charge: async () => ({ remaining: 1000, insufficient: false }),
    isOwner: async () => true,
    balance: async () => 1000,
    now: () => Date.now(),
  };

  const port = 18791;
  const server = await startRelay({ hostname: '127.0.0.1', port, secret, deps });
  try {
    const token = await signBotRelayToken(secret, meeting.id);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/?t=${encodeURIComponent(token)}`);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('ws failed'));
    });

    const aye = concat([silence(300), tone(900), silence(1400)]);
    const koko = concat([silence(300), tone(900), silence(1400)]);
    const frame = 320;
    for (let i = 0; i < aye.length; i += frame) {
      ws.send(recallEvent(1, 'Aye Chan', aye.subarray(i, Math.min(aye.length, i + frame)), i / 16000));
    }
    await new Promise((r) => setTimeout(r, 50));
    for (let i = 0; i < koko.length; i += frame) {
      ws.send(recallEvent(2, 'Ko Ko', koko.subarray(i, Math.min(koko.length, i + frame)), 3 + i / 16000));
    }

    const started = Date.now();
    while (segments.length < 2 && Date.now() - started < 8000) {
      await new Promise((r) => setTimeout(r, 40));
    }
    ws.close();
    assertEquals(segments.length, 2);
    assertEquals(segments[0]?.speaker, 'Aye Chan');
    assertEquals(segments[1]?.speaker, 'Ko Ko');
    assertEquals(segments[1]?.english, 'Can I quickly say something?');
    assertEquals(segments[0]?.idx, 1);
    assertEquals(segments[1]?.idx, 2);
    void createMeetingRuntime;
  } finally {
    await server.close();
  }
});

function participantEvent(
  event: string,
  participantId: number,
  name: string,
  absolute: string,
  extra: Record<string, unknown> = {},
) {
  return JSON.stringify({
    event,
    data: {
      data: {
        participant: { id: participantId, name, is_host: participantId === 1, platform: 'teams', ...extra },
        timestamp: { absolute, relative: 0 },
      },
      bot: { id: 'bot-1' },
      recording: { id: 'rec-1' },
    },
  });
}

Deno.test('relay integration: join, speak, leave, rejoin writes one bot_attendees row', async () => {
  const secret = 'integration-secret-att';
  const meeting: BotMeetingRow = {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    user_id: 'user-1',
    meeting_url: 'https://teams.microsoft.com/l/meetup-join/abc',
    recall_bot_id: 'bot-1',
    status: 'recording',
    status_detail: '0',
    saved_meeting_id: null,
    subject: 'Fuel',
    meeting_context: 'Branch meeting',
    glossary: null,
    started_at: new Date().toISOString(),
    ended_at: null,
    billed_seconds: 0,
    created_at: new Date().toISOString(),
  };
  const attendees = new Map<string, Record<string, unknown>>();
  const segments: Array<{ idx: number; speaker: string }> = [];
  const deps: RelayDeps = {
    loadMeeting: async (id) => (id === meeting.id ? meeting : null),
    patchMeeting: async (_id, patch) => {
      Object.assign(meeting, patch);
    },
    insertSegment: async (row) => {
      segments.push({ idx: row.idx, speaker: row.speaker });
    },
    upsertAttendee: async (row) => {
      const key = `${row.bot_meeting_id}:${row.participant_id}`;
      attendees.set(key, { ...(attendees.get(key) ?? {}), ...row });
    },
    interpret: async () => ({ englishText: 'Aye said the generator is ready.', burmeseText: 'မြန်မာ', fallbackReason: null }),
    leaveCall: async () => {},
    getBot: async () => ({ status_changes: [{ code: 'in_call_recording' }] }),
    charge: async () => ({ remaining: 1000, insufficient: false }),
    isOwner: async () => true,
    balance: async () => 1000,
    now: () => Date.now(),
  };

  const port = 18792;
  const server = await startRelay({ hostname: '127.0.0.1', port, secret, deps });
  try {
    const token = await signBotRelayToken(secret, meeting.id);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/?t=${encodeURIComponent(token)}`);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('ws failed'));
    });

    ws.send(participantEvent('participant_events.join', 99, 'Myanmar Meeting Assistant', '2026-12-24T04:00:00.000Z'));
    ws.send(participantEvent('participant_events.join', 1, 'Aye Chan', '2026-12-24T04:00:00.000Z'));
    const aye = concat([silence(300), tone(900), silence(1400)]);
    const frame = 320;
    for (let i = 0; i < aye.length; i += frame) {
      ws.send(recallEvent(1, 'Aye Chan', aye.subarray(i, Math.min(aye.length, i + frame)), i / 16000));
    }
    await new Promise((r) => setTimeout(r, 80));
    ws.send(participantEvent('participant_events.leave', 1, 'Aye Chan', '2026-12-24T04:40:00.000Z'));
    ws.send(participantEvent('participant_events.join', 1, 'Aye Chan', '2026-12-24T04:50:00.000Z'));

    const started = Date.now();
    while ((segments.length < 1 || attendees.size < 1) && Date.now() - started < 8000) {
      await new Promise((r) => setTimeout(r, 40));
    }
    await new Promise((r) => setTimeout(r, 80));
    ws.close();

    assertEquals(attendees.size, 1);
    const row = [...attendees.values()][0]!;
    assertEquals(row.participant_id, 1);
    assertEquals(row.name, 'Aye Chan');
    assertEquals(row.joined_at, '2026-12-24T04:00:00.000Z');
    assertEquals(row.left_at, null);
    const visits = row.visits as Array<{ joinedAt: string; leftAt: string | null }>;
    assertEquals(visits.length, 2);
    assertEquals(visits[0]?.leftAt, '2026-12-24T04:40:00.000Z');
    assertEquals(visits[1]?.leftAt, null);
    assertEquals(segments.length >= 1, true);
    assertEquals(segments[0]?.speaker, 'Aye Chan');
  } finally {
    await server.close();
  }
});
