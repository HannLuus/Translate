import type { TranscriptSection } from '../types';
import {
  buildAttendeeRows, cleanMinutesFileTitle, formatDurationLabel, formatMeetingDateIso, formatMeetingDateTime,
  type MinutesPdfAttendeeRow, type MinutesPdfPerson,
} from './minutesPdfModel';
import { splitLongText } from './minutesText';

export type TranscriptInput = {
  sections: TranscriptSection[];
  title?: string | null;
  startedAt?: string | Date | null;
  durationSeconds?: number | null;
  people?: MinutesPdfPerson[] | null;
  attendanceBlock?: string | null;
};

export type TranscriptModel = {
  title: string;
  meta: string;
  attendees: MinutesPdfAttendeeRow[];
  sections: { heading: string; gist: string; turns: { speaker: string; paragraphs: string[] }[] }[];
  /** Without the extension. */
  fileBase: string;
};

export const TRANSCRIPT_NOTE =
  'Edited transcript: repetition and noise are removed and sentences are completed, in the order people spoke. Please check names and figures before sharing.';

export function buildTranscriptModel(input: TranscriptInput): TranscriptModel {
  const title = (input.title ?? '').trim() || 'Meeting';
  const duration = formatDurationLabel(input.durationSeconds);
  return {
    title,
    meta: [formatMeetingDateTime(input.startedAt), duration ? `Duration ${duration}` : ''].filter(Boolean).join(' · '),
    attendees: buildAttendeeRows(input.people, input.attendanceBlock).attendees,
    sections: input.sections.map((s, i) => ({
      heading: `${i + 1}. ${s.heading.replace(/^\d+[.)]\s*/, '')}`,
      gist: s.gist ?? '',
      turns: s.turns.map((t) => ({ speaker: t.speaker || 'Speaker', paragraphs: splitLongText(t.text) })),
    })),
    fileBase: `Meeting-transcript-${cleanMinutesFileTitle(title)}-${formatMeetingDateIso(input.startedAt)}`,
  };
}
