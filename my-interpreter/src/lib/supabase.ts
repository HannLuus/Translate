import { createClient, type Session } from '@supabase/supabase-js';

const url = import.meta.env?.VITE_SUPABASE_URL?.replace(/\/+$/, '') || 'https://translate.lucas-dev-server.tech';
const anonKey =
  import.meta.env?.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';

/**
 * A password-reset link signs the user in. Remember that it was a reset link
 * BEFORE the client strips the URL, so the app can demand a new password
 * instead of walking straight in. Cleared only when a new password is saved
 * or the user signs out.
 */
export const RECOVERY_FLAG = 'pw-recovery-pending';
if (typeof window !== 'undefined' && /(^|[#&?])type=recovery(&|$)/.test(window.location.hash + window.location.search)) {
  try { window.localStorage.setItem(RECOVERY_FLAG, '1'); } catch { /* storage blocked */ }
}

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

export async function hasActiveTrialGrant(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('hour_grants')
    .select('payment_method')
    .eq('user_id', userId)
    .eq('status', 'active')
    .gt('seconds_remaining', 0)
    .gt('expires_at', new Date().toISOString());
  if (error || !data || data.length === 0) return false;
  return data.every((row) => row.payment_method === 'trial');
}

const PENDING_SIGNUP_PREFS_KEY = 'pending-signup-prefs';

export type PendingSignupPrefs = {
  email: string;
  region: 'myanmar' | 'international';
  agreed: boolean;
};

export function savePendingSignupPrefs(prefs: PendingSignupPrefs): void {
  try {
    window.localStorage.setItem(PENDING_SIGNUP_PREFS_KEY, JSON.stringify(prefs));
  } catch { /* storage blocked */ }
}

export function readPendingSignupPrefs(email: string | undefined): PendingSignupPrefs | null {
  if (!email) return null;
  try {
    const raw = window.localStorage.getItem(PENDING_SIGNUP_PREFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingSignupPrefs>;
    if (parsed.email?.trim().toLowerCase() !== email.trim().toLowerCase()) return null;
    if (parsed.region !== 'myanmar' && parsed.region !== 'international') return null;
    return {
      email: parsed.email,
      region: parsed.region,
      agreed: Boolean(parsed.agreed),
    };
  } catch {
    return null;
  }
}

export function clearPendingSignupPrefs(): void {
  try {
    window.localStorage.removeItem(PENDING_SIGNUP_PREFS_KEY);
  } catch { /* storage blocked */ }
}

export function getAccessToken(session: Session | null): string | null {
  return session?.access_token ?? null;
}

export async function getValidAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return getAccessToken(data.session);
}