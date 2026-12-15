import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BRAND_BY, BRAND_NAME } from '../brand';
import { DATA_AGREEMENT_TEXT } from '../lib/bookingConstants';
import { savePendingSignupPrefs, supabase } from '../lib/supabase';
import { setupProfile } from '../services/productApi';

type Mode = 'login' | 'signup' | 'forgot' | 'confirm_pending';
const RESEND_COOLDOWN_SECONDS = 60;

export interface AuthScreenProps {
  initialMode?: 'login' | 'signup';
  onNavigate?: (path: string) => void;
}

export function AuthScreen({ initialMode = 'login', onNavigate }: AuthScreenProps = {}) {
  const [mode, setMode] = useState<Mode>(initialMode);

  useEffect(() => {
    setMode((prev) => (prev === 'forgot' || prev === 'confirm_pending' ? prev : initialMode));
  }, [initialMode]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [region, setRegion] = useState<'myanmar' | 'international'>('myanmar');
  const [agreed, setAgreed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const resendConfirmation = async () => {
    if (busy || cooldownSeconds > 0 || !email.trim()) return;
    setMessage(null);
    setBusy(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: {
          emailRedirectTo: `${window.location.origin}/`,
        },
      });
      if (error) throw error;
      setCooldownSeconds(RESEND_COOLDOWN_SECONDS);
      setMessage('Confirmation email sent again.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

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
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setMessage('Please confirm your email before signing in.');
            setMode('confirm_pending');
            return;
          }
          throw error;
        }
        return;
      }
      if (!agreed) {
        setMessage('Please accept the data agreement to create an account.');
        return;
      }
      savePendingSignupPrefs({ email: email.trim(), region, agreed });
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/`,
        },
      });
      if (error) throw error;
      if (!data.session) {
        setMode('confirm_pending');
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

  if (mode === 'confirm_pending') {
    return (
      <div className="auth-screen">
        <motion.div className="auth-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="auth-card__title">Check your email</h1>
          <p className="auth-card__subtitle">
            We sent a link to <strong>{email.trim()}</strong>. Open it on this device to finish.
          </p>
          {message && (
            <p className="auth-message" role="status">
              {message}
            </p>
          )}
          <motion.button
            type="button"
            className="app__btn app__btn--start auth-card__submit"
            disabled={busy || cooldownSeconds > 0}
            onClick={() => void resendConfirmation()}
            whileTap={{ scale: 0.98 }}
          >
            {cooldownSeconds > 0 ? `Resend email (${cooldownSeconds}s)` : 'Resend email'}
          </motion.button>
          <p className="auth-switch">
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setMessage(null);
              }}
            >
              Wrong email? Go back
            </button>
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="auth-screen">
      <motion.div className="auth-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        {onNavigate && (
          <a
            href="/"
            className="auth-forgot"
            style={{ display: 'inline-block', marginBottom: '0.75rem', marginTop: 0 }}
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
          >
            ← Back to {BRAND_NAME}
          </a>
        )}
        <h1 className="auth-card__title">{BRAND_NAME}</h1>
        <p className="auth-card__subtitle">
          {BRAND_BY} · Understand Burmese meetings in real time, reply in natural Burmese, and save AI meeting minutes.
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
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  onNavigate?.('/login');
                }}
              >
                Sign in
              </button>
            </>
          ) : mode === 'login' ? (
            <>
              New here?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  onNavigate?.('/signup');
                }}
              >
                Create account
              </button>
            </>
          ) : null}
        </p>
        {onNavigate && (
          <p className="auth-switch" style={{ marginTop: '0.75rem', fontSize: '0.8rem' }}>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/terms');
              }}
            >
              Terms
            </a>
            {' · '}
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/privacy');
              }}
            >
              Privacy
            </a>
            {' · '}
            <a
              href="/refund"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/refund');
              }}
            >
              Refunds
            </a>
          </p>
        )}
      </motion.div>
    </div>
  );
}