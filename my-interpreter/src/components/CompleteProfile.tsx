import { useState } from 'react';
import { DATA_AGREEMENT_TEXT } from '../lib/bookingConstants';
import { clearPendingSignupPrefs, readPendingSignupPrefs } from '../lib/supabase';
import { setupProfile } from '../services/productApi';
import { useAuth } from '../context/AuthContext';

export function CompleteProfile() {
  const { user, refreshProfile, refreshBalance } = useAuth();
  const pendingPrefs = readPendingSignupPrefs(user?.email);
  const [region, setRegion] = useState<'myanmar' | 'international'>(pendingPrefs?.region ?? 'myanmar');
  const [agreed, setAgreed] = useState(pendingPrefs?.agreed ?? false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!agreed) {
      setMessage('Please accept the data agreement.');
      return;
    }
    setBusy(true);
    try {
      await setupProfile(region);
      clearPendingSignupPrefs();
      await refreshProfile();
      await refreshBalance();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-card">
      <h2>Finish setting up your account</h2>
      <fieldset className="auth-region">
        <legend>Where you pay from</legend>
        <label>
          <input type="radio" checked={region === 'myanmar'} onChange={() => setRegion('myanmar')} />
          Myanmar (KBZPay / WavePay)
        </label>
        <label>
          <input type="radio" checked={region === 'international'} onChange={() => setRegion('international')} />
          Outside Myanmar (card)
        </label>
      </fieldset>
      <label className="auth-agreement">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{DATA_AGREEMENT_TEXT}</span>
      </label>
      {message && <p className="auth-message">{message}</p>}
      <button type="button" className="app__btn app__btn--start auth-card__submit" disabled={busy} onClick={() => void submit()}>
        Continue
      </button>
      </div>
    </div>
  );
}