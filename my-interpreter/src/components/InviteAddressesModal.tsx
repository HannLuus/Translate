import { useEffect, useState } from 'react';
import { Mail, Plus, X } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  addInboxAddress,
  listInboxAddresses,
  removeInboxAddress,
  type InboxAddressItem,
} from '../services/inviteInboxApi';

export interface InviteAddressesModalProps {
  onClose: () => void;
}

export function InviteAddressesModal({ onClose }: InviteAddressesModalProps) {
  const { t } = useI18n();
  const [primaryEmail, setPrimaryEmail] = useState('');
  const [addresses, setAddresses] = useState<InboxAddressItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [newEmail, setNewEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const res = await listInboxAddresses();
      setPrimaryEmail(res.primaryEmail);
      setAddresses(res.addresses);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newEmail.trim();
    if (!trimmed) return;
    setSending(true);
    setError(null);
    setMessage(null);
    try {
      const res = await addInboxAddress(trimmed);
      setMessage(t('inviteAddrSent').replace('{email}', res.email));
      setNewEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  async function handleRemove(id: string) {
    setError(null);
    try {
      await removeInboxAddress(id);
      setAddresses((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div
      className="app__modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="booking-panel invite-addr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-addr-title"
      >
        <div className="booking-panel__header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Mail size={18} aria-hidden />
            <h2 id="invite-addr-title" style={{ margin: 0 }}>
              {t('inviteAddressesTitle')}
            </h2>
          </div>
          <button
            type="button"
            className="booking-panel__close"
            onClick={onClose}
            aria-label={t('close')}
          >
            ×
          </button>
        </div>

        <p className="booking-panel__hint">{t('inviteAddressesHint')}</p>

        {loading ? (
          <p className="booking-panel__hint">{t('loading')}</p>
        ) : (
          <ul className="invite-addr__list">
            {primaryEmail && (
              <li className="invite-addr__item invite-addr__item--primary">
                <span>{primaryEmail}</span>
                <span className="invite-addr__badge">{t('inviteAddrPrimary')}</span>
              </li>
            )}
            {addresses.map((addr) => (
              <li key={addr.id} className="invite-addr__item">
                <span>{addr.email}</span>
                <button
                  type="button"
                  className="app__glossary-btn app__glossary-btn--cancel"
                  onClick={() => void handleRemove(addr.id)}
                  aria-label={`${t('inviteAddrRemove')} ${addr.email}`}
                >
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="invite-addr__form" onSubmit={(e) => void handleAdd(e)}>
          <input
            type="email"
            className="app__glossary-input"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder={t('inviteAddrPlaceholder')}
            required
          />
          <button
            type="submit"
            className="app__btn app__btn--start app__btn--compact"
            disabled={sending || !newEmail.trim()}
          >
            <Plus size={15} aria-hidden />
            <span>{sending ? t('inviteAddrSending') : t('inviteAddrAddBtn')}</span>
          </button>
        </form>

        {message && (
          <p className="cal-import__banner" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="cal-import__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
