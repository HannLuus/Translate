import { useState } from 'react';
import { emailMeetingMinutes } from '../api';
import { useI18n } from '../i18n';
import { formatUserError } from '../lib/errorMessages';

export type AttendeeContact = {
  name: string;
  email: string;
};

type Props = {
  meetingId: string;
  meetingTitle: string;
  userEmail?: string | null;
  attendees: AttendeeContact[];
  onClose: () => void;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function EmailMinutesDialog({
  meetingId,
  meetingTitle,
  userEmail,
  attendees,
  onClose,
}: Props) {
  const { lang, t } = useI18n();

  const knownContacts: Array<{ label: string; email: string; defaultChecked: boolean }> = [];
  const seen = new Set<string>();
  if (userEmail?.trim()) {
    const clean = userEmail.trim();
    seen.add(clean.toLowerCase());
    knownContacts.push({
      label: `${clean} (${t('emailMinutesYou')})`,
      email: clean,
      defaultChecked: true,
    });
  }
  for (const att of attendees) {
    const clean = att.email.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    knownContacts.push({
      label: `${att.name} (${clean})`,
      email: clean,
      defaultChecked: false,
    });
  }

  const [checkedEmails, setCheckedEmails] = useState<string[]>(() =>
    knownContacts.filter((c) => c.defaultChecked).map((c) => c.email),
  );
  const [extraInput, setExtraInput] = useState('');
  const [note, setNote] = useState('');
  const [emailLang, setEmailLang] = useState<'en' | 'en_my'>('en');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState<number | null>(null);

  const toggleEmail = (email: string) => {
    setCheckedEmails((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email],
    );
  };

  const collectRecipients = (): { emails: string[]; invalid: string[] } => {
    const extras = extraInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const invalid = extras.filter((e) => !EMAIL_RE.test(e));
    const merged: string[] = [];
    const dedup = new Set<string>();
    for (const e of [...checkedEmails, ...extras]) {
      const lower = e.toLowerCase();
      if (!dedup.has(lower) && EMAIL_RE.test(e)) {
        dedup.add(lower);
        merged.push(e);
      }
    }
    return { emails: merged, invalid };
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const { emails, invalid } = collectRecipients();
    if (invalid.length > 0) {
      setError(`${t('emailMinutesInvalidEmail')}: ${invalid[0]}`);
      return;
    }
    if (emails.length === 0) {
      setError(t('emailMinutesNoRecipients'));
      return;
    }
    if (emails.length > 20) {
      setError(t('emailMinutesTooMany'));
      return;
    }

    setSending(true);
    try {
      const res = await emailMeetingMinutes({
        meetingId,
        recipients: emails,
        note: note.trim() || undefined,
        language: emailLang,
      });
      setSentCount(res.sentCount);
    } catch (err) {
      setError(formatUserError(err, 'general', lang));
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="app__modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
    >
      <div
        className="email-minutes-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('emailMinutesTitle')}
      >
        <div className="booking-panel__header">
          <div>
            <h2 style={{ margin: 0 }}>{t('emailMinutesTitle')}</h2>
            <p className="booking-panel__hint" style={{ margin: '0.2rem 0 0' }}>
              {meetingTitle}
            </p>
          </div>
          <button
            type="button"
            className="booking-panel__close"
            onClick={onClose}
            aria-label={t('close')}
            disabled={sending}
          >
            ×
          </button>
        </div>

        <p className="email-minutes-modal__desc">{t('emailMinutesDesc')}</p>

        {sentCount !== null ? (
          <div className="email-minutes-modal__done">
            <p className="email-minutes-modal__success">
              {t('emailMinutesSent').replace('{count}', String(sentCount))}
            </p>
            <button type="button" className="app__btn app__btn--primary" onClick={onClose}>
              {t('close')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSend} className="email-minutes-modal__form">
            {knownContacts.length > 0 && (
              <div className="email-minutes-modal__field">
                <label className="app__clean-label">{t('emailMinutesRecipients')}</label>
                <ul className="email-minutes-modal__checks">
                  {knownContacts.map((c) => (
                    <li key={c.email}>
                      <label className="email-minutes-modal__check-row">
                        <input
                          type="checkbox"
                          checked={checkedEmails.includes(c.email)}
                          onChange={() => toggleEmail(c.email)}
                          disabled={sending}
                        />
                        <span>{c.label}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="email-minutes-modal__field">
              <label className="app__clean-label" htmlFor="email-minutes-extra">
                {t('emailMinutesAddLabel')}
              </label>
              <input
                id="email-minutes-extra"
                type="text"
                className="app__glossary-input"
                value={extraInput}
                onChange={(e) => setExtraInput(e.target.value)}
                placeholder="name@company.com, other@company.com"
                disabled={sending}
              />
            </div>

            <div className="email-minutes-modal__field">
              <label className="app__clean-label" htmlFor="email-minutes-note">
                {t('emailMinutesNoteLabel')}
              </label>
              <textarea
                id="email-minutes-note"
                className="email-minutes-modal__note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('emailMinutesNotePlaceholder')}
                disabled={sending}
              />
            </div>

            <div className="email-minutes-modal__field">
              <span className="app__clean-label">{t('emailMinutesLangLabel')}</span>
              <div className="email-minutes-modal__langs">
                <label className="email-minutes-modal__lang-opt">
                  <input
                    type="radio"
                    name="email-minutes-lang"
                    value="en"
                    checked={emailLang === 'en'}
                    onChange={() => setEmailLang('en')}
                    disabled={sending}
                  />
                  <span>{t('emailMinutesLangEn')}</span>
                </label>
                <label className="email-minutes-modal__lang-opt">
                  <input
                    type="radio"
                    name="email-minutes-lang"
                    value="en_my"
                    checked={emailLang === 'en_my'}
                    onChange={() => setEmailLang('en_my')}
                    disabled={sending}
                  />
                  <span>{t('emailMinutesLangEnMy')}</span>
                </label>
              </div>
            </div>

            {error && <p className="auth-message">{error}</p>}

            <div className="email-minutes-modal__actions">
              <button
                type="button"
                className="app__btn app__btn--secondary"
                onClick={onClose}
                disabled={sending}
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="app__btn app__btn--primary"
                disabled={sending}
              >
                {sending ? t('emailMinutesSending') : t('emailMinutesSendBtn')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
