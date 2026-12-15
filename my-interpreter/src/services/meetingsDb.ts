import type { MeetingMinutesResult, TranslationSegment } from '../types';
import { supabase } from '../lib/supabase';
import type { SavedSegmentRow } from '../lib/meetingFormat';

export type SavedMeetingRow = {
  id: string;
  title: string;
  capture_mode: string | null;
  segments: SavedSegmentRow[];
  minutes: MeetingMinutesResult | null;
  recording_seconds_used: number;
  created_at: string;
  updated_at: string;
};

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

export async function createSavedMeeting(title: string, captureMode: string): Promise<string> {
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error('Not signed in');
  const { data, error } = await supabase
    .from('saved_meetings')
    .insert({
      user_id: user.user.id,
      title,
      capture_mode: captureMode,
      segments: [],
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}

export async function updateSavedMeeting(
  id: string,
  patch: {
    segments?: TranslationSegment[];
    minutes?: MeetingMinutesResult | null;
    recording_seconds_used?: number;
    title?: string;
  },
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (patch.segments) body.segments = segmentsToRows(patch.segments);
  if (patch.minutes !== undefined) body.minutes = patch.minutes;
  if (patch.recording_seconds_used !== undefined) body.recording_seconds_used = patch.recording_seconds_used;
  if (patch.title) body.title = patch.title;
  const { error } = await supabase.from('saved_meetings').update(body).eq('id', id);
  if (error) throw error;
}

export async function listSavedMeetings(): Promise<SavedMeetingRow[]> {
  const { data, error } = await supabase
    .from('saved_meetings')
    .select('id,title,capture_mode,segments,minutes,recording_seconds_used,created_at,updated_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as SavedMeetingRow[]).filter(
    (m) => (m.segments?.length ?? 0) > 0 || m.minutes != null || (m.recording_seconds_used ?? 0) > 0,
  );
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