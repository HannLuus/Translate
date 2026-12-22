import { useState } from 'react';
import { useI18n } from '../i18n';
import {
  submitCompanyTrial,
  uploadCompanyCertificate,
  type CompanyTrialSubmitResult,
} from '../services/productApi';

const MAX_CERT_BYTES = 10 * 1024 * 1024;

export function CompanyTrialModal({
  userId,
  initialCompanyName = '',
  onClose,
  onCompleted,
  onBuyHours,
}: {
  userId: string;
  initialCompanyName?: string;
  onClose: () => void;
  onCompleted: (result: CompanyTrialSubmitResult) => void;
  onBuyHours: () => void;
}) {
  const { t } = useI18n();
  const [companyName, setCompanyName] = useState(initialCompanyName);
  const [regNo, setRegNo] = useState('');
  const [phone, setPhone] = useState('');
  const [userRole, setUserRole] = useState('');
  const [certFile, setCertFile] = useState<File | null>(null);
  const [confirmedGenuine, setConfirmedGenuine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<CompanyTrialSubmitResult | null>(null);

  const canSubmit =
    !busy &&
    companyName.trim().length > 0 &&
    regNo.trim().length > 0 &&
    phone.trim().length > 0 &&
    userRole.trim().length > 0 &&
    certFile !== null &&
    confirmedGenuine;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!certFile || !canSubmit) return;
    if (certFile.size > MAX_CERT_BYTES) {
      setError(t('companyTrialFileTooBig'));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const certPath = await uploadCompanyCertificate(userId, certFile);
      const res = await submitCompanyTrial({
        company_name: companyName.trim(),
        reg_no: regNo.trim(),
        phone: phone.trim(),
        user_role: userRole.trim(),
        cert_path: certPath,
        confirmed_genuine: true,
      });
      setOutcome(res);
      onCompleted(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('companyTrialSubmitFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="app__modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('companyTrialTitle')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(15, 23, 42, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        overflowY: 'auto',
      }}
    >
      <div
        className="app__modal-card"
        style={{
          background: '#0f172a',
          color: '#f8fafc',
          border: '1px solid #334155',
          borderRadius: '14px',
          padding: '1.25rem',
          width: 'min(520px, 96vw)',
          maxHeight: '92vh',
          overflowY: 'auto',
          boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{t('companyTrialTitle')}</h2>
          <button type="button" className="app__btn app__btn--secondary" onClick={onClose}>
            {t('close')}
          </button>
        </div>
        <p style={{ margin: '0 0 1rem', fontSize: '0.88rem', color: '#cbd5e1' }}>
          {t('companyTrialWhy')}
        </p>

        {outcome?.status === 'approved' ? (
          <div
            role="status"
            data-testid="company-trial-outcome-approved"
            style={{
              background: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(52, 211, 153, 0.45)',
              borderRadius: '10px',
              padding: '0.9rem 1rem',
              fontSize: '0.92rem',
            }}
          >
            <p style={{ margin: '0 0 0.75rem', fontWeight: 600 }}>{t('companyTrialOutcomeApproved')}</p>
            <button type="button" className="app__btn" onClick={onClose}>
              {t('gotIt')}
            </button>
          </div>
        ) : outcome?.status === 'pending' ? (
          <div
            role="status"
            data-testid="company-trial-outcome-pending"
            style={{
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(251, 191, 36, 0.45)',
              borderRadius: '10px',
              padding: '0.9rem 1rem',
              fontSize: '0.92rem',
            }}
          >
            <p style={{ margin: '0 0 0.75rem' }}>{t('companyTrialOutcomePending')}</p>
            <button type="button" className="app__btn app__btn--secondary" onClick={onClose}>
              {t('close')}
            </button>
          </div>
        ) : outcome?.status === 'rejected' ? (
          <div
            role="alert"
            data-testid="company-trial-outcome-rejected"
            style={{
              background: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.5)',
              borderRadius: '10px',
              padding: '0.9rem 1rem',
              fontSize: '0.92rem',
              color: '#fecaca',
            }}
          >
            <p style={{ margin: '0 0 0.75rem' }}>{outcome.error || t('companyTrialOutcomeRejected')}</p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="app__btn"
                onClick={() => {
                  onClose();
                  onBuyHours();
                }}
              >
                {t('bookTime')}
              </button>
              <button type="button" className="app__btn app__btn--secondary" onClick={() => setOutcome(null)}>
                {t('companyTrialTryAgain')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: '0.75rem' }}>
            {error && (
              <div
                role="alert"
                style={{
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.5)',
                  borderRadius: '8px',
                  padding: '0.6rem 0.8rem',
                  color: '#fecaca',
                  fontSize: '0.86rem',
                }}
              >
                {error}
              </div>
            )}

            <label style={fieldLabelStyle}>
              <span>{t('companyTrialNameLabel')}</span>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder={t('companyTrialNamePlaceholder')}
                style={inputStyle}
              />
            </label>

            <label style={fieldLabelStyle}>
              <span>{t('companyTrialRegNoLabel')}</span>
              <input
                type="text"
                required
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                placeholder={t('companyTrialRegNoPlaceholder')}
                style={inputStyle}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
              <label style={fieldLabelStyle}>
                <span>{t('companyTrialPhoneLabel')}</span>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="09..."
                  style={inputStyle}
                />
              </label>

              <label style={fieldLabelStyle}>
                <span>{t('companyTrialRoleLabel')}</span>
                <input
                  type="text"
                  required
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value)}
                  placeholder={t('companyTrialRolePlaceholder')}
                  style={inputStyle}
                />
              </label>
            </div>

            <label style={fieldLabelStyle}>
              <span>{t('companyTrialCertLabel')}</span>
              <input
                type="file"
                required
                accept="image/*,application/pdf,.heic,.heif"
                onChange={(e) => setCertFile(e.target.files?.[0] ?? null)}
                style={{ fontSize: '0.85rem', color: '#cbd5e1' }}
              />
              <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                {certFile ? certFile.name : t('companyTrialCertHint')}
              </span>
            </label>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.84rem', color: '#e2e8f0', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={confirmedGenuine}
                onChange={(e) => setConfirmedGenuine(e.target.checked)}
                style={{ marginTop: '0.2rem' }}
              />
              <span>{t('companyTrialConfirmLabel')}</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem' }}>
              <button type="button" className="app__btn app__btn--secondary" onClick={onClose} disabled={busy}>
                {t('cancel')}
              </button>
              <button type="submit" className="app__btn" disabled={!canSubmit}>
                {busy ? t('companyTrialSubmitting') : t('companyTrialSubmitBtn')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

const fieldLabelStyle: React.CSSProperties = {
  display: 'grid',
  gap: '0.3rem',
  fontSize: '0.84rem',
  color: '#e2e8f0',
};

const inputStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: '8px',
  padding: '0.55rem 0.7rem',
  color: '#f8fafc',
  fontSize: '0.9rem',
  width: '100%',
  boxSizing: 'border-box',
};
