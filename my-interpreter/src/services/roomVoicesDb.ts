import { supabase } from '../lib/supabase';
import type { RoomVoicesJob } from '../lib/roomVoices';

export type RoomDevice = { bot_meeting_id: string; participant_id: number; name: string; lines: number };

export async function listRoomDevices(savedMeetingId: string): Promise<RoomDevice[]> {
  const { data, error } = await supabase.rpc('room_voice_devices', { p_saved_meeting: savedMeetingId });
  if (error) throw error;
  return (data ?? []) as RoomDevice[];
}

export async function listRoomVoices(savedMeetingId: string): Promise<RoomVoicesJob[]> {
  const { data, error } = await supabase
    .from('room_voices')
    .select('id,bot_meeting_id,participant_id,device_name,status,detail,result,names')
    .eq('saved_meeting_id', savedMeetingId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as RoomVoicesJob[];
}

export async function requestRoomVoices(device: RoomDevice): Promise<void> {
  const { error } = await supabase.rpc('request_room_voices', {
    p_bot_meeting: device.bot_meeting_id,
    p_participant: device.participant_id,
  });
  if (error) throw error;
}

export async function saveRoomVoiceNames(id: string, names: Record<string, string>): Promise<void> {
  const { error } = await supabase.from('room_voices').update({ names }).eq('id', id);
  if (error) throw error;
}
