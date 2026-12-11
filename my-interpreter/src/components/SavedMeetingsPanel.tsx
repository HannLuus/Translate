import { useCallback, useEffect, useState } from 'react';
import type { MeetingMinutesResult, TranslationSegment } from '../types';
import {
  buildMinutesSpeechText,
  conversationSpeechText,
  formatConversationDownload,
  formatExecutiveSummaryDownload,
  formatMinutesDownload,
  type SavedSegmentRow,
} from '../lib/meetingFormat';
import { deleteSavedMeeting, listSavedMeetings, type SavedMeetingRow } from '../services/meetingsDb';
import { useSpeechPlayer } from '../useSpeechPlayer';

function rowsToSegments(rows: SavedSegmentRow[]): TranslationSegment[] {
  return rows.map((r, i) => ({
    id: i + 1,
    segmentIndex: r.segmentIndex,
    text: r.english,
    burmeseText: r.burmese,
    shownAt: 0,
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
  const [meetings, setMeetings] = useState<SavedMeetingRow[]>([]);
  const [selected, setSelected] = useState<SavedMeetingRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const {
    toggle: toggleSpeech,
    stop: stopSpeech,
    activeSource: speechSource,
    status: speechStatus,
  } = useSpeechPlayer();

  const load = useCallback(async () => {
    try {
      setMeetings(await listSavedMeetings());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
        <h2>Saved meetings</h2>
        <button type="button" className="booking-panel__close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      {error && <p className="auth-message">{error}</p>}

      <div className="saved-meetings__layout">
        <ul className="saved-meetings__list">
          {meetings.length === 0 && <li className="booking-panel__hint">No saved meetings yet.</li>}
          {meetings.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className={selected?.id === m.id ? 'saved-meetings__item saved-meetings__item--active' : 'saved-meetings__item'}
                onClick={() => {
                  stopSpeech();
                  setSelected(m);
                }}
              >
                <strong>{m.title}</strong>
                <span>{new Date(m.created_at).toLocaleString()}</span>
              </button>
            </li>
          ))}
        </ul>

        {selected && (
          <div className="saved-meetings__detail">
            <h3>{selected.title}</h3>
            <p className="booking-panel__hint">
              Saved {new Date(selected.created_at).toLocaleString()}
              {selected.recording_seconds_used > 0
                ? ` · ${Math.round(selected.recording_seconds_used / 60)} min recorded`
                : ''}
            </p>

            {minutes ? (
              <>
                <button
                  type="button"
                  className="app__btn app__btn--secondary"
                  onClick={() => downloadText(`executive-summary-${selected.id}.txt`, formatExecutiveSummaryDownload(minutes))}
                >
                  Download executive summary
                </button>
                <button
                  type="button"
                  className="app__btn app__btn--secondary"
                  onClick={() => downloadText(`meeting-minutes-${selected.id}.txt`, formatMinutesDownload(minutes))}
                >
                  Download full minutes
                </button>
                <button
                  type="button"
                  className={`app__btn ${speechSource === 'saved-summary' ? 'app__btn--stop' : 'app__btn--listen'}`}
                  onClick={() => toggleSpeech('saved-summary', minutes.executiveSummary || 'No summary')}
                >
                  Listen to summary
                </button>
                <button
                  type="button"
                  className={`app__btn ${speechSource === 'saved-minutes' ? 'app__btn--stop' : 'app__btn--listen'}`}
                  onClick={() => toggleSpeech('saved-minutes', buildMinutesSpeechText(minutes))}
                >
                  {speechSource === 'saved-minutes' && speechStatus === 'playing' ? 'Stop minutes' : 'Listen to minutes'}
                </button>
              </>
            ) : (
              <p className="booking-panel__hint">Minutes were not generated for this meeting.</p>
            )}

            {segments.length > 0 && (
              <>
                <button
                  type="button"
                  className="app__btn app__btn--secondary"
                  onClick={() => downloadText(`conversation-${selected.id}.txt`, formatConversationDownload(segments))}
                >
                  Download conversation
                </button>
                <button
                  type="button"
                  className={`app__btn ${speechSource === 'saved-script' ? 'app__btn--stop' : 'app__btn--listen'}`}
                  onClick={() => toggleSpeech('saved-script', conversationSpeechText(segments))}
                >
                  Listen to conversation
                </button>
              </>
            )}

            <button type="button" className="app__btn app__btn--stop saved-meetings__delete" onClick={() => void remove(selected.id)}>
              Delete this meeting
            </button>
          </div>
        )}
      </div>
    </div>
  );
}