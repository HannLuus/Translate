import { useCallback, useEffect, useRef, useState } from 'react';
import { generateMeetingMinutes, normalizeMinutes } from '../api';
import { useI18n } from '../i18n';
import { formatUserError } from '../lib/errorMessages';
import type { MeetingMinutesResult, TranslationSegment } from '../types';
import {
  buildMinutesSpeechText,
  conversationSpeechText,
  formatConversationDownload,
  formatExecutiveSummaryDownload,
  getActionItemRows,
  type SavedSegmentRow,
} from '../lib/meetingFormat';
import { addRoomPeople, applyRoomVoices, type RoomVoicesJob } from '../lib/roomVoices';
import { findMeetingSearchHit, splitHighlightParts } from '../lib/meetingSearch';
import {
  deleteSavedMeeting,
  listSavedMeetings,
  searchSavedMeetings,
  updateSavedMeeting,
  type SavedMeetingRow,
} from '../services/meetingsDb';
import { useSpeechPlayer, SPEECH_SPEEDS } from '../useSpeechPlayer';
import { ActionItemsTable } from './ActionItemsTable';
import { MeetingRecord } from './MeetingRecord';
import { RoomVoicesPanel } from './RoomVoicesPanel';
import { MinutesDownloadButtons } from './MinutesDownloadButtons';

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
  onContinue?: (meeting: SavedMeetingRow) => void;
  /** Business background and glossary, so names and terms come out right in the transcript. */
  baseContext?: string;
  /** Open this meeting straight away. */
  initialMeetingId?: string | null;
  /** People the organiser already knows, for naming room voices. */
  knownPeople?: { id: string; name: string; position?: string | null; department?: string | null }[];
};

export function SavedMeetingsPanel({
  onClose,
  onContinue,
  baseContext,
  initialMeetingId,
  knownPeople = [],
}: Props) {
  const { lang, t } = useI18n();
  const [meetings, setMeetings] = useState<SavedMeetingRow[]>([]);
  const [selected, setSelected] = useState<SavedMeetingRow | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [highlightSegIdx, setHighlightSegIdx] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const segListRef = useRef<HTMLDivElement | null>(null);
  const {
    toggle: toggleSpeech,
    stop: stopSpeech,
    activeSource: speechSource,
    status: speechStatus,
    playbackRate,
    setPlaybackRate,
  } = useSpeechPlayer();

  const openFirstRef = useRef(initialMeetingId ?? null);
  const load = useCallback(async (keepId?: string, query = '') => {
    setSearching(Boolean(query.trim()));
    try {
      const rows = query.trim()
        ? await searchSavedMeetings(query)
        : await listSavedMeetings();
      setMeetings(rows);
      const openId = keepId ?? openFirstRef.current;
      openFirstRef.current = null;
      if (openId) {
        setSelected(rows.find((r) => r.id === openId) ?? null);
      }
      setError(null);
    } catch (e) {
      setError(formatUserError(e, 'general', lang));
    } finally {
      setSearching(false);
    }
  }, [lang]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(undefined, searchQuery);
    }, searchQuery.trim() ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [load, searchQuery]);

  useEffect(() => {
    setEditTitle(selected?.title ?? '');
  }, [selected?.id, selected?.title]);

  useEffect(() => {
    if (!selected || highlightSegIdx == null) return;
    const container = segListRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`[data-segment-index="${highlightSegIdx}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selected, highlightSegIdx]);

  const saveTitle = async () => {
    if (!selected) return;
    const trimmed = editTitle.trim();
    if (!trimmed || trimmed === selected.title) return;
    setSavingTitle(true);
    try {
      await updateSavedMeeting(selected.id, { title: trimmed });
      await load(selected.id, searchQuery);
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
    await load(undefined, searchQuery);
  };

  const minutes: MeetingMinutesResult | null = selected?.minutes
    ? normalizeMinutes(selected.minutes)
    : null;
  const keepTranscript = async (id: string, next: MeetingMinutesResult) => {
    const patch = (m: SavedMeetingRow) => (m.id === id ? { ...m, minutes: next } : m);
    setMeetings((rows) => rows.map(patch));
    setSelected((m) => (m ? patch(m) : m));
    await updateSavedMeeting(id, { minutes: next }).catch(() => undefined);
  };
  const nameRoomVoices = async (meeting: SavedMeetingRow, jobs: RoomVoicesJob[]) => {
    const show = (next: SavedMeetingRow) => {
      setMeetings((rows) => rows.map((m) => (m.id === next.id ? next : m)));
      setSelected((m) => (m?.id === next.id ? next : m));
    };
    const snapshot = addRoomPeople(meeting.people_snapshot, jobs, knownPeople);
    const lines = applyRoomVoices(meeting.segments ?? [], jobs);
    // The old transcript has the old names; it is made again at the next download.
    const oldMinutes = meeting.minutes ? { ...meeting.minutes, readableTranscript: undefined } : null;
    const named = { ...meeting, segments: lines, people_snapshot: snapshot, minutes: oldMinutes };
    await updateSavedMeeting(meeting.id, { segmentRows: lines, people_snapshot: snapshot, minutes: oldMinutes });
    show(named);
    const people = snapshot.people.map((p) => (p.position ? `${p.name} (${p.position})` : p.name)).join(', ');
    const context = [baseContext, `Attendees: ${people}`].filter(Boolean).join('\n\n');
    const next = await generateMeetingMinutes('', context, lines.filter((l) => l.english?.trim()), snapshot.attendanceBlock);
    if (snapshot.attendanceBlock) next.attendanceBlock = snapshot.attendanceBlock;
    await updateSavedMeeting(meeting.id, { minutes: next });
    show({ ...named, minutes: next });
  };
  const attendeeText = (selected?.people_snapshot?.people ?? [])
    .map((p) => (p.position ? `${p.name} (${p.position})` : p.name))
    .join(', ');
  const actionRows = getActionItemRows(minutes);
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
          <>
            <div className="saved-meetings__search">
              <input
                type="search"
                className="saved-meetings__search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('savedMeetingsSearchPlaceholder')}
                aria-label={t('savedMeetingsSearchPlaceholder')}
              />
              {searchQuery.trim() && (
                <button
                  type="button"
                  className="app__btn app__btn--secondary app__btn--compact"
                  onClick={() => setSearchQuery('')}
                >
                  {t('clearSearch')}
                </button>
              )}
            </div>

            <ul className="saved-meetings__list">
              {meetings.length === 0 && (
                <li className="saved-meetings__empty">
                  <strong>
                    {searchQuery.trim()
                      ? (searching ? t('loading') : t('savedMeetingsNoMatches'))
                      : t('savedMeetingsEmptyTitle')}
                  </strong>
                  {!searchQuery.trim() && <p>{t('savedMeetingsEmptyDesc')}</p>}
                </li>
              )}
              {meetings.map((m) => {
                const { dateStr, rangeStr, durStr } = formatMeetingRow(m);
                const hit = searchQuery.trim() ? findMeetingSearchHit(m, searchQuery) : null;
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="saved-meetings__item"
                      onClick={() => {
                        stopSpeech();
                        setHighlightSegIdx(hit?.segmentIndex ?? null);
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
                      {hit && (
                        <span className="saved-meetings__hit">
                          {splitHighlightParts(hit.snippet, searchQuery).map((part, idx) =>
                            part.match ? (
                              <mark key={idx} className="saved-meetings__mark">{part.text}</mark>
                            ) : (
                              <span key={idx}>{part.text}</span>
                            ),
                          )}
                        </span>
                      )}
                    </button>
                    {onContinue && (
                      <button
                        type="button"
                        className="app__btn app__btn--secondary app__btn--compact saved-meetings__continue"
                        data-testid={`continue-meeting-${m.id}`}
                        onClick={() => onContinue(m)}
                      >
                        {t('continueThisMeeting')}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="saved-meetings__detail" ref={segListRef}>
            <div className="saved-meetings__detail-top">
              <button
                type="button"
                className="app__btn app__btn--secondary app__btn--compact"
                onClick={() => {
                  stopSpeech();
                  setHighlightSegIdx(null);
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
              {onContinue && (
                <button
                  type="button"
                  className="app__btn app__btn--start app__btn--compact"
                  data-testid="continue-meeting-detail"
                  onClick={() => onContinue(selected)}
                >
                  {t('continueThisMeeting')}
                </button>
              )}
              {minutes && (
                <>
                  <MinutesDownloadButtons
                    compact
                    minutes={minutes}
                    title={selected.title}
                    startedAt={selected.created_at}
                    durationSeconds={selected.recording_seconds_used}
                    people={selected.people_snapshot?.people}
                    attendanceBlock={minutes.attendanceBlock || selected.people_snapshot?.attendanceBlock}
                    transcriptLines={(selected.segments ?? []).filter((s) => s.english?.trim())}
                    meetingContext={[baseContext, attendeeText && `Attendees: ${attendeeText}`].filter(Boolean).join('\n\n')}
                    onTranscriptReady={(next) => void keepTranscript(selected.id, next)}
                  />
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

            {selected.segments?.some((s) => s.speaker) && (
              <RoomVoicesPanel
                key={selected.id}
                meetingId={selected.id}
                knownNames={[...new Set([...knownPeople, ...(selected.people_snapshot?.people ?? [])].map((p) => p.name.trim()).filter(Boolean))].sort()}
                onNamed={(jobs) => nameRoomVoices(selected, jobs)}
              />
            )}

            {minutes && (
              <div className="saved-meetings__minutes">
                {(minutes.attendanceBlock || selected?.people_snapshot?.attendanceBlock) && (
                  <p className="app__clean-summary" data-testid="saved-minutes-attendance">
                    {minutes.attendanceBlock || selected?.people_snapshot?.attendanceBlock}
                  </p>
                )}
                <div className="app__clean-summary-wrap">
                  <label className="app__clean-label">Summary</label>
                  <p className="app__clean-summary">{minutes.executiveSummary || '(No summary)'}</p>
                </div>

                {minutes.decisions.length > 0 && (
                  <div className="app__clean-summary-wrap">
                    <label className="app__clean-label">Decisions</label>
                    <ul className="app__clean-keypoints">
                      {minutes.decisions.map((d, i) => (
                        <li key={`sd-${i}`}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {actionRows.length > 0 && (
                  <div className="app__clean-summary-wrap">
                    <label className="app__clean-label">Action items</label>
                    <ActionItemsTable items={actionRows} />
                  </div>
                )}

                {minutes.openQuestions.length > 0 && (
                  <div className="app__clean-summary-wrap">
                    <label className="app__clean-label">Open questions</label>
                    <ul className="app__clean-keypoints">
                      {minutes.openQuestions.map((q, i) => (
                        <li key={`sq-${i}`}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {minutes.chronologicalRecord && (
                  <div className="app__clean-summary-wrap">
                    <label className="app__clean-label">Record of the meeting</label>
                    <MeetingRecord text={minutes.chronologicalRecord} />
                  </div>
                )}
              </div>
            )}

            {segments.length > 0 && (
              <div className="saved-meetings__transcript">
                <label className="app__clean-label">Transcript</label>
                <div className="saved-meetings__segments">
                  {segments.map((seg) => {
                    const segKey = seg.segmentIndex ?? seg.id;
                    const isHit = highlightSegIdx != null && segKey === highlightSegIdx;
                    return (
                      <div
                        key={seg.id}
                        data-segment-index={segKey}
                        className={`saved-meetings__segment${isHit ? ' saved-meetings__segment--highlight' : ''}`}
                      >
                        <div className="saved-meetings__segment-en">
                          {seg.speaker && seg.speaker !== 'them' && <strong>{seg.speaker === 'you' ? 'You' : seg.speaker}: </strong>}
                          {seg.text}
                        </div>
                        {seg.burmeseText && (
                          <div className="saved-meetings__segment-my">{seg.burmeseText}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
