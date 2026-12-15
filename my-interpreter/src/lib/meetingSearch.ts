import type { SavedMeetingRow } from '../services/meetingsDb';
import { getActionItemRows } from './meetingFormat';

export type MeetingSearchHit = {
  /** Line/snippet containing the match */
  snippet: string;
  /** Segment index if the match was inside a transcript segment */
  segmentIndex?: number;
};

/** Find the first matching line in a meeting's title, minutes, or bilingual transcript. */
export function findMeetingSearchHit(meeting: SavedMeetingRow, query: string): MeetingSearchHit | null {
  const q = query.trim();
  if (!q) return null;
  const lowerQ = q.toLowerCase();

  const contains = (s: string | undefined | null): string | null => {
    if (!s) return null;
    return s.toLowerCase().includes(lowerQ) ? s.trim() : null;
  };

  if (contains(meeting.title)) {
    return { snippet: meeting.title };
  }

  const m = meeting.minutes;
  if (m) {
    const sum = contains(m.executiveSummary || m.summary);
    if (sum) return { snippet: trimSnippet(sum, q) };

    for (const d of m.decisions ?? []) {
      const hit = contains(d);
      if (hit) return { snippet: trimSnippet(hit, q) };
    }
    for (const row of getActionItemRows(m)) {
      const combined = [row.owner, row.task, row.due].filter(Boolean).join(' — ');
      if (contains(combined)) return { snippet: trimSnippet(combined, q) };
    }
    for (const oq of m.openQuestions ?? []) {
      const hit = contains(oq);
      if (hit) return { snippet: trimSnippet(hit, q) };
    }
  }

  for (const seg of meeting.segments ?? []) {
    const eng = contains(seg.english);
    if (eng) return { snippet: trimSnippet(eng, q), segmentIndex: seg.segmentIndex };
    const bur = contains(seg.burmese);
    if (bur) return { snippet: trimSnippet(bur, q), segmentIndex: seg.segmentIndex };
  }

  return null;
}

function trimSnippet(text: string, query: string, maxLen = 140): string {
  if (text.length <= maxLen) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return `${text.slice(0, maxLen - 1)}…`;
  const start = Math.max(0, idx - 40);
  const end = Math.min(text.length, idx + query.length + 80);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

/** Split text into plain and matching parts for safe <mark> rendering. */
export function splitHighlightParts(
  text: string,
  query: string,
): Array<{ text: string; match: boolean }> {
  const q = query.trim();
  if (!q) return [{ text, match: false }];
  const lowerText = text.toLowerCase();
  const lowerQ = q.toLowerCase();
  const parts: Array<{ text: string; match: boolean }> = [];
  let cursor = 0;
  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerQ, cursor);
    if (idx === -1) {
      parts.push({ text: text.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) {
      parts.push({ text: text.slice(cursor, idx), match: false });
    }
    parts.push({ text: text.slice(idx, idx + q.length), match: true });
    cursor = idx + q.length;
  }
  return parts;
}
