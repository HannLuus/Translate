// Pure TypeScript RFC 5545 (.ics) parser for Outlook / Google / Apple calendar invitations.
// Extracts VEVENT title, notes, start/end, organizer, attendees (rooms/resources removed), and join link.

import { normalizePerson, type Ev, type Person } from './providers.ts';

function unfoldLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const out: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

type ParsedProp = {
  name: string;
  params: Record<string, string>;
  value: string;
};

function parsePropertyLine(line: string): ParsedProp | null {
  // Split at first unquoted colon
  let inQuote = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ':' && !inQuote) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx <= 0) return null;

  const head = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);

  // Split head on unquoted semicolons
  const parts: string[] = [];
  let cur = '';
  inQuote = false;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ';' && !inQuote) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);

  const name = parts[0].trim().toUpperCase();
  const params: Record<string, string> = {};
  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf('=');
    if (eq > 0) {
      const k = parts[i].slice(0, eq).trim().toUpperCase();
      let v = parts[i].slice(eq + 1).trim();
      if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
        v = v.slice(1, -1);
      }
      params[k] = v;
    }
  }
  return { name, params, value };
}

function zoneOk(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function wallToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  tz: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset = (ms: number) => {
    const f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const g = (k: string) => Number(f.find((x) => x.type === k)?.value ?? 0);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ms;
  };
  let ms = guess - offset(guess);
  ms = guess - offset(ms);
  return ms;
}

function parseIcsDate(
  prop: ParsedProp | undefined,
  fallbackTz = 'UTC',
): { allDay: boolean; iso: string; ms: number } | null {
  if (!prop) return null;
  const v = prop.value.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dateOnly || prop.params.VALUE?.toUpperCase() === 'DATE') {
    const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v);
    if (!m) return null;
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return { allDay: true, iso, ms: Date.parse(`${iso}T00:00:00Z`) };
  }
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(v);
  if (!dt) return null;
  const [, y, mo, d, h, mi, s, z] = dt;
  const year = Number(y), month = Number(mo), day = Number(d);
  const hour = Number(h), minute = Number(mi), second = Number(s);
  if (z) {
    const ms = Date.UTC(year, month - 1, day, hour, minute, second);
    return { allDay: false, iso: new Date(ms).toISOString(), ms };
  }
  const tz = prop.params.TZID && zoneOk(prop.params.TZID) ? prop.params.TZID : (zoneOk(fallbackTz) ? fallbackTz : 'UTC');
  const ms = wallToUtcMs(year, month - 1, day, hour, minute, second, tz);
  return { allDay: false, iso: new Date(ms).toISOString(), ms };
}

function parsePersonProp(prop: ParsedProp): Person | null {
  const email = prop.value.replace(/^mailto:/i, '').trim().toLowerCase();
  const cn = prop.params.CN ? unescapeIcsText(prop.params.CN).trim() : '';
  return normalizePerson(email, cn);
}

function nextDay(d: string): string {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}

const JOIN_URL_RE =
  /https:\/\/(?:teams\.microsoft\.com\/l\/meetup-join\/[^\s<>"]+|meet\.google\.com\/[a-z-]+|[\w.-]*zoom\.us\/j\/[^\s<>"]+|[\w.-]+\.webex\.com\/[^\s<>"]+)/i;

export function parseIcs(
  text: string,
  from?: Date,
  to?: Date,
  userTz = 'UTC',
): Ev[] {
  if (!/BEGIN:VCALENDAR/i.test(text) && !/BEGIN:VEVENT/i.test(text)) {
    throw new Error('The calendar file could not be read (it is not valid iCal).');
  }

  const lines = unfoldLines(text);
  const events: Ev[] = [];
  let inEvent = false;
  let props: ParsedProp[] = [];

  const flushEvent = () => {
    if (!props.length) return;
    const first = (name: string) => props.find((p) => p.name === name);
    const all = (name: string) => props.filter((p) => p.name === name);

    const status = String(first('STATUS')?.value ?? '').trim().toUpperCase();
    if (status === 'CANCELLED') return;

    const startProp = first('DTSTART');
    const start = parseIcsDate(startProp, userTz);
    if (!start) return;

    const endProp = first('DTEND');
    const endParsed = parseIcsDate(endProp, userTz);
    const endIso = start.allDay
      ? (endParsed && endParsed.iso > start.iso ? endParsed.iso : nextDay(start.iso))
      : (endParsed && endParsed.ms > start.ms
          ? endParsed.iso
          : new Date(start.ms + 3600_000).toISOString());
    const endMs = start.allDay ? Date.parse(`${endIso}T00:00:00Z`) : Date.parse(endIso);

    if (from && endMs < from.getTime()) return;
    if (to && start.ms > to.getTime()) return;

    const uid = String(first('UID')?.value ?? '').trim() || `ics-${events.length + 1}`;
    const title = unescapeIcsText(first('SUMMARY')?.value ?? '').trim() || '(no title)';
    const notes = unescapeIcsText(first('DESCRIPTION')?.value ?? '').trim();
    const location = unescapeIcsText(first('LOCATION')?.value ?? '').trim();

    const orgProp = first('ORGANIZER');
    const organizer = orgProp ? parsePersonProp(orgProp) : null;

    const attendees: Person[] = [];
    for (const att of all('ATTENDEE')) {
      const cutype = String(att.params.CUTYPE ?? '').trim().toUpperCase();
      if (cutype === 'ROOM' || cutype === 'RESOURCE') continue;
      const p = parsePersonProp(att);
      if (p) attendees.push(p);
    }

    const teamsUrl = first('X-MICROSOFT-SKYPETEAMSMEETINGURL')?.value?.trim();
    const explicitUrl = first('URL')?.value?.trim();
    const joinMatch =
      teamsUrl ||
      (explicitUrl && JOIN_URL_RE.test(explicitUrl) ? explicitUrl : undefined) ||
      notes.match(JOIN_URL_RE)?.[0] ||
      location.match(JOIN_URL_RE)?.[0] ||
      undefined;

    events.push({
      id: `${uid}|${start.iso}`.slice(0, 250),
      title: title.slice(0, 500),
      notes,
      allDay: start.allDay,
      start: start.iso,
      end: endIso,
      updated: String(first('LAST-MODIFIED')?.value ?? ''),
      skip: false,
      key: uid,
      organizer,
      attendees,
      join: joinMatch,
    });
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const upper = trimmed.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      props = [];
      continue;
    }
    if (upper === 'END:VEVENT') {
      if (inEvent) flushEvent();
      inEvent = false;
      props = [];
      continue;
    }
    if (!inEvent) continue;
    const parsed = parsePropertyLine(trimmed);
    if (parsed) props.push(parsed);
  }

  return events;
}
