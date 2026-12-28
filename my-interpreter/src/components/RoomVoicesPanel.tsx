import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { RoomVoicesJob } from '../lib/roomVoices';
import {
  listRoomDevices, listRoomVoices, requestRoomVoices, saveRoomVoiceNames, type RoomDevice,
} from '../services/roomVoicesDb';

type Props = {
  meetingId: string;
  /** Names to choose from while typing. */
  knownNames: string[];
  /** Puts the names in the meeting and writes the minutes again. */
  onNamed: (jobs: RoomVoicesJob[]) => Promise<void>;
};

/** Several people in one meeting room on one computer: separate the voices, then give each voice a name. */
export function RoomVoicesPanel({ meetingId, knownNames, onNamed }: Props) {
  const { t } = useI18n();
  const [devices, setDevices] = useState<RoomDevice[]>([]);
  const [jobs, setJobs] = useState<RoomVoicesJob[]>([]);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState('');
  const [names, setNames] = useState<Record<string, Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const refresh = useCallback(async () => {
    const next = await listRoomVoices(meetingId);
    setJobs(next);
    setNames((prev) => Object.fromEntries(next.map((j) => [j.id, prev[j.id] ?? j.names ?? {}])));
    return next;
  }, [meetingId]);

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const list = await listRoomDevices(meetingId);
        if (gone) return;
        setDevices(list);
        if (list.length && (await refresh()).length && !gone) setOpen(true);
      } catch {
        /* not a bot meeting, or offline: the panel simply stays away */
      }
    })();
    return () => {
      gone = true;
    };
  }, [meetingId, refresh]);

  const waiting = jobs.some((j) => j.status === 'queued' || j.status === 'working');
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void refresh().catch(() => undefined), 6000);
    return () => window.clearInterval(timer);
  }, [waiting, refresh]);

  if (devices.length === 0) return null;
  const key = (d: { bot_meeting_id: string; participant_id: number }) => `${d.bot_meeting_id}:${d.participant_id}`;
  const free = devices.filter((d) => !jobs.some((j) => key(j) === key(d) && j.status !== 'failed'));
  const done = jobs.filter((j) => j.status === 'done' && j.result);
  const selected = free.find((d) => key(d) === chosen) ?? free[0];

  const start = async () => {
    if (!selected) return;
    setMessage(null);
    try {
      await requestRoomVoices(selected);
      await refresh();
    } catch {
      setMessage({ text: t('roomVoicesError'), bad: true });
    }
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const named = jobs.map((j) => ({ ...j, names: names[j.id] ?? {} }));
      for (const j of named) if (j.status === 'done') await saveRoomVoiceNames(j.id, j.names);
      setJobs(named);
      await onNamed(named.filter((j) => j.status === 'done'));
      setMessage({ text: t('roomVoicesSaved') });
    } catch {
      setMessage({ text: t('roomVoicesMinutesError'), bad: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="room-voices" data-testid="room-voices">
      <button type="button" className="room-voices__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <strong>{t('roomVoicesTitle')}</strong>
        <span aria-hidden>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="room-voices__body">
          <p>{t('roomVoicesHow')}</p>

          {free.length > 0 && (
            <div className="room-voices__pick">
              <label>
                {t('roomVoicesWhich')}
                <select value={selected ? key(selected) : ''} onChange={(e) => setChosen(e.target.value)} data-testid="room-voices-device">
                  {free.map((d) => (
                    <option key={key(d)} value={key(d)}>
                      {d.name} ({d.lines} {t('roomVoicesLines')})
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="app__btn app__btn--primary app__btn--compact" onClick={() => void start()} data-testid="room-voices-start">
                {t('roomVoicesStart')}
              </button>
            </div>
          )}

          {jobs.map((job) => (
            <div key={job.id} className="room-voices__device">
              <h4>{job.device_name}</h4>
              {(job.status === 'queued' || job.status === 'working') && (
                <p role="status" data-testid="room-voices-working">{t('roomVoicesWorking')}</p>
              )}
              {job.status === 'failed' && <p className="auth-message">{job.detail || t('roomVoicesError')}</p>}
              {job.status === 'done' &&
                job.result?.voices.map((v) => (
                  <div key={v.id} className="room-voices__voice" data-testid={`room-voice-${v.id}`}>
                    <div className="room-voices__head">
                      <strong>{t('roomVoicesVoice')} {v.id}</strong>
                      <span>{v.lines} {t('roomVoicesLines')} · {Math.max(1, Math.round(v.seconds / 60))} min</span>
                    </div>
                    {v.clip && <audio controls preload="none" src={v.clip} />}
                    <ul>{v.samples.slice(0, 2).map((s, i) => <li key={i}>“{s.length > 170 ? `${s.slice(0, 170)}…` : s}”</li>)}</ul>
                    <input
                      type="text"
                      list={`room-names-${meetingId}`}
                      value={names[job.id]?.[v.id] ?? ''}
                      placeholder={t('roomVoicesName')}
                      aria-label={`${t('roomVoicesName')} ${v.id}`}
                      onChange={(e) => {
                        const value = e.target.value;
                        setNames((prev) => ({ ...prev, [job.id]: { ...prev[job.id], [v.id]: value } }));
                      }}
                    />
                  </div>
                ))}
            </div>
          ))}
          <datalist id={`room-names-${meetingId}`}>{knownNames.map((n) => <option key={n} value={n} />)}</datalist>

          {done.length > 0 && (
            <>
              <p className="app__desktop-hint">{t('roomVoicesSameName')}</p>
              <button
                type="button"
                className="app__btn app__btn--primary"
                disabled={saving || !done.some((j) => Object.values(names[j.id] ?? {}).some((n) => n.trim()))}
                onClick={() => void save()}
                data-testid="room-voices-save"
              >
                {saving ? t('roomVoicesSaving') : t('roomVoicesSave')}
              </button>
            </>
          )}
          {message && <p className={message.bad ? 'auth-message' : 'room-voices__ok'} role="status">{message.text}</p>}
        </div>
      )}
    </section>
  );
}
