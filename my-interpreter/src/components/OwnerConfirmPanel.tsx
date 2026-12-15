import { useCallback, useEffect, useState } from 'react';
import {
  confirmMyanmarBooking,
  listPendingMyanmarBookings,
  rejectMyanmarBooking,
  type PendingMyanmarBooking,
} from '../services/productApi';

export function OwnerConfirmPanel({ onConfirmed }: { onConfirmed: () => void }) {
  const [items, setItems] = useState<PendingMyanmarBooking[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await listPendingMyanmarBookings());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [load]);

  const confirm = async (grantId: string) => {
    setBusyId(grantId);
    try {
      await confirmMyanmarBooking(grantId);
      await load();
      onConfirmed();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const submitReject = async (grantId: string) => {
    const reason = rejectReason.trim();
    if (!reason) {
      setError('Please enter a reason for rejection.');
      return;
    }
    setBusyId(grantId);
    try {
      await rejectMyanmarBooking(grantId, reason);
      setRejectingId(null);
      setRejectReason('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  if (items.length === 0 && !error) {
    return (
      <div className="owner-confirm">
        <p className="booking-panel__hint">No pending Myanmar payments.</p>
      </div>
    );
  }

  return (
    <div className="owner-confirm">
      <h3 className="owner-confirm__title">Confirm Myanmar payments</h3>
      {error && <p className="auth-message">{error}</p>}
      <ul className="owner-confirm__list">
        {items.map((p) => (
          <li key={p.id} className="owner-confirm__item">
            <div className="owner-confirm__meta">
              <strong>{p.user_email ?? p.user_id.slice(0, 8)}</strong>
              <span>
                {Number(p.hours_purchased)} h · {Number(p.amount_value).toLocaleString()} Ks
                {p.reference_code ? ` · ${p.reference_code}` : ''} ·{' '}
                {new Date(p.created_at).toLocaleString()}
              </span>
              {p.proof_url && (
                <a
                  href={p.proof_url}
                  target="_blank"
                  rel="noreferrer"
                  className="owner-confirm__proof-link"
                >
                  <img
                    src={p.proof_url}
                    alt="Transfer proof"
                    className="owner-confirm__proof-thumb"
                  />
                  <span>View screenshot</span>
                </a>
              )}
            </div>

            <div className="owner-confirm__actions">
              <button
                type="button"
                className="app__btn app__btn--start app__account-btn"
                disabled={busyId === p.id}
                onClick={() => void confirm(p.id)}
              >
                {busyId === p.id ? 'Working…' : 'Confirm'}
              </button>
              <button
                type="button"
                className="app__btn app__btn--secondary app__account-btn"
                disabled={busyId === p.id}
                onClick={() => {
                  setRejectingId(rejectingId === p.id ? null : p.id);
                  setRejectReason('');
                }}
              >
                Reject
              </button>
            </div>

            {rejectingId === p.id && (
              <div className="owner-confirm__reject-box">
                <input
                  type="text"
                  placeholder="Reason (emailed to customer)"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
                <button
                  type="button"
                  className="app__btn app__btn--secondary app__account-btn"
                  disabled={busyId === p.id}
                  onClick={() => void submitReject(p.id)}
                >
                  Send rejection
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
