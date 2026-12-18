import { SUPPORT_EMAIL } from '../brand';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useI18n } from '../i18n';
import { formatUserError } from '../lib/errorMessages';
import {
  deriveMyanmarGrantBanner,
  formatRelativeAgo,
  getConfiguredMyanmarTabs,
  validateProofFile,
  type MyanmarGrantBanner,
  type MyanmarPayMethodId,
  type MyanmarPaymentEnvConfig,
} from '../lib/myanmarPayment';
import {
  HOUR_PACKS,
  LAUNCH_OFFER_ACTIVE,
  PACK_VALIDITY_MONTHS,
  calcDiscountPercent,
  formatKyat,
  formatUsd,
  type HourPack,
} from '../lib/pricing';
import type { UserProfile } from '../lib/supabase';
import {
  capturePaypalOrder,
  createMyanmarBooking,
  fetchLatestMyanmarGrantStatus,
  startPayfastCheckout,
  startPaypalCheckout,
  submitMyanmarPaymentProof,
  uploadPaymentProof,
  type MyanmarBookingCreated,
} from '../services/productApi';

const DEFAULT_MM_CONFIG: MyanmarPaymentEnvConfig = {
  kbzQr: import.meta.env?.VITE_PAYMENT_QR_KBZPAY_URL as string | undefined,
  kbzText: import.meta.env?.VITE_PAYMENT_KBZPAY_TEXT as string | undefined,
  waveQr: import.meta.env?.VITE_PAYMENT_QR_WAVEPAY_URL as string | undefined,
  waveText: import.meta.env?.VITE_PAYMENT_WAVEPAY_TEXT as string | undefined,
  bankText: import.meta.env?.VITE_PAYMENT_BANK_TEXT as string | undefined,
};

const SUPPORT_TELEGRAM_URL = import.meta.env?.VITE_SUPPORT_TELEGRAM_URL as string | undefined;

type Props = {
  profile: UserProfile;
  onBooked: () => void;
  onClose: () => void;
  paymentEnvConfig?: MyanmarPaymentEnvConfig;
  initialMyanmarBanner?: MyanmarGrantBanner | null;
};

export function BookingPanel({
  profile,
  onBooked,
  onClose,
  paymentEnvConfig,
  initialMyanmarBanner,
}: Props) {
  const { lang, t } = useI18n();
  const [selectedPackId, setSelectedPackId] = useState<HourPack['id']>('5h');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [myanmarOrder, setMyanmarOrder] = useState<MyanmarBookingCreated | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [myanmarSubmitted, setMyanmarSubmitted] = useState(false);
  const [myanmarBanner, setMyanmarBanner] = useState<MyanmarGrantBanner | null>(
    initialMyanmarBanner ?? null,
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const selectedPack = HOUR_PACKS.find((p) => p.id === selectedPackId) ?? HOUR_PACKS[0];
  const isMyanmar = profile.payer_region === 'myanmar';
  const mmTabs = getConfiguredMyanmarTabs(paymentEnvConfig ?? DEFAULT_MM_CONFIG);
  const [activeTab, setActiveTab] = useState<MyanmarPayMethodId>(mmTabs[0]?.id ?? 'kbzpay');

  useEffect(() => {
    if (mmTabs.length > 0 && !mmTabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(mmTabs[0].id);
    }
  }, [mmTabs, activeTab]);

  useEffect(() => {
    if (!isMyanmar || initialMyanmarBanner !== undefined) return;
    let cancelled = false;
    fetchLatestMyanmarGrantStatus()
      .then((row) => {
        if (!cancelled) setMyanmarBanner(deriveMyanmarGrantBanner(row));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isMyanmar, initialMyanmarBanner]);

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const contactHref = SUPPORT_TELEGRAM_URL?.trim() || `mailto:${SUPPORT_EMAIL}`;

  const startMyanmarOrder = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const order = await createMyanmarBooking(selectedPack.id);
      setMyanmarOrder(order);
      setMyanmarSubmitted(false);
      setProofFile(null);
      onBooked();
    } catch (e) {
      setMessage(formatUserError(e, 'general', lang));
    } finally {
      setBusy(false);
    }
  };

  const handleProofChange = (file: File | null) => {
    if (!file) {
      setProofFile(null);
      return;
    }
    const check = validateProofFile(file);
    if (!check.ok) {
      setProofFile(null);
      setMessage(
        check.reason === 'too_large' ? t('mmProofTooLarge') : t('mmProofUnsupported'),
      );
      return;
    }
    setMessage(null);
    setProofFile(file);
  };

  const confirmMyanmarPaid = async () => {
    if (!myanmarOrder || !proofFile) return;
    setBusy(true);
    setMessage(null);
    try {
      const proofPath = await uploadPaymentProof(profile.id, myanmarOrder.grant.id, proofFile);
      await submitMyanmarPaymentProof(myanmarOrder.grant.id, proofPath);
      setMyanmarSubmitted(true);
      setMyanmarBanner({ state: 'checking', sentAt: new Date().toISOString() });
      setMessage(
        `${formatKyat(myanmarOrder.amount_kyat)} (${myanmarOrder.reference_code}) — ${t('mmPay24hNotice')}`,
      );
      onBooked();
    } catch (e) {
      setMessage(formatUserError(e, 'general', lang));
    } finally {
      setBusy(false);
    }
  };

  const payInternational = async (gateway: 'payfast' | 'paypal') => {
    setBusy(true);
    setMessage(null);
    try {
      if (gateway === 'payfast') {
        const { redirect_url } = await startPayfastCheckout(selectedPack.id);
        window.location.href = redirect_url;
        return;
      }
      const { approval_url, order_id, grant_id } = await startPaypalCheckout(selectedPack.id);
      sessionStorage.setItem('paypal_checkout', JSON.stringify({ order_id, grant_id }));
      window.location.href = approval_url;
    } catch (e) {
      setMessage(formatUserError(e, 'general', lang));
      setBusy(false);
    }
  };

  const currentTab = mmTabs.find((tab) => tab.id === activeTab) ?? mmTabs[0];
  const bankLabels = [t('mmBankName'), t('mmAccountName'), t('mmAccountNumber')];

  return (
    <motion.div className="booking-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="booking-panel__header">
        <h2>{t('buyMoreHours')}</h2>
        <button type="button" className="booking-panel__close" onClick={onClose} aria-label={t('close')}>
          ×
        </button>
      </div>

      {isMyanmar && myanmarBanner?.state === 'checking' && (
        <div className="booking-panel__status booking-panel__status--checking" role="status">
          {t('mmStatusChecking', { ago: formatRelativeAgo(myanmarBanner.sentAt, lang) })}
        </div>
      )}
      {isMyanmar && myanmarBanner?.state === 'rejected' && (
        <div className="booking-panel__status booking-panel__status--rejected" role="status">
          <span>{t('mmStatusRejected')}</span>{' '}
          <a href={contactHref} target="_blank" rel="noreferrer">
            {t('mmContactUs')}
          </a>
        </div>
      )}

      {!myanmarOrder && (
        <>
          {isMyanmar && (
            <p className="booking-panel__notice-24h" role="note">
              {t('mmPay24hNotice')}
            </p>
          )}
          <div className="booking-packs" role="radiogroup" aria-label="Hour packs">
            {HOUR_PACKS.map((pack) => {
              const selected = pack.id === selectedPack.id;
              const pct = isMyanmar
                ? calcDiscountPercent(pack.listKyat, pack.launchKyat)
                : calcDiscountPercent(pack.listUsd, pack.launchUsd);
              const activePrice = isMyanmar
                ? formatKyat(LAUNCH_OFFER_ACTIVE ? pack.launchKyat : pack.listKyat)
                : formatUsd(LAUNCH_OFFER_ACTIVE ? pack.launchUsd : pack.listUsd);
              const listPrice = isMyanmar ? formatKyat(pack.listKyat) : formatUsd(pack.listUsd);

              return (
                <button
                  key={pack.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`booking-pack ${selected ? 'booking-pack--selected' : ''}`}
                  onClick={() => setSelectedPackId(pack.id)}
                >
                  <div className="booking-pack__top">
                    <strong>{pack.label}</strong>
                    {pack.badge && <span className="booking-pack__badge">{pack.badge}</span>}
                  </div>
                  {LAUNCH_OFFER_ACTIVE && pct > 0 && (
                    <span className="booking-pack__offer">Launch offer −{pct}%</span>
                  )}
                  <div className="booking-pack__price">
                    {LAUNCH_OFFER_ACTIVE && <span className="booking-pack__list">{listPrice}</span>}
                    <strong>{activePrice}</strong>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="booking-panel__hint">
            Valid {PACK_VALIDITY_MONTHS} months from purchase.
          </p>
        </>
      )}

      {isMyanmar ? (
        mmTabs.length === 0 ? (
          <p className="booking-panel__hint" role="status">
            {t('mmPayComingSoon')}{' '}
            <a href={contactHref} target="_blank" rel="noreferrer">
              {t('mmContactUs')}
            </a>
          </p>
        ) : myanmarOrder ? (
          <div className="booking-mm-step">
            <div className="booking-mm-amount-box">
              <span className="booking-mm-amount-label">Send exactly</span>
              <strong className="booking-mm-amount-value">
                {formatKyat(myanmarOrder.amount_kyat)}
              </strong>
              <span className="booking-mm-ref">
                Reference: <code>{myanmarOrder.reference_code}</code>{' '}
                <button
                  type="button"
                  className="booking-copy-btn"
                  onClick={() => copyText('ref', myanmarOrder.reference_code)}
                >
                  {copiedKey === 'ref' ? t('mmCopied') : t('mmCopy')}
                </button>
              </span>
              <span className="booking-panel__hint">{t('mmPutRefInNote')}</span>
            </div>

            <div className="booking-mm-tabs" role="tablist" aria-label="Myanmar payment methods">
              {mmTabs.map((tab) => {
                const label =
                  tab.id === 'kbzpay'
                    ? t('mmTabKbzpay')
                    : tab.id === 'wavepay'
                      ? t('mmTabWavepay')
                      : t('mmTabBank');
                const isSelected = currentTab?.id === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`booking-mm-tab ${isSelected ? 'booking-mm-tab--active' : ''}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {currentTab && (
              <div className="booking-mm-tab-panel" role="tabpanel">
                {currentTab.qrUrl && (
                  <div className="booking-panel__qrs">
                    <img
                      src={currentTab.qrUrl}
                      alt={
                        currentTab.id === 'kbzpay' ? 'KBZPay QR code' : 'WavePay QR code'
                      }
                    />
                  </div>
                )}
                {currentTab.lines.length > 0 && (
                  <div className="booking-mm-details">
                    {currentTab.lines.map((line, idx) => {
                      const key = `${currentTab.id}-${idx}`;
                      const label =
                        currentTab.id === 'bank' && idx < bankLabels.length
                          ? bankLabels[idx]
                          : null;
                      return (
                        <div key={key} className="booking-mm-detail-row">
                          <div>
                            {label && <span className="booking-mm-detail-label">{label}: </span>}
                            <strong className="booking-mm-detail-value">{line}</strong>
                          </div>
                          <button
                            type="button"
                            className="booking-copy-btn"
                            onClick={() => copyText(key, line)}
                          >
                            {copiedKey === key ? t('mmCopied') : t('mmCopy')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {!myanmarSubmitted ? (
              <>
                <label className="booking-proof-label">
                  <span>{t('mmProofLabel')}</span>
                  <span className="booking-panel__hint">{t('mmProofHint')}</span>
                  <input
                    type="file"
                    accept="image/*,.heic,.heif,.pdf,application/pdf"
                    onChange={(e) => handleProofChange(e.target.files?.[0] ?? null)}
                  />
                  {proofFile && (
                    <span className="booking-proof-selected">{proofFile.name}</span>
                  )}
                </label>
                <motion.button
                  type="button"
                  className="app__btn app__btn--start"
                  disabled={busy || !proofFile}
                  onClick={() => void confirmMyanmarPaid()}
                  whileTap={{ scale: 0.98 }}
                >
                  {busy ? 'Submitting…' : 'I have paid'}
                </motion.button>
              </>
            ) : (
              <p className="booking-panel__pending">{t('mmPay24hNotice')}</p>
            )}
          </div>
        ) : (
          <motion.button
            type="button"
            className="app__btn app__btn--start"
            disabled={busy}
            onClick={() => void startMyanmarOrder()}
            whileTap={{ scale: 0.98 }}
          >
            {busy
              ? 'Creating order…'
              : `Pay in Myanmar (${formatKyat(LAUNCH_OFFER_ACTIVE ? selectedPack.launchKyat : selectedPack.listKyat)})`}
          </motion.button>
        )
      ) : (
        <>
          <p className="booking-panel__total">
            Total:{' '}
            <strong>
              {formatUsd(LAUNCH_OFFER_ACTIVE ? selectedPack.launchUsd : selectedPack.listUsd)} USD
            </strong>
          </p>
          <motion.button
            type="button"
            className="app__btn app__btn--start"
            disabled={busy}
            onClick={() => void payInternational('paypal')}
            whileTap={{ scale: 0.98 }}
          >
            Pay with PayPal
          </motion.button>
          <motion.button
            type="button"
            className="app__btn app__btn--secondary"
            disabled={busy}
            onClick={() => void payInternational('payfast')}
            whileTap={{ scale: 0.98 }}
          >
            Pay with PayFast (ZAR)
          </motion.button>
        </>
      )}

      {message && (
        <p className="auth-message" role="status">
          {message}
        </p>
      )}
    </motion.div>
  );
}

export async function completePaypalReturnIfNeeded(): Promise<string | null> {
  const params = new URLSearchParams(window.location.search);

  if (params.get('paypal_cancel') === '1') {
    sessionStorage.removeItem('paypal_checkout');
    window.history.replaceState({}, '', window.location.pathname);
    return 'PayPal checkout was cancelled. No charge was made.';
  }

  if (params.get('payfast_cancel') === '1') {
    window.history.replaceState({}, '', window.location.pathname);
    return 'PayFast checkout was cancelled. No charge was made.';
  }

  if (params.get('payfast_return') === '1') {
    window.history.replaceState({}, '', window.location.pathname);
    return 'PayFast payment submitted — hours are added as soon as confirmation arrives.';
  }

  const token = params.get('token');
  if (!token) return null;
  const raw = sessionStorage.getItem('paypal_checkout');
  if (!raw) return 'PayPal session missing — check Purchases or contact support if you were charged.';
  const { order_id, grant_id } = JSON.parse(raw) as { order_id: string; grant_id: string };
  await capturePaypalOrder(order_id || token, grant_id);
  sessionStorage.removeItem('paypal_checkout');
  window.history.replaceState({}, '', window.location.pathname);
  return 'Payment received — hours added to your account.';
}
