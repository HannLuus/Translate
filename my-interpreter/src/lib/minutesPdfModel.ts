import type { ActionItem, MeetingMinutesResult } from '../types';
import { getActionItemRows } from './meetingFormat';
import { parseRecordBlocks, type RecordBlock } from './minutesText';

export type MinutesPdfPerson = {
  name: string;
  position?: string | null;
  joinedAt?: string | null;
  leftAt?: string | null;
};

export type MinutesPdfAttendeeRow = {
  name: string;
  position: string;
  joined: string;
  left: string;
};

export type MinutesPdfActionRow = {
  no: number;
  action: string;
  owner: string;
  due: string;
};

export type MinutesPdfModel = {
  heading: string;
  title: string;
  dateTimeLabel: string;
  durationLabel: string;
  attendees: MinutesPdfAttendeeRow[];
  attendanceNote: string;
  summaryParagraphs: string[];
  decisions: string[];
  actionItems: MinutesPdfActionRow[];
  openQuestions: string[];
  keyPoints: string[];
  record: RecordBlock[];
  fileName: string;
  meetingDate: string;
};

export type MinutesPdfInput = {
  minutes: MeetingMinutesResult;
  title?: string | null;
  startedAt?: string | Date | null;
  durationSeconds?: number | null;
  people?: MinutesPdfPerson[] | null;
  attendanceBlock?: string | null;
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function stripMarkdownSymbols(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*[-*+]\s+/, '')
        .replace(/^\s*\d+\.\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/__(.+?)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/##+/g, ''),
    )
    .join('\n')
    .replace(/##/g, '')
    .trim();
}

function cleanLine(text: string | null | undefined): string {
  return stripMarkdownSymbols(String(text ?? '')).replace(/\s+/g, ' ').trim();
}

function splitParagraphs(text: string): string[] {
  const cleaned = stripMarkdownSymbols(text);
  if (!cleaned) return [];
  return cleaned
    .split(/\n{2,}/)
    .map((part) => part.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function asDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatMeetingDateIso(value: string | Date | null | undefined): string {
  const date = asDate(value) ?? new Date();
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMeetingDateTime(value: string | Date | null | undefined): string {
  const date = asDate(value);
  if (!date) return '';
  const day = date.getDate();
  const month = MONTHS[date.getMonth()];
  const year = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}, ${hh}:${mm}`;
}

export function formatDurationLabel(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total <= 0) return '';
  if (total < 60) return `${total} seconds`;
  const hours = Math.floor(total / 3600);
  const mins = Math.round((total % 3600) / 60);
  if (hours > 0 && mins > 0) return `${hours} hour${hours === 1 ? '' : 's'} ${mins} min`;
  if (hours > 0) return `${hours} hour${hours === 1 ? '' : 's'}`;
  return `${mins} min`;
}

function formatClock(value: string | null | undefined): string {
  const date = asDate(value);
  if (!date) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function cleanMinutesFileTitle(title: string | null | undefined): string {
  const raw = (title ?? '').trim() || 'Meeting';
  const ascii = raw
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .replace(/_/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return ascii || 'Meeting';
}

export function minutesPdfFileName(
  title: string | null | undefined,
  startedAt: string | Date | null | undefined,
): string {
  return `Meeting-minutes-${cleanMinutesFileTitle(title)}-${formatMeetingDateIso(startedAt)}.pdf`;
}

function parsePresentFromBlock(block: string): MinutesPdfAttendeeRow[] {
  const presentMatch = block.match(/Present:\s*([^·]+)/i);
  if (!presentMatch) return [];
  return presentMatch[1]
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const named = part.match(/^(.*?)\s*\((.+)\)\s*$/);
      return {
        name: cleanLine(named ? named[1] : part),
        position: named ? cleanLine(named[2]) : '',
        joined: '',
        left: '',
      };
    })
    .filter((row) => row.name);
}

export function buildAttendeeRows(
  people: MinutesPdfPerson[] | null | undefined,
  attendanceBlock: string | null | undefined,
): { attendees: MinutesPdfAttendeeRow[]; attendanceNote: string } {
  const fromPeople = (people ?? [])
    .map((person) => ({
      name: cleanLine(person.name),
      position: cleanLine(person.position),
      joined: formatClock(person.joinedAt),
      left: formatClock(person.leftAt),
    }))
    .filter((row) => row.name);

  if (fromPeople.length > 0) {
    return { attendees: fromPeople, attendanceNote: '' };
  }

  const block = cleanLine(attendanceBlock);
  if (!block) return { attendees: [], attendanceNote: '' };
  const parsed = parsePresentFromBlock(block);
  if (parsed.length > 0) return { attendees: parsed, attendanceNote: block };
  return {
    attendees: [{ name: block, position: '', joined: '', left: '' }],
    attendanceNote: '',
  };
}

function actionRows(minutes: MeetingMinutesResult): MinutesPdfActionRow[] {
  return getActionItemRows(minutes).map((item: ActionItem, index: number) => ({
    no: index + 1,
    action: cleanLine(item.task),
    owner: cleanLine(item.owner),
    due: cleanLine(item.due),
  })).filter((row) => row.action);
}

export function buildMinutesPdfModel(input: MinutesPdfInput): MinutesPdfModel {
  const minutes = input.minutes;
  const title = (input.title ?? '').trim() || 'Meeting';
  const startedAt = input.startedAt ?? null;
  const { attendees, attendanceNote } = buildAttendeeRows(
    input.people,
    input.attendanceBlock ?? minutes.attendanceBlock,
  );

  const summarySource = minutes.executiveSummary || minutes.summary || '';
  let recordSource = (minutes.chronologicalRecord || minutes.cleanedTranscript || '').trim();
  // The attendance line is already the "Present" table.
  const presentLine = (minutes.attendanceBlock ?? input.attendanceBlock ?? '').trim();
  if (attendees.length > 0 && presentLine) recordSource = recordSource.replace(presentLine, '').trim();

  return {
    heading: 'Meeting minutes',
    title: cleanLine(title) || 'Meeting',
    dateTimeLabel: formatMeetingDateTime(startedAt),
    durationLabel: formatDurationLabel(input.durationSeconds),
    attendees,
    attendanceNote: attendees.length === 0 ? attendanceNote : '',
    summaryParagraphs: splitParagraphs(summarySource),
    decisions: (minutes.decisions ?? []).map(cleanLine).filter(Boolean),
    actionItems: actionRows(minutes),
    openQuestions: (minutes.openQuestions ?? []).map(cleanLine).filter(Boolean),
    keyPoints: (minutes.keyPoints ?? []).map(cleanLine).filter(Boolean),
    record: parseRecordBlocks(recordSource),
    fileName: minutesPdfFileName(title, startedAt),
    meetingDate: formatMeetingDateIso(startedAt),
  };
}
