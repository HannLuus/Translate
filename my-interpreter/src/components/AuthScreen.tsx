import { useState } from 'react';
import { motion } from 'framer-motion';
import { DATA_AGREEMENT_TEXT } from '../lib/bookingConstants';
import { supabase } from '../lib/supabase';
import { setupProfile } from '../services/productApi';

type Mode = 'login' | 'signup' | 'forgot';

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [region, setRegion] = useState<'myanmar' | 'international'>('myanmar');
  const [agreed, setAgreed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setMessage(null);
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/`,
        });
        if (error) throw error;
        setMessage('If that email is registered, a reset link has been sent.');
        return;
      }
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        return;
      }
      if (!agreed) {
        setMessage('Please accept the data agreement to create an account.');
        return;
      }
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      if (!data.session) {
        setMessage('Check your email to confirm your account, then sign in.');
        setMode('login');
        return;
      }
      await setupProfile(region);
      setMessage('Account created.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <motion.div className="auth-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="auth-card__title">Burmese–English Interpreter</h1>
        <p className="auth-card__subtitle">
          Understand Burmese meetings in real time, reply in natural Burmese, and save AI meeting minutes.
        </p>
        <ul className="auth-card__highlights">
          <li><strong>Live meetings:</strong> Teams, Zoom, or face-to-face via mic</li>
          <li><strong>Two-way reply:</strong> Speak English → plays/shows Burmese</li>
          <li><strong>Saved records:</strong> Full transcripts &amp; structured minutes</li>
        </ul>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && email.trim() && (mode === 'forgot' || password)) {
              void submit();
            }
          }}
        >
          <label className="auth-field">
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          {mode !== 'forgot' && (
            <label className="auth-field">
              <span>Password</span>
              <input
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}

          {mode === 'signup' && (
            <>
              <fieldset className="auth-region">
                <legend>Where you pay from</legend>
                <label>
                  <input
                    type="radio"
                    name="region"
                    checked={region === 'myanmar'}
                    onChange={() => setRegion('myanmar')}
                  />
                  Myanmar (KBZPay / WavePay)
                </label>
                <label>
                  <input
                    type="radio"
                    name="region"
                    checked={region === 'international'}
                    onChange={() => setRegion('international')}
                  />
                  Outside Myanmar (Card / PayPal)
                </label>
              </fieldset>
              <label className="auth-agreement">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span>{DATA_AGREEMENT_TEXT}</span>
              </label>
            </>
          )}

          {message && (
            <p className="auth-message" role="status">
              {message}
            </p>
          )}

          <motion.button
            type="submit"
            className="app__btn app__btn--start auth-card__submit"
            disabled={busy || !email.trim() || (mode !== 'forgot' && !password)}
            whileTap={{ scale: 0.98 }}
          >
            {busy
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Send reset link'}
          </motion.button>
        </form>

        <a
          href="/"
          className="auth-forgot"
          onClick={(e) => {
            e.preventDefault();
            setMode(mode === 'forgot' ? 'login' : 'forgot');
            setMessage(null);
          }}
        >
          {mode === 'forgot' ? 'Back to sign in' : 'Forgot password?'}
        </a>

        <p className="auth-switch">
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <button type="button" onClick={() => setMode('login')}>
                Sign in
              </button>
            </>
          ) : mode === 'login' ? (
            <>
              New here?{' '}
              <button type="button" onClick={() => setMode('signup')}>
                Create account
              </button>
            </>
          ) : null}
        </p>
      </motion.div>
    </div>
  );
}