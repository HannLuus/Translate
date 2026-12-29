/** Pure logic for "room voices": which voice said which line. No network, unit-tested. */

export type SpokenWord = { start: number; end: number; voice: string; text: string };
export type RoomLine = { idx: number; startedAtRel: number; burmese: string; english: string };
export type RoomVoice = { id: string; seconds: number; lines: number; samples: string[]; clip?: string };
export type LineVoice = { idx: number; voice: string; english: string };
/** Where each piece of the recording sits: `file` seconds in the joined file, `meeting` seconds in the meeting. */
export type RecordingPart = { file: number; meeting: number; duration: number };

/** Longest line is 25 s of speech + 1.2 s of silence. */
const MAX_LINE_SECONDS = 26.5;
/** The relay notices the end of a line only when the next sound arrives, so its time can be late. */
const LATE_STEPS = [3, 6, 9, 12, 15, 18, 24, 30, 36, 45];
const GOOD_MATCH = 0.45;
/** The voice service sometimes stretches one word over minutes of silence. No real word is longer than this. */
const MAX_WORD_SECONDS = 1.5;

export function toMeetingTime(fileSeconds: number, parts: RecordingPart[]): number {
  let part = parts[0];
  for (const p of parts) if (p.file <= fileSeconds + 0.001) part = p;
  return part ? part.meeting + (fileSeconds - part.file) : fileSeconds;
}

function pairs(text: string): Map<string, number> {
  const s = text.replace(/[\s\p{P}]+/gu, '').toLowerCase();
  const out = new Map<string, number>();
  for (let i = 0; i + 1 < s.length; i++) out.set(s.slice(i, i + 2), (out.get(s.slice(i, i + 2)) ?? 0) + 1);
  return out;
}

/** 0..1: how much two texts share (letter pairs). */
export function textMatch(a: string, b: string): number {
  const x = pairs(a);
  const y = pairs(b);
  let nx = 0;
  let ny = 0;
  let same = 0;
  for (const n of x.values()) nx += n;
  for (const [k, n] of y) {
    ny += n;
    same += Math.min(n, x.get(k) ?? 0);
  }
  return nx + ny ? (2 * same) / (nx + ny) : 0;
}

const wordSeconds = (w: SpokenWord) => Math.min(MAX_WORD_SECONDS, Math.max(0.05, w.end - w.start));

/**
 * Lines without a clear voice: when the same person talks right before and right after, it is that person;
 * otherwise the voice stays empty and the app says "Speaker in the room" instead of blaming the computer's owner.
 */
export function fillGaps(lines: RoomLine[], named: LineVoice[]): LineVoice[] {
  const byIdx = new Map(named.map((l) => [l.idx, l]));
  const all = [...lines].sort((a, b) => a.idx - b.idx);
  const near = (i: number, step: number) => {
    for (let n = i + step; n >= 0 && n < all.length; n += step) {
      if (Math.abs(all[n].startedAtRel - all[i].startedAtRel) > 60) return null;
      const hit = byIdx.get(all[n].idx);
      if (hit) return hit.voice;
    }
    return null;
  };
  return all.map((line, i) => {
    const hit = byIdx.get(line.idx);
    if (hit) return hit;
    const before = near(i, -1);
    return { idx: line.idx, voice: before && before === near(i, 1) ? before : '', english: line.english };
  });
}

/** `words` in meeting time. A line nobody clearly said is left out. */
export function assignLines(lines: RoomLine[], words: SpokenWord[]): LineVoice[] {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  const mid = (w: SpokenWord) => (w.end - w.start > MAX_WORD_SECONDS ? w.start : (w.start + w.end) / 2);
  const between = (from: number, to: number) => sorted.filter((w) => mid(w) >= from && mid(w) < to);
  const timed = [...lines].sort((a, b) => a.idx - b.idx);
  const lastEnd = sorted.length ? sorted[sorted.length - 1].end + 1 : 0;
  const out: LineVoice[] = [];
  let previous = 0;
  for (const line of timed) {
    // The very last lines are written when the meeting stops and carry no time.
    const end = line.startedAtRel > 0 ? line.startedAtRel : Math.max(lastEnd, previous);
    const from = Math.max(Math.min(previous, end), end - MAX_LINE_SECONDS);
    const heard = line.burmese || line.english;
    let best = between(from, end);
    let score = textMatch(best.map((w) => w.text).join(''), heard);
    if (score < GOOD_MATCH) {
      for (const late of LATE_STEPS) {
        const tryWords = between(end - late - MAX_LINE_SECONDS, end - late);
        const s = textMatch(tryWords.map((w) => w.text).join(''), heard);
        if (s > score + 0.1) {
          best = tryWords;
          score = s;
        }
      }
    }
    previous = Math.max(previous, end);
    const time = new Map<string, number>();
    for (const w of best) time.set(w.voice, (time.get(w.voice) ?? 0) + wordSeconds(w));
    const top = [...time.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) out.push({ idx: line.idx, voice: top[0], english: line.english });
  }
  return out;
}

/** Voices that really said something, most talkative first, renamed 1, 2, 3… */
export function summarizeVoices(assigned: LineVoice[], words: SpokenWord[]): { voices: RoomVoice[]; lines: LineVoice[] } {
  const seconds = new Map<string, number>();
  for (const w of words) seconds.set(w.voice, (seconds.get(w.voice) ?? 0) + wordSeconds(w));
  const ids = [...new Set(assigned.map((l) => l.voice))]
    .filter((v) => (seconds.get(v) ?? 0) >= 3)
    .sort((a, b) => (seconds.get(b) ?? 0) - (seconds.get(a) ?? 0));
  const number = new Map(ids.map((v, i) => [v, String(i + 1)]));
  const lines = assigned.filter((l) => number.has(l.voice)).map((l) => ({ ...l, voice: number.get(l.voice)! }));
  const voices = ids.map((v) => {
    const own = lines.filter((l) => l.voice === number.get(v));
    const good = own.filter((l) => l.english.length >= 60 && l.english.length <= 320);
    const pool = good.length >= 3 ? good : own;
    const samples = [0.15, 0.5, 0.85].map((p) => pool[Math.floor(p * pool.length)]?.english).filter((s): s is string => !!s);
    return { id: number.get(v)!, seconds: Math.round(seconds.get(v) ?? 0), lines: own.length, samples: [...new Set(samples)] };
  });
  return { voices, lines };
}

/** The best few seconds to recognise a voice by: longest stretch where only this voice talks (`fileWords` in file time). */
export function pickClip(fileWords: SpokenWord[], voice: string, maxSeconds = 9): { start: number; seconds: number } | null {
  let best: { start: number; end: number; speech: number } | null = null;
  let run: { start: number; end: number; speech: number } | null = null;
  for (const w of [...fileWords].sort((a, b) => a.start - b.start)) {
    if (w.voice !== voice || (run && (w.start - run.end > 1 || w.end - run.start > maxSeconds))) run = null;
    if (w.voice !== voice || w.end - w.start > MAX_WORD_SECONDS) {
      run = null;
      continue;
    }
    run = run ? { start: run.start, end: w.end, speech: run.speech + w.end - w.start } : { start: w.start, end: w.end, speech: w.end - w.start };
    if (!best || run.speech > best.speech) best = run;
  }
  return best ? { start: Math.max(0, best.start - 0.1), seconds: best.end - best.start + 0.3 } : null;
}

export type BotRecording = { id: string; expires_at?: string | null; status?: { code?: string } };

/**
 * True when every recording has been deleted or has expired. Recall.ai drops a deleted recording from the list,
 * so an empty list means "gone" once the meeting ended over an hour ago, and "not ready yet" before that.
 */
export function recordingGone(recordings: BotRecording[], now: number, endedAt: string | null): boolean {
  if (!recordings.length) return !!endedAt && now - Date.parse(endedAt) > 3_600_000;
  return recordings.every((r) =>
    r.status?.code === 'deleted' || (!!r.expires_at && Date.parse(r.expires_at) <= now)
  );
}
