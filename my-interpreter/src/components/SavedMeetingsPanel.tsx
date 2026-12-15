import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { formatUserError } from '../lib/errorMessages';
import type { MeetingMinutesResult, TranslationSegment } from '../types';
import {
  buildMinutesSpeechText,
  conversationSpeechText,
  formatConversationDownload,
  formatExecutiveSummaryDownload,
  formatMinutesDownload,
  type SavedSegmentRow,
} from '../lib/meetingFormat';
import {
  deleteSavedMeeting,
  listSavedMeetings,
  updateSavedMeeting,
  type SavedMeetingRow,
} from '../services/meetingsDb';
import { SPEECH_SPEEDS, useSpeechPlayer } from '../useSpeechPlayer';

function formatMeetingRow(m: SavedMeetingRow): {
  dateStr: string;
  rangeStr: string;
  durStr: string;
} {
  const start = new Date(m.created_at);
  const updatedMs = new Date(m.updated_at).getTime();
  const recordedMs = (m.recording_seconds_used || 0) * 1000;
  const endMs = Math.max(start.getTime() + recordedMs, updatedMs);
  const end = new Date(endMs);

  const dateStr = start.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timeOpts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  const startTime = start.toLocaleTimeString(undefined, timeOpts);
  const endTime = end.toLocaleTimeString(undefined, timeOpts);

  const totalSec = Math.max(
    m.recording_seconds_used || 0,
    Math.round((endMs - start.getTime()) / 1000),
  );
  let durStr = '';
  if (totalSec >= 3600) {
    const h = Math.floor(totalSec / 3600);
    const mins = Math.round((totalSec % 3600) / 60);
    durStr = mins > 0 ? `${h}h ${mins}m` : `${h}h`;
  } else if (totalSec >= 60) {
    durStr = `${Math.round(totalSec / 60)} min`;
  } else if (totalSec > 0) {
    durStr = `${totalSec}s`;
  }

  const rangeStr = startTime === endTime ? startTime : `${startTime} – ${endTime}`;
  return { dateStr, rangeStr, durStr };
}

function formatMeetingMeta(m: SavedMeetingRow): string {
  const { dateStr, rangeStr, durStr } = formatMeetingRow(m);
  return durStr ? `${dateStr} · ${rangeStr} (${durStr})` : `${dateStr} · ${rangeStr}`;
}

function rowsToSegments(rows: SavedSegmentRow[]): TranslationSegment[] {
  return rows.map((r, i) => ({
    id: i + 1,
    segmentIndex: r.segmentIndex,
    text: r.english,
    burmeseText: r.burmese,
    shownAt: 0,
    speaker: r.speaker,
  }));
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

type Props = {
  onClose: () => void;
};

export function SavedMeetingsPanel({ onClose }: Props) {
  const { lang, t } = useI18n();
  const [meetings, setMeetings] = useState<SavedMeetingRow[]>([]);
  const [selected, setSelected] = useState<SavedMeetingRow | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    toggle: toggleSpeech,
    stop: stopSpeech,
    activeSource: speechSource,
    status: speechStatus,
    playbackRate,
    setPlaybackRate,
  } = useSpeechPlayer();

  const load = useCallback(async (keepId?: string) => {
    try {
      const rows = await listSavedMeetings();
      setMeetings(rows);
      if (keepId) {
        setSelected(rows.find((r) => r.id === keepId) ?? null);
      }
      setError(null);
    } catch (e) {
      setError(formatUserError(e, 'general', lang));
    }
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setEditTitle(selected?.title ?? '');
  }, [selected?.id, selected?.title]);

  const saveTitle = async () => {
    if (!selected) return;
    const trimmed = editTitle.trim();
    if (!trimmed || trimmed === selected.title) return;
    setSavingTitle(true);
    try {
      await updateSavedMeeting(selected.id, { title: trimmed });
      await load(selected.id);
    } catch (e) {
      setError(formatUserError(e, 'general', lang));
    } finally {
      setSavingTitle(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this saved meeting? This cannot be undone.')) return;
    stopSpeech();
    await deleteSavedMeeting(id);
    if (selected?.id === id) setSelected(null);
    await load();
  };

  const minutes = selected?.minutes as MeetingMinutesResult | null;
  const segments = selected ? rowsToSegments(selected.segments ?? []) : [];

  return (
    <div className="saved-meetings">
      <div className="booking-panel__header">
        <h2>{t('savedMeetingsTitle')}</h2>
        <button type="button" className="booking-panel__close" onClick={onClose} aria-label={t('close')}>
          ×
        </button>
      </div>
      {error && <p className="auth-message">{error}</p>}

      <div className="saved-meetings__layout">
        {!selected ? (
          <ul className="saved-meetings__list">
            {meetings.length === 0 && (
              <li className="saved-meetings__empty">
                <strong>{t('savedMeetingsEmptyTitle')}</strong>
                <p>{t('savedMeetingsEmptyDesc')}</p>
              </li>
            )}
            {meetings.map((m) => {
              const { dateStr, rangeStr, durStr } = formatMeetingRow(m);
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    className="saved-meetings__item"
                    onClick={() => {
                      stopSpeech();
                      setSelected(m);
                    }}
                  >
                    <span className="saved-meetings__row-title" title={m.title}>{m.title}</span>
                    <span className="saved-meetings__row-date">{dateStr}</span>
                    <span className="saved-meetings__row-time">
                      {rangeStr}{durStr ? ` (${durStr})` : ''}
                    </span>
                    <span className={`saved-meetings__row-badge${m.minutes ? ' saved-meetings__row-badge--ready' : ''}`}>
                      {m.minutes ? 'Summary ✓' : `${m.segments?.length ?? 0} segs`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="saved-meetings__detail">
            <div className="saved-meetings__detail-top">
              <button
                type="button"
                className="app__btn app__btn--secondary app__btn--compact"
                onClick={() => {
                  stopSpeech();
                  setSelected(null);
                }}
              >
                ← All meetings
              </button>
              <span className="booking-panel__hint">{formatMeetingMeta(selected)}</span>
            </div>

            <form
              className="saved-meetings__rename"
              onSubmit={(e) => {
                e.preventDefault();
                void saveTitle();
              }}
            >
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                aria-label="Meeting subject"
                placeholder="Meeting subject"
              />
              <button
                type="submit"
                className="app__btn app__btn--secondary app__btn--compact"
                disabled={savingTitle || !editTitle.trim() || editTitle.trim() === selected.title}
              >
                {savingTitle ? 'Saving…' : 'Rename'}
              </button>
            </form>

            <div className="speed-control" role="group" aria-label="Voice playback speed">
              <span className="speed-control__label">Voice speed:</span>
              {SPEECH_SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  className={`speed-control__btn${playbackRate === spd ? ' active' : ''}`}
                  onClick={() => setPlaybackRate(spd)}
                >
                  {spd}×
                </button>
              ))}
            </div>

            {!minutes && (
              <p className="booking-panel__hint">Minutes were not generated for this meeting.</p>
            )}

            <div className="saved-meetings__actions">
              {minutes && (
                <>
                  <button
                    type="button"
                    className={`app__btn app__btn--compact ${speechSource === 'saved-summary' ? 'app__btn--stop' : 'app__btn--listen'}`}
                    onClick={() => toggleSpeech('saved-summary', minutes.executiveSummary || 'No summary')}
                  >
                    {speechSource === 'saved-summary' && speechStatus === 'playing' ? 'Stop summary' : 'Listen summary'}
                  </button>
                  <button
                    type="button"
                    className={`app__btn app__btn--compact ${speechSource === 'saved-minutes' ? 'app__btn--stop' : 'app__btn--listen'}`}
                    onClick={() => toggleSpeech('saved-minutes', buildMinutesSpeechText(minutes))}
                  >
                    {speechSource === 'saved-minutes' && speechStatus === 'playing' ? 'Stop minutes' : 'Listen minutes'}
                  </button>
                </>
              )}
              {segments.length > 0 && (
                <button
                  type="button"
                  className={`app__btn app__btn--compact ${speechSource === 'saved-script' ? 'app__btn--stop' : 'app__btn--listen'}`}
                  onClick={() => toggleSpeech('saved-script', conversationSpeechText(segments))}
                >
                  {speechSource === 'saved-script' && speechStatus === 'playing' ? 'Stop conversation' : 'Listen conversation'}
                </button>
              )}
              {minutes && (
                <>
                  <button
                    type="button"
                    className="app__btn app__btn--secondary app__btn--compact"
                    onClick={() => downloadText(`executive-summary-${selected.id}.txt`, formatExecutiveSummaryDownload(minutes))}
                  >
                    Download summary
                  </button>
                  <button
                    type="button"
                    className="app__btn app__btn--secondary app__btn--compact"
                    onClick={() => downloadText(`meeting-minutes-${selected.id}.txt`, formatMinutesDownload(minutes))}
                  >
                    Download minutes
                  </button>
                </>
              )}
              {segments.length > 0 && (
                <button
                  type="button"
                  className="app__btn app__btn--secondary app__btn--compact"
                  onClick={() => downloadText(`conversation-${selected.id}.txt`, formatConversationDownload(segments))}
                >
                  Download conversation
                </button>
              )}
              <button
                type="button"
                className="app__btn app__btn--stop app__btn--compact"
                onClick={() => void remove(selected.id)}
              >
                Delete
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}