import { PasswordInput } from './PasswordInput';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BRAND_BY, BRAND_NAME } from '../brand';
import { LanguageSwitch, useI18n } from '../i18n';
import { DATA_AGREEMENT_TEXT } from '../lib/bookingConstants';
import { formatUserError } from '../lib/errorMessages';
import { savePendingSignupPrefs, supabase } from '../lib/supabase';
import { setupProfile } from '../services/productApi';

type Mode = 'login' | 'signup' | 'forgot' | 'confirm_pending';
const RESEND_COOLDOWN_SECONDS = 60;

export interface AuthScreenProps {
  initialMode?: 'login' | 'signup';
  onNavigate?: (path: string) => void;
}

export function AuthScreen({ initialMode = 'login', onNavigate }: AuthScreenProps = {}) {
  const { lang, t } = useI18n();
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
      setMessage(t('authResentMsg'));
    } catch (e) {
      setMessage(formatUserError(e, 'general', lang));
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
        setMessage(t('authResetSentMsg'));
        return;
      }
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setMessage(t('authConfirmFirstMsg'));
            setMode('confirm_pending');
            return;
          }
          throw error;
        }
        return;
      }
      if (!agreed) {
        setMessage(t('authAgreeRequiredMsg'));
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
      setMessage(t('authAccountCreatedMsg'));
    } catch (e) {
      setMessage(formatUserError(e, 'general', lang));
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'confirm_pending') {
    return (
      <div className="auth-screen">
        <motion.div className="auth-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <div className="auth-card__top-row">
            <LanguageSwitch />
          </div>
          <h1 className="auth-card__title">{t('authCheckEmailTitle')}</h1>
          <p className="auth-card__subtitle">
            {t('authCheckEmailBody', { email: email.trim() })}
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
            {cooldownSeconds > 0
              ? t('authResendCountdown', { seconds: cooldownSeconds })
              : t('authResendEmail')}
          </motion.button>
          <p className="auth-switch">
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setMessage(null);
              }}
            >
              {t('authWrongEmail')}
            </button>
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="auth-screen">
      <motion.div className="auth-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="auth-card__top-row">
          {onNavigate ? (
            <a
              href="/"
              className="auth-forgot"
              style={{ display: 'inline-block', margin: 0 }}
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
            >
              {t('authBackTo', { brand: BRAND_NAME })}
            </a>
          ) : (
            <span />
          )}
          <LanguageSwitch />
        </div>
        <h1 className="auth-card__title">{BRAND_NAME}</h1>
        <p className="auth-card__subtitle">
          {t('authSubtitle', { by: BRAND_BY })}
        </p>
        <ul className="auth-card__highlights">
          <li><strong>{t('authHighlight1Strong')}</strong> {t('authHighlight1Text')}</li>
          <li><strong>{t('authHighlight2Strong')}</strong> {t('authHighlight2Text')}</li>
          <li><strong>{t('authHighlight3Strong')}</strong> {t('authHighlight3Text')}</li>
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
            <span>{t('authEmail')}</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          {mode !== 'forgot' && (
            <label className="auth-field">
              <span>{t('authPassword')}</span>
              <PasswordInput
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}

          {mode === 'signup' && (
            <>
              <fieldset className="auth-region">
                <legend>{t('authRegionLabel')}</legend>
                <label>
                  <input
                    type="radio"
                    name="region"
                    checked={region === 'myanmar'}
                    onChange={() => setRegion('myanmar')}
                  />
                  {t('authRegionMyanmar')}
                </label>
                <label>
                  <input
                    type="radio"
                    name="region"
                    checked={region === 'international'}
                    onChange={() => setRegion('international')}
                  />
                  {t('authRegionIntl')}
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
              ? t('loading')
              : mode === 'login'
                ? t('authSignIn')
                : mode === 'signup'
                  ? t('authCreateAccount')
                  : t('authSendReset')}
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
          {mode === 'forgot' ? t('back') : t('authForgotPassword')}
        </a>

        <p className="auth-switch">
          {mode === 'signup' ? (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                onNavigate?.('/login');
              }}
            >
              {t('authHaveAccount')}
            </button>
          ) : mode === 'login' ? (
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                onNavigate?.('/signup');
              }}
            >
              {t('authNeedAccount')}
            </button>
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
              {t('footerTerms')}
            </a>
            {' · '}
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/privacy');
              }}
            >
              {t('footerPrivacy')}
            </a>
            {' · '}
            <a
              href="/refund"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/refund');
              }}
            >
              {t('footerRefunds')}
            </a>
          </p>
        )}
      </motion.div>
    </div>
  );
}