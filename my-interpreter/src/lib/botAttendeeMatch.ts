/** Frontend copy of the task-23 attendee matching and minutes block. */

export const PHONE_CALLER_LABEL = 'Phone caller';

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'u', 'daw', 'ko', 'ma', 'dr']);
const LATE_GRACE_MS = 2 * 60 * 1000;

export type DirectoryPerson = {
  id?: string;
  name?: string;
  position?: string;
  department?: string;
  burmeseName?: string;
};

export type BotAttendee = {
  participantId: number;
  name: string;
  isHost: boolean;
  joinedAt: string | null;
  leftAt: string | null;
  matchedPersonId: string | null;
  position: string | null;
  displayName?: string;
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

export function displayAttendeeName(teamsName: string, match: DirectoryPerson | null): string {
  if (isPhoneNumberName(teamsName) || isDigitsOnlyName(teamsName)) return PHONE_CALLER_LABEL;
  if (match?.name?.trim()) return match.name.trim();
  return teamsName.trim() || 'Participant';
}

export function rematchAttendees(attendees: BotAttendee[], directory: DirectoryPerson[]): BotAttendee[] {
  return attendees.map((row) => {
    const match = matchDirectoryPerson(row.name, directory);
    return {
      ...row,
      matchedPersonId: match?.id ?? null,
      position: match?.position?.trim() || null,
      displayName: displayAttendeeName(row.name, match),
    };
  });
}

export function speakerLabelFor(
  teamsName: string | undefined,
  attendees: BotAttendee[],
): { name: string; position: string | null } {
  const raw = (teamsName ?? '').trim();
  if (!raw) return { name: '', position: null };
  const found = attendees.find(
    (a) => a.name === raw || a.displayName === raw || normalizePersonName(a.name) === normalizePersonName(raw),
  );
  if (found?.matchedPersonId && found.displayName) {
    return { name: found.displayName, position: found.position };
  }
  if (found?.displayName) return { name: found.displayName, position: found.position };
  if (isPhoneNumberName(raw)) return { name: PHONE_CALLER_LABEL, position: null };
  return { name: raw, position: null };
}

function formatClock(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function buildAttendanceBlock(
  attendees: BotAttendee[],
  meetingStartIso?: string | null,
  meetingEndIso?: string | null,
): string {
  const unique: BotAttendee[] = [];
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

export function snapshotFromAttendees(
  attendees: BotAttendee[],
  directory: DirectoryPerson[],
): Array<{
  id: string;
  name: string;
  position: string;
  department: string;
  joinedAt?: string | null;
  leftAt?: string | null;
  teamsName?: string;
}> {
  const seen = new Set<string>();
  const out: Array<{
    id: string;
    name: string;
    position: string;
    department: string;
    joinedAt?: string | null;
    leftAt?: string | null;
    teamsName?: string;
  }> = [];
  for (const row of attendees) {
    const match = row.matchedPersonId
      ? directory.find((p) => p.id === row.matchedPersonId)
      : matchDirectoryPerson(row.name, directory);
    const id = match?.id || `bot-${row.participantId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: match?.name?.trim() || row.displayName || row.name,
      position: match?.position?.trim() || row.position || '',
      department: match?.department?.trim() || '',
      joinedAt: row.joinedAt,
      leftAt: row.leftAt,
      teamsName: row.name,
    });
  }
  return out;
}
