import { useCallback, useEffect, useState } from 'react';
import { confirmMyanmarBooking, listPendingMyanmarBookings } from '../services/productApi';

type Pending = {
  id: string;
  user_id: string;
  hours_purchased: number;
  amount_value: number;
  created_at: string;
};

export function OwnerConfirmPanel({ onConfirmed }: { onConfirmed: () => void }) {
  const [items, setItems] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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
          <li key={p.id}>
            <span>
              {Number(p.hours_purchased)} h · {Number(p.amount_value).toLocaleString()} kyat ·{' '}
              {new Date(p.created_at).toLocaleString()}
            </span>
            <button
              type="button"
              className="app__btn app__btn--secondary"
              disabled={busyId === p.id}
              onClick={() => void confirm(p.id)}
            >
              {busyId === p.id ? 'Confirming…' : 'Confirm paid'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}