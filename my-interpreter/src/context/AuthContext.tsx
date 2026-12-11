import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { fetchProfile, getRecordingBalanceSeconds, type UserProfile } from '../lib/supabase';
import { supabase } from '../lib/supabase';

type AuthState = {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  balanceSeconds: number | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  refreshBalance: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [balanceSeconds, setBalanceSeconds] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    const uid = session?.user?.id;
    if (!uid) {
      setProfile(null);
      return;
    }
    try {
      setProfile(await fetchProfile(uid));
    } catch {
      setProfile(null);
    }
  }, [session?.user?.id]);

  const refreshBalance = useCallback(async () => {
    if (!session?.user?.id) {
      setBalanceSeconds(null);
      return;
    }
    if (profile?.is_owner) {
      setBalanceSeconds(null);
      return;
    }
    try {
      setBalanceSeconds(await getRecordingBalanceSeconds());
    } catch {
      setBalanceSeconds(0);
    }
  }, [session?.user?.id, profile?.is_owner]);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) {
        setSession(data.session);
        setLoading(false);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    void refreshBalance();
  }, [refreshBalance]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setBalanceSeconds(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      balanceSeconds,
      loading,
      refreshProfile,
      refreshBalance,
      signOut,
    }),
    [session, profile, balanceSeconds, loading, refreshProfile, refreshBalance, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}