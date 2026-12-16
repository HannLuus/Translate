import { useState } from 'react';
import { Check, Copy, Mail, ShieldCheck, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { INVITE_INBOX_ADDRESS } from '../services/inviteInboxApi';
import { WhyPrepareCard } from './PrepTutorial';

export interface InviteHelpModalProps {
  onClose: () => void;
}

export function InviteHelpContent() {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(INVITE_INBOX_ADDRESS).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  }

  return (
    <div className="invite-help">
      <div className="invite-help__address-bar">
        <span className="invite-help__address">{INVITE_INBOX_ADDRESS}</span>
        <button type="button" className="app__btn app__btn--secondary" onClick={handleCopy}>
          {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
          <span>{copied ? t('inviteCopied') : t('inviteCopyBtn')}</span>
        </button>
      </div>

      <section className="invite-help__section">
        <h3>{t('inviteHelpWhyTitle')}</h3>
        <p className="invite-help__why">{t('inviteWhyFull')}</p>
        <WhyPrepareCard variant="guide" showHeader={false} />
      </section>

      <section className="invite-help__section">
        <h3>{t('inviteHelpNextTitle')}</h3>
        <ol className="invite-help__strip">
          <li>{t('inviteHelpNext1')}</li>
          <li>{t('inviteHelpNext2')}</li>
          <li>{t('inviteHelpNext3')}</li>
        </ol>
      </section>

      <section className="invite-help__section">
        <h3>{t('inviteHelpHowTitle')}</h3>
        <div className="invite-help__cards">
          <div className="invite-help__card">
            <h4>{t('inviteCardOutlookDesktopTitle')}</h4>
            <ol>
              <li>{t('inviteCardOutlookDesktop1')}</li>
              <li>{t('inviteCardOutlookDesktop2')}</li>
              <li>{t('inviteCardOutlookDesktop3')}</li>
            </ol>
          </div>

          <div className="invite-help__card">
            <h4>{t('inviteCardOutlookWebTitle')}</h4>
            <ol>
              <li>{t('inviteCardOutlookWeb1')}</li>
              <li>{t('inviteCardOutlookWeb2')}</li>
              <li>{t('inviteCardOutlookWeb3')}</li>
            </ol>
          </div>

          <div className="invite-help__card">
            <h4>{t('inviteCardOutlookMobileTitle')}</h4>
            <ol>
              <li>{t('inviteCardOutlookMobile1')}</li>
              <li>{t('inviteCardOutlookMobile2')}</li>
              <li>{t('inviteCardOutlookMobile3')}</li>
            </ol>
          </div>

          <div className="invite-help__card">
            <h4>{t('inviteCardTeamsTitle')}</h4>
            <p>{t('inviteCardTeamsBody')}</p>
          </div>

          <div className="invite-help__card">
            <h4>{t('inviteCardGmailTitle')}</h4>
            <ol>
              <li>{t('inviteCardGmail1')}</li>
              <li>{t('inviteCardGmail2')}</li>
              <li>{t('inviteCardGmail3')}</li>
            </ol>
          </div>

          <div className="invite-help__card">
            <h4>{t('inviteCardZoomTitle')}</h4>
            <p>{t('inviteCardZoomBody')}</p>
          </div>
        </div>

        <div className="invite-help__second-way" role="note">
          <strong>{t('inviteCardAttendeeTitle')}</strong>
          <p>{t('inviteCardAttendeeBody')}</p>
          <p className="invite-help__warning">⚠ {t('inviteCardAttendeeWarn')}</p>
        </div>
      </section>

      <section className="invite-help__section invite-help__privacy">
        <h3>
          <ShieldCheck size={16} aria-hidden style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
          {t('inviteHelpPrivacyTitle')}
        </h3>
        <p>{t('inviteHelpPrivacyBody')}</p>
      </section>

      <section className="invite-help__section">
        <h3>{t('inviteHelpFaqTitle')}</h3>
        <dl className="invite-help__faq">
          <dt>{t('inviteFaq1Q')}</dt>
          <dd>{t('inviteFaq1A')}</dd>
          <dt>{t('inviteFaq2Q')}</dt>
          <dd>{t('inviteFaq2A')}</dd>
          <dt>{t('inviteFaq3Q')}</dt>
          <dd>{t('inviteFaq3A')}</dd>
          <dt>{t('inviteFaq4Q')}</dt>
          <dd>{t('inviteFaq4A')}</dd>
          <dt>{t('inviteFaq5Q')}</dt>
          <dd>{t('inviteFaq5A')}</dd>
          <dt>{t('inviteFaq6Q')}</dt>
          <dd>{t('inviteFaq6A')}</dd>
        </dl>
      </section>
    </div>
  );
}

export function InviteHelpModal({ onClose }: InviteHelpModalProps) {
  const { t } = useI18n();
  return (
    <div
      className="app__modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="guide-modal invite-help-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-help-title"
      >
        <div className="guide-modal__header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Mail size={20} aria-hidden />
            <h2 id="invite-help-title" className="guide-modal__title" style={{ margin: 0 }}>
              {t('inviteHelpModalTitle')}
            </h2>
          </div>
          <button
            type="button"
            className="guide-modal__close"
            onClick={onClose}
            aria-label={t('close')}
          >
            <X size={20} />
          </button>
        </div>
        <InviteHelpContent />
      </div>
    </div>
  );
}
