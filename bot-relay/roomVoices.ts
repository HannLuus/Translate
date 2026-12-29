/**
 * Room voices worker (translate-room-voices.service). Separate from the relay, so it can never disturb a live meeting.
 * Takes one waiting row of room_voices at a time: fetches that computer's own recording, has the voices separated,
 * and writes back which voice said which line, with a short sound clip per voice.
 */
import { rest } from '../supabase/functions/_shared/supabaseAuth.ts';
import { recordUsage } from '../supabase/functions/_shared/usage.ts';
import { bytesToBase64 } from './imaAdpcmEncode.ts';
import {
  assignLines,
  fillGaps,
  pickClip,
  recordingGone,
  summarizeVoices,
  toMeetingTime,
  type BotRecording,
  type RecordingPart,
  type RoomLine,
  type SpokenWord,
} from './roomVoicesCore.ts';

type Job = { id: string; user_id: string; bot_meeting_id: string; participant_id: number; attempts: number };
type Part = { download_url: string; participant?: { id?: number }; start_timestamp?: { relative?: number } };

const BYTES_PER_SECOND = 32_000;
const CHUNK = 4_000_000;
const MAX_ATTEMPTS = 4;

const RECORDING_GONE = 'The recording of this meeting is already deleted, so the voices can no longer be separated. Recordings are kept for 5 days.';

/** Message the organiser may read; anything else is shown as a general error. */
class Plain extends Error {}

async function patchJob(id: string, patch: Record<string, unknown>) {
  const res = await rest(`room_voices?id=eq.${id}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`save ${res.status}`);
}

async function rows<T>(path: string): Promise<T[]> {
  const res = await rest(path);
  if (!res.ok) throw new Error(`read ${res.status}`);
  return (await res.json()) as T[];
}

async function recallJson(path: string): Promise<Record<string, unknown>> {
  const key = Deno.env.get('RECALL_API_KEY')?.trim() ?? '';
  const region = Deno.env.get('RECALL_REGION')?.trim() || 'ap-northeast-1';
  const res = await fetch(`https://${region}.recall.ai/api/v1/${path}`, {
    headers: { Authorization: key.toLowerCase().startsWith('token ') ? key : `Token ${key}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`recall ${res.status}`);
  return await res.json();
}

async function findParts(recallBotId: string, participantId: number, endedAt: string | null): Promise<Part[]> {
  const bot = (await recallJson(`bot/${encodeURIComponent(recallBotId)}/`)) as { recordings?: BotRecording[] };
  if (recordingGone(bot.recordings ?? [], Date.now(), endedAt)) throw new Plain(RECORDING_GONE);
  const out: Part[] = [];
  for (const rec of bot.recordings ?? []) {
    const list = (await recallJson(`audio_separate/?recording_id=${encodeURIComponent(rec.id)}`)) as {
      results?: Array<{ data?: { download_url?: string } }>;
    };
    for (const item of list.results ?? []) {
      if (!item.data?.download_url) continue;
      const res = await fetch(item.data.download_url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`parts ${res.status}`);
      out.push(...((await res.json()) as Part[]).filter((p) => p.participant?.id === participantId));
    }
  }
  return out.sort((a, b) => (a.start_timestamp?.relative ?? 0) - (b.start_timestamp?.relative ?? 0));
}

/** One stream is very slow from here, so a few small pieces at a time, straight to disk. Returns the bytes written. */
async function download(url: string, file: Deno.FsFile, at: number): Promise<number> {
  const head = await fetch(url, { headers: { Range: 'bytes=0-1' }, signal: AbortSignal.timeout(30_000) });
  await head.body?.cancel();
  const size = Number(head.headers.get('content-range')?.split('/')[1] ?? 0);
  if (!size) throw new Error(`audio ${head.status}`);
  let next = 0;
  let disk: Promise<unknown> = Promise.resolve();
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < size) {
      const from = next;
      next += CHUNK;
      let bytes: Uint8Array | null = null;
      for (let attempt = 0; !bytes; attempt++) {
        try {
          const res = await fetch(url, {
            headers: { Range: `bytes=${from}-${Math.min(size, from + CHUNK) - 1}` },
            signal: AbortSignal.timeout(90_000),
          });
          if (res.status !== 206) throw new Error(`audio ${res.status}`);
          bytes = new Uint8Array(await res.arrayBuffer());
        } catch (e) {
          if (attempt >= 3) throw e;
        }
      }
      const piece = bytes;
      disk = disk.then(async () => {
        await file.seek(at + from, Deno.SeekMode.Start);
        for (let n = 0; n < piece.length;) n += await file.write(piece.subarray(n));
      });
      await disk;
    }
  }));
  return size;
}

async function ffmpeg(args: string[]) {
  const out = await new Deno.Command('ffmpeg', { args: ['-hide_banner', '-loglevel', 'error', '-y', ...args], stderr: 'piped' }).output();
  if (!out.success) throw new Error(`ffmpeg ${new TextDecoder().decode(out.stderr).slice(0, 200)}`);
}

async function separate(path: string, seconds: number, userId: string): Promise<SpokenWord[]> {
  const form = new FormData();
  form.append('model_id', Deno.env.get('ELEVENLABS_STT_MODEL') ?? 'scribe_v2');
  form.append('language_code', 'my');
  form.append('tag_audio_events', 'false');
  form.append('diarize', 'true');
  form.append('timestamps_granularity', 'word');
  form.append('file', new Blob([await Deno.readFile(path)], { type: 'audio/flac' }), 'room.flac');
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': Deno.env.get('ELEVENLABS_API_KEY') ?? '' },
    body: form,
    signal: AbortSignal.timeout(20 * 60_000),
  });
  recordUsage({
    provider: 'elevenlabs', op: 'room_voices', audio_seconds: seconds, ok: res.ok, user_id: userId,
    error_code: res.ok ? null : `http_${res.status}`,
  });
  if (!res.ok) throw new Error(`voices ${res.status} ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { words?: Array<{ type?: string; start?: number; end?: number; text?: string; speaker_id?: string }> };
  return (data.words ?? [])
    .filter((w) => w.type === 'word' && w.speaker_id && typeof w.start === 'number' && typeof w.end === 'number')
    .map((w) => ({ start: w.start!, end: w.end!, voice: w.speaker_id!, text: w.text ?? '' }));
}

export async function processRoomVoices(job: Job) {
  const [meeting] = await rows<{ recall_bot_id: string; ended_at: string | null }>(`bot_meetings?id=eq.${job.bot_meeting_id}&select=recall_bot_id,ended_at`);
  const segs = await rows<{ idx: number; started_at_rel: number | null; burmese: string | null; english: string | null }>(
    `bot_segments?bot_meeting_id=eq.${job.bot_meeting_id}&participant_id=eq.${job.participant_id}&select=idx,started_at_rel,burmese,english&order=idx.asc&limit=10000`,
  );
  const lines: RoomLine[] = segs.map((s) => ({
    idx: s.idx, startedAtRel: s.started_at_rel ?? 0, burmese: s.burmese ?? '', english: s.english ?? '',
  }));
  const parts = await findParts(meeting.recall_bot_id, job.participant_id, meeting.ended_at);
  if (!parts.length) throw new Error('recording not ready');

  const dir = await Deno.makeTempDir({ prefix: 'room-voices-' });
  try {
    const raw = `${dir}/room.pcm`;
    const file = await Deno.open(raw, { create: true, write: true });
    const placed: RecordingPart[] = [];
    let bytes = 0;
    try {
      for (const p of parts) {
        const size = await download(p.download_url, file, bytes);
        placed.push({ file: bytes / BYTES_PER_SECOND, meeting: p.start_timestamp?.relative ?? 0, duration: size / BYTES_PER_SECOND });
        bytes += size;
      }
    } finally {
      file.close();
    }
    const pcm = ['-f', 's16le', '-ar', '16000', '-ac', '1'];
    await ffmpeg([...pcm, '-i', raw, `${dir}/room.flac`]);
    const fileWords = await separate(`${dir}/room.flac`, bytes / BYTES_PER_SECOND, job.user_id);
    const words = fileWords.map((w) => {
      const start = toMeetingTime(w.start, placed);
      return { ...w, start, end: start + (w.end - w.start) };
    });
    const assigned = assignLines(lines, words);
    const { voices, lines: named } = summarizeVoices(assigned, words);
    if (!voices.length) throw new Plain('No clear voices were found in this recording.');

    // Voice numbers are new; find each one's original label through its first line.
    const originalOf = new Map<string, string>();
    for (const l of named) if (!originalOf.has(l.voice)) originalOf.set(l.voice, assigned.find((a) => a.idx === l.idx)!.voice);
    for (const v of voices) {
      const clip = pickClip(fileWords, originalOf.get(v.id)!);
      if (!clip) continue;
      const mp3 = `${dir}/voice-${v.id}.mp3`;
      await ffmpeg([
        '-ss', clip.start.toFixed(2), '-t', clip.seconds.toFixed(2), ...pcm, '-i', raw,
        '-af', 'dynaudnorm', '-c:a', 'libmp3lame', '-b:a', '48k', mp3,
      ]);
      v.clip = `data:audio/mpeg;base64,${bytesToBase64(await Deno.readFile(mp3))}`;
    }
    return { voices, lines: fillGaps(lines, named) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

export async function runOnce(): Promise<boolean> {
  const [job] = await rows<Job>(
    'room_voices?status=eq.queued&select=id,user_id,bot_meeting_id,participant_id,attempts&order=updated_at.asc&limit=1',
  );
  if (!job) return false;
  const started = Date.now();
  await patchJob(job.id, { status: 'working', attempts: job.attempts + 1 });
  try {
    const result = await processRoomVoices(job);
    await patchJob(job.id, { status: 'done', detail: null, result });
    // Numbers only: no names, no words.
    console.info(JSON.stringify({
      event: 'room_voices_done', job: job.id, voices: result.voices.length, lines: result.lines.length,
      seconds: Math.round((Date.now() - started) / 1000),
    }));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn(JSON.stringify({ event: 'room_voices_error', job: job.id, attempt: job.attempts + 1, reason: message.slice(0, 200) }));
    const again = !(e instanceof Plain) && job.attempts + 1 < MAX_ATTEMPTS;
    await patchJob(job.id, again
      ? { status: 'queued' }
      : { status: 'failed', detail: e instanceof Plain ? message : 'The recording could not be read. Please try again later.' });
    // The recording needs a few minutes to be ready after a meeting.
    if (again) await new Promise((r) => setTimeout(r, 45_000));
  }
  return true;
}

if (import.meta.main) {
  // Only one worker runs: anything still "working" was cut off by a restart.
  await rest('room_voices?status=eq.working', { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ status: 'queued' }) });
  console.info(JSON.stringify({ event: 'room_voices_listen' }));
  while (true) {
    const worked = await runOnce().catch((e) => {
      console.warn(JSON.stringify({ event: 'room_voices_loop', reason: String(e).slice(0, 200) }));
      return false;
    });
    if (!worked) await new Promise((r) => setTimeout(r, 5_000));
  }
}
