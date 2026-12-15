import { SUPPORT_EMAIL } from '../brand';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { useI18n } from '../i18n';
import { formatUserError } from '../lib/errorMessages';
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
  startPayfastCheckout,
  startPaypalCheckout,
  submitMyanmarPaymentProof,
  uploadPaymentProof,
  type MyanmarBookingCreated,
} from '../services/productApi';

const kbzQr = import.meta.env.VITE_PAYMENT_QR_KBZPAY_URL as string | undefined;
const waveQr = import.meta.env.VITE_PAYMENT_QR_WAVEPAY_URL as string | undefined;

type Props = {
  profile: UserProfile;
  onBooked: () => void;
  onClose: () => void;
};

export function BookingPanel({ profile, onBooked, onClose }: Props) {
  const { lang, t } = useI18n();
  const [selectedPackId, setSelectedPackId] = useState<HourPack['id']>('5h');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [myanmarOrder, setMyanmarOrder] = useState<MyanmarBookingCreated | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [myanmarSubmitted, setMyanmarSubmitted] = useState(false);

  const selectedPack = HOUR_PACKS.find((p) => p.id === selectedPackId) ?? HOUR_PACKS[0];
  const isMyanmar = profile.payer_region === 'myanmar';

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

  const confirmMyanmarPaid = async () => {
    if (!myanmarOrder) return;
    setBusy(true);
    setMessage(null);
    try {
      let proofPath: string | undefined;
      if (proofFile) {
        proofPath = await uploadPaymentProof(profile.id, myanmarOrder.grant.id, proofFile);
      }
      await submitMyanmarPaymentProof(myanmarOrder.grant.id, proofPath);
      setMyanmarSubmitted(true);
      setMessage(
        `Submitted ${formatKyat(myanmarOrder.amount_kyat)} (ref ${myanmarOrder.reference_code}). ` +
          'Hours are added automatically when your transfer is matched, or as soon as the owner confirms.',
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

  return (
    <motion.div className="booking-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="booking-panel__header">
        <h2>{t('buyMoreHours')}</h2>
        <button type="button" className="booking-panel__close" onClick={onClose} aria-label={t('close')}>
          ×
        </button>
      </div>

      {!myanmarOrder && (
        <>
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
        myanmarOrder ? (
          <div className="booking-mm-step">
            <div className="booking-mm-amount-box">
              <span className="booking-mm-amount-label">Send exactly</span>
              <strong className="booking-mm-amount-value">
                {formatKyat(myanmarOrder.amount_kyat)}
              </strong>
              <span className="booking-mm-ref">
                Reference: <code>{myanmarOrder.reference_code}</code>
              </span>
              <span className="booking-panel__hint">
                This exact amount matches your transfer automatically — please do not round it.
              </span>
            </div>

            <div className="booking-panel__qrs">
              {kbzQr && <img src={kbzQr} alt="KBZPay QR code" />}
              {waveQr && <img src={waveQr} alt="WavePay QR code" />}
              {!kbzQr && !waveQr && (
                <p className="booking-panel__hint">
                  KBZPay / WavePay QR codes appear here once configured in the build.
                </p>
              )}
            </div>

            {!myanmarSubmitted ? (
              <>
                <label className="booking-proof-label">
                  <span>Transfer screenshot (optional)</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <motion.button
                  type="button"
                  className="app__btn app__btn--start"
                  disabled={busy}
                  onClick={() => void confirmMyanmarPaid()}
                  whileTap={{ scale: 0.98 }}
                >
                  {busy ? 'Submitting…' : 'I have paid'}
                </motion.button>
              </>
            ) : (
              <p className="booking-panel__pending">Waiting for confirmation.</p>
            )}
          </div>
        ) : !kbzQr && !waveQr ? (
          <p className="booking-panel__hint">
            KBZPay / WavePay payment opens very soon. Your free minutes work now — for help or to buy
            right away, email {SUPPORT_EMAIL}.
          </p>
        ) : (
          <motion.button
            type="button"
            className="app__btn app__btn--start"
            disabled={busy}
            onClick={() => void startMyanmarOrder()}
            whileTap={{ scale: 0.98 }}
          >
            {busy ? 'Creating order…' : `Pay with KBZPay / WavePay (${formatKyat(LAUNCH_OFFER_ACTIVE ? selectedPack.launchKyat : selectedPack.listKyat)})`}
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
