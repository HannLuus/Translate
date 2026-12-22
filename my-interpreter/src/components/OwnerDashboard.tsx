import { useCallback, useEffect, useState } from 'react';
import { getApiBase } from '../api';
import { getValidAccessToken } from '../lib/supabase';

export type OwnerStatsResponse = {
  users: {
    total_users: number;
    new_this_week: number;
    trial_users: number;
    paid_users: number;
    pending_myanmar_count: number;
  };
  money_monthly: Array<{
    payment_method: string;
    amount_currency: string;
    hours_sold: number;
    revenue: number;
    order_count: number;
  }>;
  daily_usage: Array<{
    day: string;
    meeting_hours: number;
    segments: number;
  }>;
  top_users: Array<{
    user_id: string;
    email: string;
    minutes_used: number;
  }>;
  cost: {
    elevenlabs_credits_used: number;
    elevenlabs_plan_credits: number;
    elevenlabs_pct: number;
    elevenlabs_warning: boolean;
    meeting_hours_month: number;
    estimated_cost_usd_month: number;
    estimated_cost_per_hour_usd: number;
  };
  company_trials?: Array<{
    id: string;
    company_name: string;
    reg_no_raw: string;
    reg_no_norm: string;
    status: 'pending' | 'approved' | 'rejected';
    created_at: string;
    decided_at?: string | null;
    minutes_used: number;
  }>;
};

function formatCurrency(currency: string, value: number): string {
  const upper = currency.toUpperCase();
  if (upper === 'MMK') return `${Math.round(value).toLocaleString('en-US')} Ks`;
  if (upper === 'ZAR') return `R${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `US$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function methodName(method: string): string {
  if (method === 'myanmar_qr') return 'Myanmar QR';
  if (method === 'payfast') return 'PayFast';
  if (method === 'paypal') return 'PayPal';
  return method;
}

export function OwnerDashboard({
  onClose,
  onJumpToPending,
  initialStats,
}: {
  onClose: () => void;
  onJumpToPending?: () => void;
  initialStats?: OwnerStatsResponse;
}) {
  const [stats, setStats] = useState<OwnerStatsResponse | null>(initialStats ?? null);
  const [loading, setLoading] = useState(!initialStats);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Not signed in');
      const res = await fetch(`${getApiBase()}/owner-stats`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(await res.text());
      setStats((await res.json()) as OwnerStatsResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialStats) void load();
  }, [initialStats, load]);

  const maxDailyHours = stats
    ? Math.max(0.1, ...stats.daily_usage.map((d) => d.meeting_hours))
    : 1;

  return (
    <div
      role="dialog"
      aria-label="Owner Dashboard"
      style={{
        background: '#0f172a',
        color: '#f8fafc',
        border: '1px solid #334155',
        borderRadius: '14px',
        padding: '1.25rem',
        width: 'min(960px, 96vw)',
        maxHeight: '90vh',
        overflowY: 'auto',
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.2rem' }}>Owner Dashboard</h2>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#94a3b8' }}>
            Users, monthly revenue, ElevenLabs credit budget, and usage
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" className="app__btn app__btn--secondary" onClick={() => void load()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="app__btn app__btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.5)', borderRadius: '8px', padding: '0.7rem 0.9rem', marginBottom: '1rem', color: '#fecaca', fontSize: '0.88rem' }}>
          {error}
        </div>
      )}

      {loading && !stats && (
        <p style={{ color: '#94a3b8', fontSize: '0.9rem' }}>Loading owner metrics…</p>
      )}

      {stats && (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {stats.cost.elevenlabs_warning && (
            <div
              role="alert"
              style={{
                background: 'rgba(220,38,38,0.2)',
                border: '1px solid #ef4444',
                borderRadius: '10px',
                padding: '0.75rem 1rem',
                color: '#fecaca',
                fontWeight: 600,
                fontSize: '0.92rem',
              }}
            >
              Warning: ElevenLabs is at {stats.cost.elevenlabs_pct.toFixed(1)}% of the monthly plan ({stats.cost.elevenlabs_credits_used.toLocaleString('en-US')} / {stats.cost.elevenlabs_plan_credits.toLocaleString('en-US')} credits). Top up before the next big meeting.
            </div>
          )}

          {/* Users + Pending Myanmar */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
            <div style={cardStyle}>
              <div style={labelStyle}>Total users</div>
              <div style={bigNumStyle}>{stats.users.total_users}</div>
              <div style={subStyle}>+{stats.users.new_this_week} this week</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>Trial vs Paid</div>
              <div style={bigNumStyle}>
                {stats.users.trial_users} / {stats.users.paid_users}
              </div>
              <div style={subStyle}>trial-only / paid</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>Est. cost / meeting h</div>
              <div style={bigNumStyle}>US${stats.cost.estimated_cost_per_hour_usd.toFixed(2)}</div>
              <div style={subStyle}>
                US${stats.cost.estimated_cost_usd_month.toFixed(2)} across {stats.cost.meeting_hours_month} h
              </div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>Pending Myanmar</div>
              <div style={{ ...bigNumStyle, color: stats.users.pending_myanmar_count > 0 ? '#fbbf24' : '#f8fafc' }}>
                {stats.users.pending_myanmar_count}
              </div>
              {onJumpToPending ? (
                <button
                  type="button"
                  onClick={onJumpToPending}
                  style={{
                    marginTop: '0.25rem',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#38bdf8',
                    cursor: 'pointer',
                    fontSize: '0.8rem',
                    textDecoration: 'underline',
                  }}
                >
                  Open confirm panel
                </button>
              ) : (
                <div style={subStyle}>awaiting confirm</div>
              )}
            </div>
          </div>

          {/* ElevenLabs Credit Bar */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span style={{ fontWeight: 600, fontSize: '0.92rem' }}>ElevenLabs Credits (This Month)</span>
              <span style={{ fontSize: '0.86rem', color: stats.cost.elevenlabs_warning ? '#fca5a5' : '#cbd5e1' }}>
                {stats.cost.elevenlabs_credits_used.toLocaleString('en-US')} / {stats.cost.elevenlabs_plan_credits.toLocaleString('en-US')} ({stats.cost.elevenlabs_pct.toFixed(1)}%)
              </span>
            </div>
            <div style={{ height: '10px', background: '#1e293b', borderRadius: '999px', overflow: 'hidden', border: '1px solid #334155' }}>
              <div
                style={{
                  width: `${Math.min(100, Math.max(0, stats.cost.elevenlabs_pct))}%`,
                  height: '100%',
                  background: stats.cost.elevenlabs_warning ? '#ef4444' : '#10b981',
                }}
              />
            </div>
          </div>

          {/* Money this month */}
          <div style={cardStyle}>
            <h3 style={sectionTitleStyle}>Money This Month (by Method &amp; Currency)</h3>
            {stats.money_monthly.length === 0 ? (
              <p style={subStyle}>No paid orders this month yet.</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
                    <th style={thStyle}>Method</th>
                    <th style={thStyle}>Orders</th>
                    <th style={thStyle}>Hours sold</th>
                    <th style={thStyle}>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.money_monthly.map((m) => (
                    <tr key={`${m.payment_method}-${m.amount_currency}`} style={{ borderBottom: '1px solid #1e293b' }}>
                      <td style={tdStyle}>{methodName(m.payment_method)} ({m.amount_currency})</td>
                      <td style={tdStyle}>{m.order_count}</td>
                      <td style={tdStyle}>{m.hours_sold.toFixed(1)} h</td>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{formatCurrency(m.amount_currency, m.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Usage: daily hours (30d) + top 10 users */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.75rem' }}>
            <div style={cardStyle}>
              <h3 style={sectionTitleStyle}>Meeting Hours / Day (Last 30 Days)</h3>
              {stats.daily_usage.length === 0 ? (
                <p style={subStyle}>No meeting usage recorded in the last 30 days.</p>
              ) : (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: '120px', paddingTop: '0.5rem' }}>
                  {stats.daily_usage.map((d) => {
                    const pct = Math.max(6, Math.round((d.meeting_hours / maxDailyHours) * 100));
                    return (
                      <div
                        key={d.day}
                        title={`${d.day}: ${d.meeting_hours.toFixed(2)} h (${d.segments} segments)`}
                        style={{
                          flex: 1,
                          minWidth: '6px',
                          height: `${pct}%`,
                          background: '#38bdf8',
                          borderRadius: '3px 3px 0 0',
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            <div style={cardStyle}>
              <h3 style={sectionTitleStyle}>Top 10 Users (by Minutes)</h3>
              {stats.top_users.length === 0 ? (
                <p style={subStyle}>No user minutes billed yet.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
                      <th style={thStyle}>User</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Minutes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.top_users.map((u) => (
                      <tr key={u.user_id} style={{ borderBottom: '1px solid #1e293b' }}>
                        <td style={tdStyle}>{u.email}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {u.minutes_used.toFixed(1)} min
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Company trials */}
          <div style={cardStyle}>
            <h3 style={sectionTitleStyle}>Company Trials</h3>
            {!stats.company_trials || stats.company_trials.length === 0 ? (
              <p style={subStyle}>No company trial submissions yet.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
                      <th style={thStyle}>Company</th>
                      <th style={thStyle}>Number</th>
                      <th style={thStyle}>Status</th>
                      <th style={thStyle}>Date</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Minutes used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.company_trials.map((ct) => (
                      <tr key={ct.id} style={{ borderBottom: '1px solid #1e293b' }}>
                        <td style={tdStyle}>{ct.company_name}</td>
                        <td style={{ ...tdStyle, fontVariantNumeric: 'tabular-nums' }}>{ct.reg_no_raw}</td>
                        <td style={tdStyle}>
                          <span
                            style={{
                              padding: '0.12rem 0.45rem',
                              borderRadius: '999px',
                              fontSize: '0.76rem',
                              fontWeight: 600,
                              background:
                                ct.status === 'approved'
                                  ? 'rgba(16,185,129,0.2)'
                                  : ct.status === 'pending'
                                    ? 'rgba(245,158,11,0.2)'
                                    : 'rgba(239,68,68,0.2)',
                              color:
                                ct.status === 'approved'
                                  ? '#6ee7b7'
                                  : ct.status === 'pending'
                                    ? '#fcd34d'
                                    : '#fca5a5',
                            }}
                          >
                            {ct.status}
                          </span>
                        </td>
                        <td style={tdStyle}>{ct.created_at.slice(0, 10)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {ct.minutes_used.toFixed(1)} min
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: '10px',
  padding: '0.85rem 1rem',
};

const labelStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  color: '#94a3b8',
  marginBottom: '0.25rem',
};

const bigNumStyle: React.CSSProperties = {
  fontSize: '1.35rem',
  fontWeight: 700,
  fontVariantNumeric: 'tabular-nums',
};

const subStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  color: '#94a3b8',
  marginTop: '0.15rem',
};

const sectionTitleStyle: React.CSSProperties = {
  margin: '0 0 0.6rem',
  fontSize: '0.92rem',
  fontWeight: 600,
};

const thStyle: React.CSSProperties = {
  padding: '0.35rem 0.25rem',
  fontWeight: 600,
};

const tdStyle: React.CSSProperties = {
  padding: '0.4rem 0.25rem',
};
