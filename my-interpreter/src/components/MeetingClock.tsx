import { useEffect, useState } from 'react';

function clock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function left(totalSec: number): string {
  const min = Math.max(0, Math.floor(totalSec / 60));
  if (min >= 60) return `${Math.floor(min / 60)} h ${min % 60} min`;
  return `${min} min`;
}

/** Meeting timer plus the time still left on the plan; counts live while a meeting runs. */
export function MeetingClock({
  startedAtMs,
  balanceAtStartSec,
}: {
  startedAtMs: number;
  /** null = owner / unlimited / unknown: show only the timer. */
  balanceAtStartSec: number | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const elapsed = (now - startedAtMs) / 1000;
  const remaining = balanceAtStartSec == null ? null : balanceAtStartSec - elapsed;
  const low = remaining != null && remaining < 600;
  return (
    <div className="app__meeting-clock" data-testid="meeting-clock" role="timer">
      <span className="app__meeting-clock-time" data-testid="meeting-clock-time">⏱ {clock(elapsed)}</span>
      {remaining != null && (
        <span
          className={`app__meeting-clock-left${low ? ' app__meeting-clock-left--low' : ''}`}
          data-testid="meeting-clock-left"
        >
          Time left on your plan: {left(remaining)}
        </span>
      )}
    </div>
  );
}
