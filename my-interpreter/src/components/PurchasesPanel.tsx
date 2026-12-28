import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useI18n } from '../i18n';
import { formatUserError } from '../lib/errorMessages';
import { formatHoursLabel, formatUsd } from '../lib/pricing';
import {
  fetchPurchasesAndUsage,
  type PurchaseGrantRecord,
  type UsageChargeRecord,
} from '../services/productApi';

function formatAmount(currency: string, value: number): string {
  const upper = currency.toUpperCase();
  if (upper === 'MMK') return `${Math.round(value).toLocaleString('en-US')} Ks`;
  if (upper === 'ZAR') return `R${Math.round(value).toLocaleString('en-US')}`;
  return formatUsd(Number(value));
}

function methodLabel(method: string, source: string | null): string {
  if (method === 'trial') return 'Free trial';
  if (source === 'kbzpay' || source === 'kbzpay_api') return 'KBZPay';
  if (source === 'wavepay' || source === 'wavepay_api') return 'WavePay';
  if (source === 'mmqr_api') return 'MMQR';
  if (method === 'myanmar_qr') return 'Myanmar QR';
  if (method === 'payfast') return 'PayFast';
  if (method === 'paypal') return 'PayPal';
  return method;
}

export function PurchasesPanel({ onClose }: { onClose: () => void }) {
  const { lang, t } = useI18n();
  const [grants, setGrants] = useState<PurchaseGrantRecord[]>([]);
  const [charges, setCharges] = useState<UsageChargeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchPurchasesAndUsage()
      .then(({ grants: g, charges: c }) => {
        setGrants(g);
        setCharges(c);
      })
      .catch((e) => setError(formatUserError(e, 'general', lang)))
      .finally(() => setLoading(false));
  }, [lang]);

  const dailyUsage = charges.reduce<Record<string, number>>((acc, c) => {
    const day = c.created_at.slice(0, 10);
    acc[day] = (acc[day] ?? 0) + Number(c.seconds) / 60;
    return acc;
  }, {});
  const dailyRows = Object.entries(dailyUsage).sort((a, b) => b[0].localeCompare(a[0]));

  return (
    <motion.div className="booking-panel purchases-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="booking-panel__header">
        <h2>{t('purchasesTitle')}</h2>
        <button type="button" className="booking-panel__close" onClick={onClose} aria-label={t('close')}>
          ×
        </button>
      </div>

      {loading && <p className="booking-panel__hint">{t('loading')}</p>}
      {error && <p className="auth-message">{error}</p>}

      {!loading && !error && (
        <>
          <h3 className="purchases-panel__subtitle">Purchased hours &amp; grants</h3>
          {grants.length === 0 ? (
            <p className="booking-panel__hint">{t('purchasesEmpty')}</p>
          ) : (
            <ul className="purchases-list">
              {grants.map((g) => {
                const hoursLeft = (Number(g.seconds_remaining) / 3600).toFixed(2).replace(/\.00$/, '');
                const saving =
                  g.list_amount_value != null && Number(g.list_amount_value) > Number(g.amount_value)
                    ? Number(g.list_amount_value) - Number(g.amount_value)
                    : 0;
                return (
                  <li key={g.id} className="purchases-list__item">
                    <div className="purchases-list__top">
                      <strong>
                        {formatHoursLabel(Number(g.hours_purchased))} · {methodLabel(g.payment_method, g.payment_source)}
                      </strong>
                      <span className={`purchases-status purchases-status--${g.status}`}>
                        {g.status}
                      </span>
                    </div>
                    <div className="purchases-list__meta">
                      <span>{new Date(g.created_at).toLocaleDateString()}</span>
                      <span>
                        {g.payment_method === 'trial'
                          ? 'Free'
                          : formatAmount(g.amount_currency, Number(g.amount_value))}
                        {saving > 0
                          ? ` (Volume discount: ${formatAmount(g.amount_currency, saving)})`
                          : ''}
                      </span>
                      <span>{hoursLeft} h left</span>
                      {g.expires_at && (
                        <span>Expires {new Date(g.expires_at).toLocaleDateString()}</span>
                      )}
                    </div>
                    {g.reference_code && (
                      <div className="purchases-list__ref">Ref: {g.reference_code}</div>
                    )}
                    {g.status === 'rejected' && g.rejected_reason && (
                      <div className="purchases-list__ref">Reason: {g.rejected_reason}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <h3 className="purchases-panel__subtitle">Usage (last 30 days)</h3>
          {dailyRows.length === 0 ? (
            <p className="booking-panel__hint">No usage recorded in the last 30 days.</p>
          ) : (
            <ul className="usage-daily-list">
              {dailyRows.map(([day, mins]) => (
                <li key={day} className="usage-daily-list__item">
                  <span>{day}</span>
                  <strong>{mins.toFixed(1)} min</strong>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </motion.div>
  );
}
