import { useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';

/** Shown after a password-reset link. The app stays locked until a new password is saved. */
export function SetNewPasswordScreen() {
  const { completeRecovery, signOut, user } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const tooShort = password.length > 0 && password.length < 8;
  const mismatch = confirm.length > 0 && password !== confirm;
  const canSubmit = !busy && password.length >= 8 && password === confirm;

  const submit = async () => {
    setMessage(null);
    setBusy(true);
    try {
      await completeRecovery(password);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <motion.div className="auth-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="auth-card__title">Set a new password</h1>
        <p className="auth-card__subtitle">
          You opened a password reset link{user?.email ? ` for ${user.email}` : ''}. Choose a new password to continue.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) void submit();
          }}
        >
          <label className="auth-field">
            <span>New password</span>
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="auth-field">
            <span>Confirm new password</span>
            <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
          {(tooShort || mismatch || message) && (
            <p className="auth-message" role="status">
              {message ?? (tooShort ? 'At least 8 characters.' : 'The passwords do not match.')}
            </p>
          )}
          <motion.button
            type="submit"
            className="app__btn app__btn--start auth-card__submit"
            disabled={!canSubmit}
            whileTap={{ scale: 0.98 }}
          >
            {busy ? 'Please wait…' : 'Save new password'}
          </motion.button>
        </form>
        <a
          href="/"
          className="auth-forgot"
          onClick={(e) => {
            e.preventDefault();
            void signOut();
          }}
        >
          Cancel and sign out
        </a>
      </motion.div>
    </div>
  );
}
