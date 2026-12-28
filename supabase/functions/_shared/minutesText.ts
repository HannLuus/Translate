/**
 * Pure helpers for meeting minutes and the tidy transcript (no network, unit-tested).
 * The whole meeting is always used: nothing here may silently drop part of it.
 */

export type MeetingLine = {
  burmese?: string;
  english: string;
  segmentIndex?: number;
  speaker?: string;
};

export type DiscussionPoint = { speaker?: string; text: string };
export type DiscussionTopic = { topic: string; points: DiscussionPoint[]; outcome?: string };
export type TranscriptTurn = { speaker: string; text: string };
export type TranscriptSection = { heading: string; gist?: string; turns: TranscriptTurn[] };

/** Above this the Burmese originals are left out (the English of every line always stays). */
export const MAX_BILINGUAL_CHARS = 400_000;
/** English characters per AI call for the tidy transcript: small enough that the answer is never cut off. */
export const TRANSCRIPT_CHUNK_CHARS = 14_000;

const str = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export function speakerName(speaker: string | undefined): string {
  const s = str(speaker);
  if (!s || s === 'them') return '';
  return s === 'you' ? 'You (English)' : s;
}

function lineText(line: MeetingLine, index: number, withBurmese: boolean): string {
  const who = speakerName(line.speaker);
  const my = withBurmese && line.burmese?.trim() ? `\n[Burmese]: ${line.burmese.trim()}` : '';
  return `--- ${line.segmentIndex ?? index + 1}${who ? ` · ${who}` : ''} ---\n${line.speaker === 'you' ? 'You (English)' : '[English]'}: ${line.english.trim().replace(/^You \(English\):\s*/, '')}${my}`;
}

export function buildMeetingSource(lines: MeetingLine[], maxBilingualChars = MAX_BILINGUAL_CHARS): string {
  const used = lines.filter((l) => l?.english?.trim());
  const full = used.map((l, i) => lineText(l, i, true)).join('\n\n');
  return full.length <= maxBilingualChars ? full : used.map((l, i) => lineText(l, i, false)).join('\n\n');
}

export function chunkLines(lines: MeetingLine[], maxChars = TRANSCRIPT_CHUNK_CHARS): MeetingLine[][] {
  const chunks: MeetingLine[][] = [];
  let current: MeetingLine[] = [];
  let size = 0;
  for (const line of lines) {
    const n = line.english?.trim().length ?? 0;
    if (!n) continue;
    if (current.length && size + n > maxChars) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(line);
    size += n;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export function parseDiscussion(v: unknown): DiscussionTopic[] {
  if (!Array.isArray(v)) return [];
  const out: DiscussionTopic[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    const points: DiscussionPoint[] = [];
    for (const p of Array.isArray(o.points) ? o.points : []) {
      const text = str(typeof p === 'string' ? p : (p as Record<string, unknown> | null)?.text);
      const speaker = typeof p === 'string' ? '' : str((p as Record<string, unknown> | null)?.speaker);
      if (text) points.push({ ...(speaker ? { speaker } : {}), text });
    }
    const outcome = str(o.outcome);
    if (points.length || outcome) {
      out.push({ topic: str(o.topic) || 'Discussion', points, ...(outcome ? { outcome } : {}) });
    }
  }
  return out;
}

/** Text form of the topics. The app turns "## " and "- " into headings and bullets in Word, PDF and on screen. */
export function renderDiscussion(topics: DiscussionTopic[]): string {
  return topics
    .map((t, i) =>
      [
        `## ${i + 1}. ${t.topic.replace(/^\d+[.)]\s*/, '')}`,
        ...t.points.map((p) => `- ${p.speaker ? `${p.speaker}: ` : ''}${p.text}`),
        ...(t.outcome ? [`- Outcome: ${t.outcome}`] : []),
      ].join('\n'),
    )
    .join('\n\n');
}

export function parseSections(v: unknown): TranscriptSection[] {
  if (!Array.isArray(v)) return [];
  const out: TranscriptSection[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    const turns: TranscriptTurn[] = [];
    for (const t of Array.isArray(o.turns) ? o.turns : []) {
      if (!t || typeof t !== 'object') continue;
      const text = str((t as Record<string, unknown>).text);
      const speaker = str((t as Record<string, unknown>).speaker);
      if (!text) continue;
      const last = turns[turns.length - 1];
      if (last && speaker && last.speaker === speaker) last.text += ` ${text}`;
      else turns.push({ speaker, text });
    }
    const gist = str(o.gist);
    if (turns.length) out.push({ heading: str(o.heading) || 'Discussion', ...(gist ? { gist } : {}), turns });
  }
  return out;
}

/** Joins the parts of a long meeting; a topic that runs over the cut stays one section. */
export function joinSections(parts: TranscriptSection[][]): TranscriptSection[] {
  const out: TranscriptSection[] = [];
  for (const section of parts.flat()) {
    const last = out[out.length - 1];
    if (last && last.heading.toLowerCase() === section.heading.toLowerCase()) last.turns.push(...section.turns);
    else out.push({ ...section, turns: [...section.turns] });
  }
  return out;
}

export function parseJsonObject(raw: string): Record<string, unknown> {
  const text = raw.replace(/^\s*```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected a JSON object');
  return parsed as Record<string, unknown>;
}
