// Invite cleanup: strip Teams / Zoom / Google Meet boilerplate, extract join URL,
// and filter out rooms, notification bots, and the user's own email.

import type { Ev, Person } from './providers.ts';

const NOT_A_PERSON = /no-?reply|do-?not-?reply|calendar-notification|notifications?@|mailer-daemon/i;
const ROOM = /^(room|resource|conf|meetingroom)[-_.]|@resource\.calendar\.google\.com$/i;

const JOIN_URL_RE =
  /https:\/\/(?:teams\.microsoft\.com\/l\/meetup-join\/[^\s<>"]+|meet\.google\.com\/[a-z-]+|[\w.-]*zoom\.us\/j\/[^\s<>"]+|[\w.-]+\.webex\.com\/[^\s<>"]+)/i;

const BOILERPLATE_START_PATTERNS = [
  /^_{5,}$/,
  /^-{5,}$/,
  /^={5,}$/,
  /^Microsoft Teams\b/i,
  /^Join on your computer,?\s*mobile app or room device/i,
  /^Join the meeting now/i,
  /^Click here to join the meeting/i,
  /^Need help\?/i,
  /^Join Zoom Meeting/i,
  /^One tap mobile/i,
  /^Dial by your location/i,
  /^To join the video meeting, click this link:/i,
  /^-::~:~::~:~:/,
];

const BOILERPLATE_LINE_PATTERNS = [
  /^Meeting ID:\s*\S+/i,
  /^Passcode:\s*\S+/i,
  /^PIN:\s*\S+/i,
  /^Dial in by phone/i,
  /^Find a local number/i,
  /^Phone conference ID:/i,
  /^For organizers:\s*Meeting options/i,
  /^Reset PIN/i,
  /^Learn More\s*\|/i,
  /^Meeting options\b/i,
  /^Otherwise, to join by phone, dial\b/i,
  /^More phone numbers\b/i,
  /^Join by SIP\b/i,
  /^Join with a video conferencing device/i,
  /^Tenant key:/i,
  /^Video ID:/i,
  /^\+\d[\d\s()-]{6,}.*#/,
];

export function stripInviteBoilerplate(
  rawText: string,
  explicitJoinUrl?: string,
  maxChars = 1000,
): { agenda: string; joinUrl?: string } {
  const text = (rawText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const joinUrl = explicitJoinUrl?.trim() || text.match(JOIN_URL_RE)?.[0] || undefined;

  const lines = text.split('\n');
  const kept: string[] = [];
  let inBoilerplateBlock = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!inBoilerplateBlock && BOILERPLATE_START_PATTERNS.some((re) => re.test(trimmed))) {
      inBoilerplateBlock = true;
      continue;
    }
    if (inBoilerplateBlock) {
      // End of Teams/Google block when closing divider appears
      if (/^[~_-]{5,}$/.test(trimmed) || /~:~::$/.test(trimmed)) {
        inBoilerplateBlock = false;
      }
      continue;
    }
    if (BOILERPLATE_LINE_PATTERNS.some((re) => re.test(trimmed))) continue;
    if (JOIN_URL_RE.test(trimmed) && trimmed.replace(JOIN_URL_RE, '').trim().length < 25) continue;
    kept.push(line.trimEnd());
  }

  const cleaned = kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length <= maxChars) {
    return { agenda: cleaned, joinUrl };
  }
  return { agenda: cleaned.slice(0, maxChars).trimEnd(), joinUrl };
}

export function filterMeetingPeople(
  organizer: Person | null | undefined,
  attendees: Person[] | undefined,
  selfEmails: string[] = [],
): Person[] {
  const selfSet = new Set(selfEmails.map((s) => s.trim().toLowerCase()).filter(Boolean));
  const byEmail = new Map<string, Person>();

  const consider = (p: Person | null | undefined) => {
    if (!p?.email) return;
    const email = p.email.trim().toLowerCase();
    if (!email.includes('@')) return;
    if (selfSet.has(email) || ROOM.test(email) || NOT_A_PERSON.test(email)) return;
    const name = (p.name ?? '').trim();
    const prev = byEmail.get(email);
    if (!prev || (!prev.name && name)) {
      byEmail.set(email, { email, name });
    }
  };

  consider(organizer);
  for (const a of attendees ?? []) consider(a);

  return [...byEmail.values()];
}

export type CleanedCalendarEvent = {
  id: string;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  agenda: string;
  joinUrl?: string;
  people: Person[];
};

export function toCleanedCalendarEvent(ev: Ev, selfEmails: string[] = []): CleanedCalendarEvent {
  const selfList = [...selfEmails, ...(ev.self ? [ev.self] : [])];
  const { agenda, joinUrl } = stripInviteBoilerplate(ev.notes, ev.join, 1000);
  const people = filterMeetingPeople(ev.organizer, ev.attendees, selfList);
  return {
    id: ev.id,
    title: ev.title,
    allDay: ev.allDay,
    start: ev.start,
    end: ev.end,
    agenda,
    joinUrl,
    people,
  };
}
