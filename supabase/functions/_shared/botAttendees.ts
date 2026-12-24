/** Task 23: attendee names, bot self-exclusion, join/leave map, directory matching. */

import { BOT_NAME } from './botMeetings.ts';

export const PHONE_CALLER_LABEL = 'Phone caller';

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'u', 'daw', 'ko', 'ma', 'dr']);
const LATE_GRACE_MS = 2 * 60 * 1000;

export type DirectoryPerson = {
  id?: string;
  name?: string;
  position?: string;
  burmeseName?: string;
};

export type ParticipantInfo = {
  id?: number;
  name?: string | null;
  is_host?: boolean;
  platform?: string | null;
  extra_data?: unknown;
  email?: string | null;
  is_bot?: boolean;
};

export type AttendeeVisit = { joinedAt: string; leftAt: string | null };

export type AttendeeRecord = {
  participantId: number;
  name: string;
  isHost: boolean;
  joinedAt: string;
  leftAt: string | null;
  visits: AttendeeVisit[];
};

export type MatchedAttendee = {
  participantId: number;
  name: string;
  isHost: boolean;
  joinedAt: string | null;
  leftAt: string | null;
  matchedPersonId: string | null;
  position: string | null;
  displayName: string;
};

export function isBurmeseScript(text: string): boolean {
  return /[\u1000-\u109F]/.test(text);
}

export function isPhoneNumberName(name: string | null | undefined): boolean {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return false;
  const compact = trimmed.replace(/[\s\-().+]/g, '');
  return /^\d{6,}$/.test(compact);
}

export function isDigitsOnlyName(name: string | null | undefined): boolean {
  const compact = (name ?? '').trim().replace(/\s+/g, '');
  return compact.length > 0 && /^\d+$/.test(compact);
}

function stripGuestTags(name: string): string {
  return name
    .replace(/\((guest|external)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePersonName(raw: string | null | undefined): string {
  let name = stripGuestTags((raw ?? '').trim()).toLowerCase();
  if (!name) return '';
  const tokens = name.split(' ').filter(Boolean);
  while (tokens.length > 1 && TITLES.has(tokens[0]!.replace(/\.$/, ''))) {
    const first = tokens[0]!.replace(/\.$/, '');
    const second = tokens[1]!.replace(/\.$/, '');
    if (first === second) break;
    tokens.shift();
  }
  name = tokens.join(' ').replace(/\s+/g, ' ').trim();
  if (isDigitsOnlyName(name) || isPhoneNumberName(name)) return '';
  return name;
}

function extraMarksBot(extra: unknown): boolean {
  if (!extra || typeof extra !== 'object') return false;
  const row = extra as Record<string, unknown>;
  if (row.is_bot === true || row.bot === true || row.isBot === true) return true;
  const microsoft = row.microsoft;
  if (microsoft && typeof microsoft === 'object') {
    const ms = microsoft as Record<string, unknown>;
    if (ms.is_bot === true || ms.bot === true) return true;
  }
  return false;
}

export function isBotParticipant(participant: ParticipantInfo | null | undefined): boolean {
  if (!participant) return false;
  const name = (participant.name ?? '').trim();
  if (name === BOT_NAME || name === 'Vetro Junction Interpreter') return true;
  if (participant.is_bot === true) return true;
  const platform = (participant.platform ?? '').toLowerCase();
  if (platform === 'bot' || platform.includes('bot')) return true;
  return extraMarksBot(participant.extra_data);
}

function wordsOf(name: string): string[] {
  return name.split(' ').map((w) => w.trim()).filter(Boolean);
}

export function matchDirectoryPerson(
  teamsName: string | null | undefined,
  directory: DirectoryPerson[],
): DirectoryPerson | null {
  const raw = (teamsName ?? '').trim();
  if (!raw || isPhoneNumberName(raw) || isDigitsOnlyName(raw)) return null;

  for (const person of directory) {
    const burmese = (person.burmeseName ?? '').trim();
    if (burmese && burmese === raw) return person;
    if ((person.name ?? '').trim() === raw && isBurmeseScript(raw)) return person;
  }

  const norm = normalizePersonName(raw);
  if (!norm) return null;

  for (const person of directory) {
    if (normalizePersonName(person.name) === norm) return person;
  }

  if (isBurmeseScript(raw) || isBurmeseScript(norm)) return null;

  const words = wordsOf(norm);
  if (words.length < 2) return null;

  let best: DirectoryPerson | null = null;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const person of directory) {
    const pNorm = normalizePersonName(person.name);
    if (!pNorm || isBurmeseScript(pNorm)) continue;
    const pWords = wordsOf(pNorm);
    if (pWords.length < 2) continue;
    const shorter = words.length <= pWords.length ? words : pWords;
    const longer = words.length <= pWords.length ? pWords : words;
    if (shorter.length < 2) continue;
    if (!shorter.every((w) => longer.includes(w))) continue;
    const gap = Math.abs(pWords.length - words.length);
    if (gap < bestGap) {
      best = person;
      bestGap = gap;
    }
  }
  return best;
}

export function displayAttendeeName(
  teamsName: string,
  match: DirectoryPerson | null,
): string {
  if (isPhoneNumberName(teamsName) || isDigitsOnlyName(teamsName)) return PHONE_CALLER_LABEL;
  if (match?.name?.trim()) return match.name.trim();
  return teamsName.trim() || 'Participant';
}

export function matchAttendees(
  rows: Array<{
    participant_id?: number;
    participantId?: number;
    name?: string | null;
    is_host?: boolean;
    isHost?: boolean;
    joined_at?: string | null;
    joinedAt?: string | null;
    left_at?: string | null;
    leftAt?: string | null;
  }>,
  directory: DirectoryPerson[],
): MatchedAttendee[] {
  return rows.map((row) => {
    const participantId = Number(row.participantId ?? row.participant_id ?? 0);
    const teamsName = (row.name ?? '').trim() || `Participant ${participantId}`;
    const match = matchDirectoryPerson(teamsName, directory);
    return {
      participantId,
      name: teamsName,
      isHost: Boolean(row.isHost ?? row.is_host),
      joinedAt: row.joinedAt ?? row.joined_at ?? null,
      leftAt: row.leftAt ?? row.left_at ?? null,
      matchedPersonId: match?.id ?? null,
      position: match?.position?.trim() || null,
      displayName: displayAttendeeName(teamsName, match),
    };
  });
}

function isoFromUnknown(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
    return value.trim();
  }
  return fallback;
}

export function applyParticipantEvent(
  map: Map<number, AttendeeRecord>,
  event: string,
  participant: ParticipantInfo | null | undefined,
  timestamp: { absolute?: string } | null | undefined,
  nowIso: string,
): AttendeeRecord | null {
  if (!participant || typeof participant.id !== 'number') return null;
  if (isBotParticipant(participant)) return null;
  const id = participant.id;
  const name = (participant.name ?? '').trim() || `Participant ${id}`;
  const at = isoFromUnknown(timestamp?.absolute, nowIso);
  const existing = map.get(id);

  if (event === 'participant_events.join') {
    if (!existing) {
      const row: AttendeeRecord = {
        participantId: id,
        name,
        isHost: Boolean(participant.is_host),
        joinedAt: at,
        leftAt: null,
        visits: [{ joinedAt: at, leftAt: null }],
      };
      map.set(id, row);
      return row;
    }
    existing.name = name || existing.name;
    existing.isHost = Boolean(participant.is_host) || existing.isHost;
    existing.leftAt = null;
    const last = existing.visits[existing.visits.length - 1];
    if (!last || last.leftAt) {
      existing.visits.push({ joinedAt: at, leftAt: null });
    }
    map.set(id, existing);
    return existing;
  }

  if (event === 'participant_events.leave') {
    if (!existing) {
      const row: AttendeeRecord = {
        participantId: id,
        name,
        isHost: Boolean(participant.is_host),
        joinedAt: at,
        leftAt: at,
        visits: [{ joinedAt: at, leftAt: at }],
      };
      map.set(id, row);
      return row;
    }
    existing.name = name || existing.name;
    existing.leftAt = at;
    const last = existing.visits[existing.visits.length - 1];
    if (last && !last.leftAt) last.leftAt = at;
    else existing.visits.push({ joinedAt: existing.joinedAt, leftAt: at });
    map.set(id, existing);
    return existing;
  }

  if (event === 'participant_events.update') {
    if (!existing) {
      const row: AttendeeRecord = {
        participantId: id,
        name,
        isHost: Boolean(participant.is_host),
        joinedAt: at,
        leftAt: null,
        visits: [{ joinedAt: at, leftAt: null }],
      };
      map.set(id, row);
      return row;
    }
    existing.name = name || existing.name;
    existing.isHost = Boolean(participant.is_host);
    map.set(id, existing);
    return existing;
  }

  return existing ?? null;
}

export function attendeesStillInCall(map: Map<number, AttendeeRecord>): number {
  let n = 0;
  for (const row of map.values()) {
    if (!row.leftAt) n += 1;
  }
  return n;
}

export function formatClock(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function buildAttendanceBlock(
  attendees: Array<{
    name: string;
    displayName?: string;
    position?: string | null;
    joinedAt?: string | null;
    leftAt?: string | null;
  }>,
  meetingStartIso?: string | null,
  meetingEndIso?: string | null,
): string {
  const unique: typeof attendees = [];
  const seen = new Set<string>();
  for (const row of attendees) {
    const key = (row.displayName || row.name).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  if (unique.length === 0) return '';

  const startMs = meetingStartIso ? new Date(meetingStartIso).getTime() : NaN;
  const endMs = meetingEndIso ? new Date(meetingEndIso).getTime() : NaN;

  const present = unique.map((row) => {
    const label = (row.displayName || row.name).trim();
    const position = (row.position ?? '').trim();
    return position ? `${label} (${position})` : label;
  });

  const leftEarly = unique
    .filter((row) => {
      if (!row.leftAt) return false;
      const leftMs = new Date(row.leftAt).getTime();
      if (Number.isNaN(leftMs)) return false;
      if (!Number.isNaN(endMs)) return leftMs < endMs - LATE_GRACE_MS;
      return true;
    })
    .map((row) => `${(row.displayName || row.name).trim()} ${formatClock(row.leftAt)}`.trim());

  const joinedLate = unique
    .filter((row) => {
      if (!row.joinedAt || Number.isNaN(startMs)) return false;
      const joinedMs = new Date(row.joinedAt).getTime();
      if (Number.isNaN(joinedMs)) return false;
      return joinedMs > startMs + LATE_GRACE_MS;
    })
    .map((row) => `${(row.displayName || row.name).trim()} ${formatClock(row.joinedAt)}`.trim());

  const parts = [`Present: ${present.join(', ')}`];
  if (leftEarly.length) parts.push(`Left early: ${leftEarly.join(', ')}`);
  if (joinedLate.length) parts.push(`Joined late: ${joinedLate.join(', ')}`);
  return parts.join(' · ');
}

export function attendeeRowFromRecord(meetingId: string, row: AttendeeRecord): Record<string, unknown> {
  return {
    bot_meeting_id: meetingId,
    participant_id: row.participantId,
    name: row.name,
    is_host: row.isHost,
    joined_at: row.joinedAt,
    left_at: row.leftAt,
    visits: row.visits,
  };
}
