/**
 * Multi-session meetings: continue / reconnect, stitch transcripts, one set of minutes.
 */

import { extractNewSuffix, isDuplicateSegment } from '../textMerge';
import type { TranslationSegment } from '../types';

export type MeetingSessionReason = 'normal' | 'reconnected' | 'continued';

export type MeetingSession = {
  start: string;
  end?: string;
  reason: MeetingSessionReason;
};

export const CONTINUE_WINDOW_MS = 3 * 60 * 60 * 1000;
export const CONTINUE_HIGHLIGHT_GAP_MS = 30 * 60 * 1000;

const DIVIDER_RE = /^— .+ —$/;

export function isDividerLine(text: string | undefined | null): boolean {
  return Boolean(text && DIVIDER_RE.test(text.trim()));
}

export function formatClock(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function reconnectDividerText(at: Date = new Date()): string {
  return `— Reconnected ${formatClock(at)} —`;
}

export function sessionDividerText(sessionNumber: number, at: Date = new Date()): string {
  return `— Session ${sessionNumber} · ${formatClock(at)} —`;
}

export function makeDividerSegment(text: string, id: number, shownAt = Date.now()): TranslationSegment {
  return {
    id,
    text,
    shownAt,
    segmentIndex: undefined,
  };
}

export function closeOpenSession(sessions: MeetingSession[], endIso = new Date().toISOString()): MeetingSession[] {
  if (sessions.length === 0) return sessions;
  const next = sessions.map((s) => ({ ...s }));
  const last = next[next.length - 1];
  if (!last.end) last.end = endIso;
  return next;
}

export function openSession(
  sessions: MeetingSession[],
  reason: MeetingSessionReason,
  startIso = new Date().toISOString(),
): MeetingSession[] {
  const closed = closeOpenSession(sessions, startIso);
  return [...closed, { start: startIso, reason }];
}

export function shouldPromptContinue(opts: {
  lastUpdatedAt: string | number | Date | null | undefined;
  now?: number;
}): boolean {
  if (opts.lastUpdatedAt == null) return false;
  const updated = new Date(opts.lastUpdatedAt).getTime();
  if (!Number.isFinite(updated)) return false;
  const now = opts.now ?? Date.now();
  return now - updated >= 0 && now - updated < CONTINUE_WINDOW_MS;
}

export function continueIsHighlighted(opts: {
  lastTitle?: string | null;
  currentTitle?: string | null;
  lastUpdatedAt: string | number | Date | null | undefined;
  now?: number;
}): boolean {
  const last = (opts.lastTitle ?? '').trim().toLowerCase();
  const current = (opts.currentTitle ?? '').trim().toLowerCase();
  if (last && current && last === current) return true;
  if (opts.lastUpdatedAt == null) return false;
  const updated = new Date(opts.lastUpdatedAt).getTime();
  if (!Number.isFinite(updated)) return false;
  const now = opts.now ?? Date.now();
  return now - updated >= 0 && now - updated < CONTINUE_HIGHLIGHT_GAP_MS;
}

export function maxSegmentIndex(segments: Array<{ segmentIndex?: number }>): number {
  let max = 0;
  for (const s of segments) {
    if (typeof s.segmentIndex === 'number' && s.segmentIndex > max) max = s.segmentIndex;
  }
  return max;
}

export function savedRowsToSegments(
  rows: Array<{ segmentIndex?: number; english?: string; burmese?: string; speaker?: string }>,
  startId = 1,
): TranslationSegment[] {
  return rows
    .filter((r) => (r.english ?? '').trim() || (r.burmese ?? '').trim())
    .map((r, i) => ({
      id: startId + i,
      segmentIndex: r.segmentIndex,
      text: (r.english ?? '').trim(),
      burmeseText: r.burmese?.trim() || undefined,
      shownAt: 0,
      speaker: r.speaker,
      speakerName: r.speaker && r.speaker !== 'you' && r.speaker !== 'them' ? r.speaker : undefined,
    }));
}

export function appendDivider(
  segments: TranslationSegment[],
  divider: TranslationSegment,
): TranslationSegment[] {
  if (segments.some((s) => s.text === divider.text)) return segments;
  return [...segments, divider];
}

/** Stall keeps the meeting open: session, saved id, queue and transcript stay. */
export function applyStallKeepSession<T extends {
  sessionOpen: boolean;
  captureRunning: boolean;
  savedMeetingId: string | null;
  transcript: string[];
  queueCount: number;
}>(state: T): T & { sessionOpen: true; captureRunning: false; showReconnect: true } {
  return {
    ...state,
    sessionOpen: true,
    captureRunning: false,
    showReconnect: true,
  };
}

export function mergeJoinOverlap(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (isDividerLine(line)) {
      out.push(line);
      continue;
    }
    const lastSpeech = [...out].reverse().find((l) => !isDividerLine(l)) ?? '';
    if (!lastSpeech) {
      out.push(line);
      continue;
    }
    if (isDuplicateSegment(line, lastSpeech)) continue;
    const suffix = extractNewSuffix(line, lastSpeech);
    if (!suffix.trim()) continue;
    if (suffix !== line && isDuplicateSegment(suffix, lastSpeech)) continue;
    out.push(suffix);
  }
  return out;
}

function sessionRangeLabel(session: MeetingSession): string {
  const start = formatClock(new Date(session.start));
  const end = session.end ? formatClock(new Date(session.end)) : start;
  return start === end ? start : `${start}-${end}`;
}

export function minutesHeader(sessions: MeetingSession[]): string {
  const n = sessions.length;
  if (n <= 1) return 'Meeting minutes';
  const ranges = sessions.map(sessionRangeLabel).join(', ');
  return `Meeting minutes — ${n} sessions (${ranges})`;
}

export type MinutesBuildInput = {
  english: string;
  burmese?: string;
  segmentIndex?: number;
  speaker?: string;
};

export function buildMinutesFromSessions(
  segments: TranslationSegment[],
  sessions: MeetingSession[],
): {
  header: string;
  transcript: string;
  payload: MinutesBuildInput[];
  mergedLines: string[];
} {
  const ordered = [...segments].sort((a, b) => {
    const ai = a.segmentIndex ?? a.id;
    const bi = b.segmentIndex ?? b.id;
    if (a.shownAt && b.shownAt && a.shownAt !== b.shownAt) return a.shownAt - b.shownAt;
    return ai - bi || a.id - b.id;
  });

  const speechLines = ordered
    .map((s) => s.text?.trim() ?? '')
    .filter((t) => t && !isDividerLine(t));
  const mergedLines = mergeJoinOverlap(speechLines);
  const header = minutesHeader(sessions);
  const transcript = [header, ...mergedLines].join('\n').trim();

  const payload: MinutesBuildInput[] = [];
  let last = '';
  for (const seg of ordered) {
    const eng = seg.text?.trim() ?? '';
    if (!eng || isDividerLine(eng)) continue;
    if (last && isDuplicateSegment(eng, last)) continue;
    const suffix = last ? extractNewSuffix(eng, last) : eng;
    if (!suffix.trim()) continue;
    payload.push({
      english: suffix,
      burmese: seg.burmeseText,
      segmentIndex: seg.segmentIndex,
      speaker: seg.speaker,
    });
    last = suffix;
  }

  return { header, transcript, payload, mergedLines };
}

export function applyMinutesHeader<T extends { chronologicalRecord?: string; executiveSummary?: string }>(
  minutes: T,
  header: string,
): T {
  if (!header || header === 'Meeting minutes') return minutes;
  const chrono = (minutes.chronologicalRecord ?? '').trim();
  if (chrono.startsWith(header)) return minutes;
  return {
    ...minutes,
    chronologicalRecord: chrono ? `${header}\n\n${chrono}` : header,
  };
}
