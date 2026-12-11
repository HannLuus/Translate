import { useState } from 'react';
import { motion } from 'framer-motion';
import { KYAT_PER_HOUR, USD_PER_HOUR } from '../lib/bookingConstants';
import type { UserProfile } from '../lib/supabase';
import {
  capturePaypalOrder,
  createMyanmarBooking,
  startPayfastCheckout,
  startPaypalCheckout,
} from '../services/productApi';

const kbzQr = import.meta.env.VITE_PAYMENT_QR_KBZPAY_URL as string | undefined;
const waveQr = import.meta.env.VITE_PAYMENT_QR_WAVEPAY_URL as string | undefined;

type Props = {
  profile: UserProfile;
  onBooked: () => void;
  onClose: () => void;
};

export function BookingPanel({ profile, onBooked, onClose }: Props) {
  const [hours, setHours] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [myanmarPending, setMyanmarPending] = useState(false);

  const kyatTotal = hours * KYAT_PER_HOUR;
  const usdTotal = Math.round(hours * USD_PER_HOUR * 100) / 100;

  const payMyanmar = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { amount_kyat } = await createMyanmarBooking(hours);
      setMyanmarPending(true);
      setMessage(
        `Booking submitted for ${amount_kyat.toLocaleString()} kyat (${hours} hour${hours === 1 ? '' : 's'}). ` +
          'Hours are added after payment is confirmed.',
      );
      onBooked();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const payInternational = async (gateway: 'payfast' | 'paypal') => {
    setBusy(true);
    setMessage(null);
    try {
      if (gateway === 'payfast') {
        const { redirect_url } = await startPayfastCheckout(hours);
        window.location.href = redirect_url;
        return;
      }
      const { approval_url, order_id, grant_id } = await startPaypalCheckout(hours);
      sessionStorage.setItem('paypal_checkout', JSON.stringify({ order_id, grant_id }));
      window.location.href = approval_url;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <motion.div className="booking-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="booking-panel__header">
        <h2>Book recording time</h2>
        <button type="button" className="booking-panel__close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>

      <label className="auth-field">
        <span>Hours to buy</span>
        <input
          type="number"
          min={1}
          max={48}
          step={1}
          value={hours}
          onChange={(e) => setHours(Math.max(1, Math.min(48, Number(e.target.value) || 1)))}
        />
      </label>
      <p className="booking-panel__hint">Unused hours expire one month after payment is confirmed.</p>

      {profile.payer_region === 'myanmar' ? (
        <>
          <p className="booking-panel__total">
            Total: <strong>{kyatTotal.toLocaleString()} kyat</strong>
          </p>
          <motion.button
            type="button"
            className="app__btn app__btn--start"
            disabled={busy}
            onClick={() => void payMyanmar()}
            whileTap={{ scale: 0.98 }}
          >
            I have paid (KBZPay / WavePay)
          </motion.button>
          <div className="booking-panel__qrs">
            {kbzQr && <img src={kbzQr} alt="KBZPay QR code" />}
            {waveQr && <img src={waveQr} alt="WavePay QR code" />}
            {!kbzQr && !waveQr && (
              <p className="booking-panel__hint">QR images: set VITE_PAYMENT_QR_KBZPAY_URL and VITE_PAYMENT_QR_WAVEPAY_URL in the app build.</p>
            )}
          </div>
          {myanmarPending && <p className="booking-panel__pending">Waiting for owner confirmation.</p>}
        </>
      ) : (
        <>
          <p className="booking-panel__total">
            Total: <strong>${usdTotal.toFixed(2)} USD</strong>
          </p>
          <motion.button
            type="button"
            className="app__btn app__btn--start"
            disabled={busy}
            onClick={() => void payInternational('payfast')}
            whileTap={{ scale: 0.98 }}
          >
            Pay with PayFast
          </motion.button>
          <motion.button
            type="button"
            className="app__btn app__btn--secondary"
            disabled={busy}
            onClick={() => void payInternational('paypal')}
            whileTap={{ scale: 0.98 }}
          >
            Pay with PayPal
          </motion.button>
        </>
      )}

      {message && <p className="auth-message" role="status">{message}</p>}
    </motion.div>
  );
}

export async function completePaypalReturnIfNeeded(): Promise<string | null> {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  if (!token) return null;
  const raw = sessionStorage.getItem('paypal_checkout');
  if (!raw) return 'PayPal session missing — contact support if you were charged.';
  const { order_id, grant_id } = JSON.parse(raw) as { order_id: string; grant_id: string };
  await capturePaypalOrder(order_id || token, grant_id);
  sessionStorage.removeItem('paypal_checkout');
  window.history.replaceState({}, '', window.location.pathname);
  return 'Payment received — hours added to your account.';
}