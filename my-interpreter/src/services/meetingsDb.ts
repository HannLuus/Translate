import type { MeetingMinutesResult, SelectedPersonSnapshot, TranslationSegment } from '../types';
import { supabase } from '../lib/supabase';
import type { SavedSegmentRow } from '../lib/meetingFormat';
import type { MeetingSession } from '../lib/meetingSessions';

export type SavedMeetingRow = {
  id: string;
  title: string;
  capture_mode: string | null;
  segments: SavedSegmentRow[];
  minutes: MeetingMinutesResult | null;
  recording_seconds_used: number;
  created_at: string;
  updated_at: string;
  people_snapshot?: {
    ids: string[];
    people: SelectedPersonSnapshot[];
    attendanceBlock?: string;
  } | null;
  sessions?: MeetingSession[] | null;
};

export type PeopleSnapshot = {
  ids: string[];
  people: SelectedPersonSnapshot[];
  attendanceBlock?: string;
};

const SELECT_FULL =
  'id,title,capture_mode,segments,minutes,recording_seconds_used,created_at,updated_at,people_snapshot,sessions';
const SELECT_PEOPLE =
  'id,title,capture_mode,segments,minutes,recording_seconds_used,created_at,updated_at,people_snapshot';
const SELECT_BASE =
  'id,title,capture_mode,segments,minutes,recording_seconds_used,created_at,updated_at';

function segmentsToRows(segments: TranslationSegment[]): SavedSegmentRow[] {
  return segments
    .filter((s) => s.text?.trim() || s.burmeseText?.trim())
    .map((s) => ({
      segmentIndex: s.segmentIndex ?? s.id,
      english: s.text?.trim() ?? '',
      burmese: s.burmeseText?.trim() || undefined,
      ...(s.speaker ? { speaker: s.speaker } : {}),
    }));
}

function isMissingColumn(error: { message?: string } | null, column: string): boolean {
  const msg = error?.message ?? '';
  return new RegExp(column, 'i').test(msg);
}

export async function createSavedMeeting(
  title: string,
  captureMode: string,
  peopleSnapshot?: PeopleSnapshot,
  sessions?: MeetingSession[],
): Promise<string> {
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error('Not signed in');
  const row: Record<string, unknown> = {
    user_id: user.user.id,
    title,
    capture_mode: captureMode,
    segments: [],
  };
  if (peopleSnapshot) row.people_snapshot = peopleSnapshot;
  if (sessions) row.sessions = sessions;
  const first = await supabase.from('saved_meetings').insert(row).select('id').single();
  if (!first.error) return first.data.id as string;
  if (sessions && isMissingColumn(first.error, 'sessions')) {
    delete row.sessions;
    const retrySessions = await supabase.from('saved_meetings').insert(row).select('id').single();
    if (!retrySessions.error) return retrySessions.data.id as string;
    if (peopleSnapshot) {
      delete row.people_snapshot;
      const retry = await supabase.from('saved_meetings').insert(row).select('id').single();
      if (retry.error) throw retry.error;
      return retry.data.id as string;
    }
    throw retrySessions.error;
  }
  if (peopleSnapshot) {
    const retry = await supabase
      .from('saved_meetings')
      .insert({
        user_id: user.user.id,
        title,
        capture_mode: captureMode,
        segments: [],
      })
      .select('id')
      .single();
    if (retry.error) throw retry.error;
    return retry.data.id as string;
  }
  throw first.error;
}

export async function updateSavedMeeting(
  id: string,
  patch: {
    segments?: TranslationSegment[];
    /** Saved lines as they are (used when only the names change). */
    segmentRows?: SavedSegmentRow[];
    minutes?: MeetingMinutesResult | null;
    recording_seconds_used?: number;
    title?: string;
    people_snapshot?: PeopleSnapshot | null;
    sessions?: MeetingSession[] | null;
  },
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (patch.segments) body.segments = segmentsToRows(patch.segments);
  if (patch.segmentRows) body.segments = patch.segmentRows;
  if (patch.minutes !== undefined) body.minutes = patch.minutes;
  if (patch.recording_seconds_used !== undefined) body.recording_seconds_used = patch.recording_seconds_used;
  if (patch.title) body.title = patch.title;
  if (patch.people_snapshot !== undefined) body.people_snapshot = patch.people_snapshot;
  if (patch.sessions !== undefined) body.sessions = patch.sessions;
  const { error } = await supabase.from('saved_meetings').update(body).eq('id', id);
  if (!error) return;
  if (patch.sessions !== undefined && isMissingColumn(error, 'sessions')) {
    delete body.sessions;
    const retrySessions = await supabase.from('saved_meetings').update(body).eq('id', id);
    if (!retrySessions.error) return;
    if (patch.people_snapshot !== undefined) {
      delete body.people_snapshot;
      const retry = await supabase.from('saved_meetings').update(body).eq('id', id);
      if (retry.error) throw retry.error;
      return;
    }
    throw retrySessions.error;
  }
  if (patch.people_snapshot !== undefined) {
    delete body.people_snapshot;
    const retry = await supabase.from('saved_meetings').update(body).eq('id', id);
    if (retry.error) throw retry.error;
    return;
  }
  throw error;
}

async function selectMeetings(orderCol: 'created_at' | 'updated_at'): Promise<SavedMeetingRow[]> {
  const first = await supabase.from('saved_meetings').select(SELECT_FULL).order(orderCol, { ascending: false });
  if (!first.error) return (first.data ?? []) as SavedMeetingRow[];
  const second = isMissingColumn(first.error, 'sessions')
    ? await supabase.from('saved_meetings').select(SELECT_PEOPLE).order(orderCol, { ascending: false })
    : first;
  const fallback = second.error
    ? await supabase.from('saved_meetings').select(SELECT_BASE).order(orderCol, { ascending: false })
    : second;
  if (fallback.error) throw fallback.error;
  return (fallback.data ?? []) as SavedMeetingRow[];
}

export async function listSavedMeetings(): Promise<SavedMeetingRow[]> {
  const rows = await selectMeetings('created_at');
  return rows.filter(
    (m) => (m.segments?.length ?? 0) > 0 || m.minutes != null || (m.recording_seconds_used ?? 0) > 0,
  );
}

export async function getSavedMeeting(id: string): Promise<SavedMeetingRow | null> {
  const first = await supabase.from('saved_meetings').select(SELECT_FULL).eq('id', id).maybeSingle();
  if (!first.error) return (first.data as SavedMeetingRow | null) ?? null;
  const second = isMissingColumn(first.error, 'sessions')
    ? await supabase.from('saved_meetings').select(SELECT_PEOPLE).eq('id', id).maybeSingle()
    : first;
  const fallback = second.error
    ? await supabase.from('saved_meetings').select(SELECT_BASE).eq('id', id).maybeSingle()
    : second;
  if (fallback.error) throw fallback.error;
  return (fallback.data as SavedMeetingRow | null) ?? null;
}

export async function getLatestSavedMeeting(): Promise<SavedMeetingRow | null> {
  const rows = await selectMeetings('updated_at');
  const usable = rows.filter(
    (m) => (m.segments?.length ?? 0) > 0 || m.minutes != null || (m.recording_seconds_used ?? 0) > 0,
  );
  return usable[0] ?? null;
}

export async function searchSavedMeetings(query: string): Promise<SavedMeetingRow[]> {
  const trimmed = query.trim();
  if (!trimmed) return listSavedMeetings();
  const { data, error } = await supabase.rpc('search_saved_meetings', { q: trimmed });
  if (error) throw error;
  return (data ?? []) as SavedMeetingRow[];
}

export async function deleteSavedMeeting(id: string): Promise<void> {
  const { error } = await supabase.from('saved_meetings').delete().eq('id', id);
  if (error) throw error;
}
