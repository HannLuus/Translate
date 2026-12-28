import type { SelectedPersonSnapshot } from '../types';
import type { SavedSegmentRow } from './meetingFormat';

/** Several people on one computer: which voice said which line, and the names the organiser gave them. */
export type RoomVoice = { id: string; seconds: number; lines: number; samples: string[]; clip?: string };
export type RoomVoicesJob = {
  id: string;
  bot_meeting_id: string;
  participant_id: number;
  device_name: string;
  status: 'queued' | 'working' | 'done' | 'failed';
  detail: string | null;
  result: { voices: RoomVoice[]; lines: { idx: number; voice: string; english: string }[] } | null;
  /** voice id → name */
  names: Record<string, string>;
};
type Snapshot = { ids: string[]; people: SelectedPersonSnapshot[]; attendanceBlock?: string };
type KnownPerson = { id: string; name: string; position?: string | null; department?: string | null };

const lineKey = (idx: number, english: string) => `${idx}|${english.trim()}`;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Puts the names on the lines. Always starts from the voices, so names can be changed again later. */
export function applyRoomVoices(rows: SavedSegmentRow[], jobs: RoomVoicesJob[]): SavedSegmentRow[] {
  const speaker = new Map<string, string>();
  for (const job of jobs) {
    if (!Object.values(job.names).some((n) => n.trim())) continue;
    for (const l of job.result?.lines ?? []) {
      speaker.set(lineKey(l.idx, l.english), l.voice ? job.names[l.voice]?.trim() || `Room voice ${l.voice}` : 'Speaker in the room');
    }
  }
  return rows.map((r) => {
    const name = speaker.get(lineKey(r.segmentIndex, r.english));
    return name ? { ...r, speaker: name } : r;
  });
}

/** The named people were in the meeting too: add them to the people and the "Present" line. */
export function addRoomPeople(snapshot: Snapshot | null | undefined, jobs: RoomVoicesJob[], known: KnownPerson[]): Snapshot {
  // Start without the people added by an earlier round of naming.
  const people = (snapshot?.people ?? []).filter((p) => !p.id.startsWith('room-'));
  for (const job of jobs) {
    const device = people.find((p) => sameName(p.teamsName ?? '', job.device_name) || sameName(p.name, job.device_name));
    for (const raw of Object.values(job.names)) {
      const name = raw.trim();
      if (!name || people.some((p) => sameName(p.name, name))) continue;
      const person = known.find((k) => sameName(k.name, name));
      people.push({
        id: `room-${job.id}-${name}`,
        name,
        position: person?.position ?? '',
        department: person?.department ?? '',
        joinedAt: device?.joinedAt ?? null,
        leftAt: device?.leftAt ?? null,
      });
    }
  }
  const present = `Present: ${people.map((p) => (p.position ? `${p.name} (${p.position})` : p.name)).join(', ')}`;
  const rest = (snapshot?.attendanceBlock ?? '').split(' · ').filter((part) => part && !part.startsWith('Present:'));
  return { ids: people.map((p) => p.id), people, attendanceBlock: people.length ? [present, ...rest].join(' · ') : '' };
}
