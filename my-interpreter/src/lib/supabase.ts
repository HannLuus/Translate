import { createClient, type Session } from '@supabase/supabase-js';

const url = import.meta.env?.VITE_SUPABASE_URL?.replace(/\/+$/, '') || 'https://translate.lucas-dev-server.tech';
const anonKey =
  import.meta.env?.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export type UserProfile = {
  id: string;
  payer_region: 'myanmar' | 'international';
  is_owner: boolean;
  agreement_accepted_at: string;
};

export async function fetchProfile(userId: string): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id,payer_region,is_owner,agreement_accepted_at')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as UserProfile | null;
}

export async function getRecordingBalanceSeconds(): Promise<number> {
  const { data, error } = await supabase.rpc('get_recording_seconds_balance');
  if (error) throw error;
  return Number(data ?? 0);
}

export async function consumeRecordingSeconds(seconds: number): Promise<{ ok: boolean; seconds_remaining?: number }> {
  const { data, error } = await supabase.rpc('consume_recording_seconds', { p_seconds: seconds });
  if (error) throw error;
  const row = data as { ok?: boolean; seconds_remaining?: number; owner?: boolean };
  return { ok: row.ok !== false, seconds_remaining: row.seconds_remaining != null ? Number(row.seconds_remaining) : undefined };
}

export function getAccessToken(session: Session | null): string | null {
  return session?.access_token ?? null;
}