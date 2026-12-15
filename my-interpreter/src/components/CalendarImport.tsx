import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import {
  applyHonorific,
  extractCompaniesFromEmails,
  getActiveHonorific,
  HONORIFICS,
  resolveAttendeeName,
} from '../lib/burmeseNames';
import { parseIcsInviteText } from '../lib/icsClient';
import {
  disconnectCalendar,
  fetchBurmeseNames,
  fetchCalendarEvents,
  getCalendarStatus,
  startCalendarOAuth,
  type CalendarEventItem,
  type CalendarProviderName,
  type CalendarStatusResponse,
} from '../services/calendarApi';
import type { DirectoryEntry } from '../types';

export type CalendarImportResult = {
  targetMode: 'active' | 'new';
  title: string;
  agenda: string;
  joinUrl?: string;
  people: DirectoryEntry[];
  companiesLine?: string;
};

type ReviewPerson = {
  key: string;
  email: string;
  name: string;
  burmeseName: string;
  guessedFromEmail: boolean;
  selected: boolean;
};

interface Props {
  disabled?: boolean;
  isSignedIn: boolean;
  userEmail?: string;
  activeProfileName: string;
  onApply: (result: CalendarImportResult) => void;
}

function formatEventWhen(ev: CalendarEventItem): string {
  try {
    if (ev.allDay) {
      const d = new Date(`${ev.start}T00:00:00`);
      return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    }
    const d = new Date(ev.start);
    const today = new Date();
    const isToday =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (isToday) return `Today, ${time}`;
    const day = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    return `${day}, ${time}`;
  } catch {
    return ev.start;
  }
}

export function CalendarImport({
  disabled,
  isSignedIn,
  userEmail,
  activeProfileName,
  onApply,
}: Props) {
  const { t } = useI18n();
  const [status, setStatus] = useState<CalendarStatusResponse | null>(null);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [connecting, setConnecting] = useState<CalendarProviderName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPasteIcs, setShowPasteIcs] = useState(false);
  const [icsPasteText, setIcsPasteText] = useState('');
  const [dragOver, setDragOver] = useState(false);

  // Review state
  const [reviewEvent, setReviewEvent] = useState<CalendarEventItem | null>(null);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewAgenda, setReviewAgenda] = useState('');
  const [reviewPeople, setReviewPeople] = useState<ReviewPerson[]>([]);
  const [targetMode, setTargetMode] = useState<'active' | 'new'>('active');
  const [loadingBurmese, setLoadingBurmese] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshStatusAndEvents() {
    if (!isSignedIn) return;
    try {
      const st = await getCalendarStatus();
      setStatus(st);
      if (st.linked.length > 0) {
        setLoadingEvents(true);
        const res = await fetchCalendarEvents();
        setEvents(res.events);
      } else {
        setEvents([]);
      }
    } catch (err) {
      // Non-fatal if calendar function is not deployed yet
      console.warn('[CalendarImport] status/events:', err);
    } finally {
      setLoadingEvents(false);
    }
  }

  useEffect(() => {
    refreshStatusAndEvents();
  }, [isSignedIn]);

  async function handleConnect(provider: CalendarProviderName) {
    setError(null);
    setConnecting(provider);
    try {
      const { url } = await startCalendarOAuth(provider);
      window.location.href = url;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setConnecting(null);
    }
  }

  async function handleDisconnect(provider: CalendarProviderName) {
    setError(null);
    try {
      await disconnectCalendar(provider);
      await refreshStatusAndEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function handleIcsContent(rawText: string) {
    setError(null);
    setAppliedBanner(null);
    try {
      const parsed = parseIcsInviteText(rawText, userEmail);
      if (parsed.length === 0) {
        setError(t('calIcsNoEvents'));
        return;
      }
      setEvents(parsed);
      setShowPasteIcs(false);
      setIcsPasteText('');
      if (parsed.length === 1) {
        void openReview(parsed[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('calIcsInvalid'));
    }
  }

  async function handleIcsFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    handleIcsContent(text);
  }

  async function openReview(ev: CalendarEventItem) {
    setError(null);
    setAppliedBanner(null);
    setReviewEvent(ev);
    setReviewTitle(ev.title);
    setReviewAgenda(ev.agenda);

    const people: ReviewPerson[] = ev.people.map((p, i) => {
      const resolved = resolveAttendeeName(p.email, p.name);
      return {
        key: `${p.email}-${i}`,
        email: p.email,
        name: resolved.name,
        burmeseName: '',
        guessedFromEmail: resolved.guessedFromEmail,
        selected: true,
      };
    });
    setReviewPeople(people);

    if (isSignedIn && people.length > 0) {
      setLoadingBurmese(true);
      try {
        const res = await fetchBurmeseNames(people.map((p) => p.name));
        setReviewPeople((prev) =>
          prev.map((person, idx) => ({
            ...person,
            burmeseName: res.items[idx]?.burmese || person.burmeseName,
          })),
        );
      } catch {
        // Optional AI step: user can still save or type Burmese names manually
      } finally {
        setLoadingBurmese(false);
      }
    }
  }

  function handleSaveReview() {
    if (!reviewEvent) return;
    const chosen = reviewPeople.filter((p) => p.selected && p.name.trim());
    const companies = extractCompaniesFromEmails(chosen.map((p) => p.email));
    const companiesLine = companies.length > 0 ? `Companies in this meeting: ${companies.join(', ')}` : undefined;

    const dirPeople: DirectoryEntry[] = chosen.map((p, idx) => ({
      id: idx + 1,
      name: p.name.trim(),
      category: 'person',
      email: p.email,
      burmeseName: p.burmeseName.trim() || undefined,
      active: true,
    }));

    onApply({
      targetMode,
      title: reviewTitle.trim() || reviewEvent.title,
      agenda: reviewAgenda.trim(),
      joinUrl: reviewEvent.joinUrl,
      people: dirPeople,
      companiesLine,
    });

    const summary = t('calAddedSummary').replace('{count}', String(dirPeople.length));
    setAppliedBanner(summary);
    setReviewEvent(null);
  }

  const msLink = status?.linked.find((l) => l.provider === 'microsoft');
  const googleLink = status?.linked.find((l) => l.provider === 'google');

  return (
    <section
      className={`cal-import${dragOver ? ' cal-import--drag' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleIcsFile(file);
      }}
      aria-label={t('calImportTitle')}
    >
      <div className="cal-import__head">
        <div>
          <h3 className="cal-import__title">{t('calImportTitle')}</h3>
          <p className="cal-import__privacy">{t('calPrivacyLine')}</p>
        </div>
        <div className="cal-import__actions">
          {status?.microsoft && !msLink && (
            <button
              type="button"
              className="app__btn app__btn--secondary cal-import__btn"
              onClick={() => void handleConnect('microsoft')}
              disabled={disabled || connecting !== null}
            >
              {connecting === 'microsoft' ? t('calConnecting') : t('calConnectOutlook')}
            </button>
          )}
          {msLink && (
            <div className="cal-import__linked-chip">
              <span>Outlook: {msLink.account_email || 'connected'}</span>
              <button
                type="button"
                className="app__glossary-btn app__glossary-btn--cancel"
                onClick={() => void handleDisconnect('microsoft')}
                disabled={disabled}
              >
                {t('calDisconnect')}
              </button>
            </div>
          )}

          {status?.google && !googleLink && (
            <button
              type="button"
              className="app__btn app__btn--secondary cal-import__btn"
              onClick={() => void handleConnect('google')}
              disabled={disabled || connecting !== null}
            >
              {connecting === 'google' ? t('calConnecting') : t('calConnectGoogle')}
            </button>
          )}
          {googleLink && (
            <div className="cal-import__linked-chip">
              <span>Google: {googleLink.account_email || 'connected'}</span>
              <button
                type="button"
                className="app__glossary-btn app__glossary-btn--cancel"
                onClick={() => void handleDisconnect('google')}
                disabled={disabled}
              >
                {t('calDisconnect')}
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".ics,text/calendar"
            style={{ display: 'none' }}
            onChange={(e) => {
              void handleIcsFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="app__btn app__btn--secondary cal-import__btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled}
          >
            {t('calUploadIcs')}
          </button>
          <button
            type="button"
            className="app__glossary-btn app__glossary-btn--edit"
            onClick={() => setShowPasteIcs((v) => !v)}
            disabled={disabled}
          >
            {t('calPasteIcs')}
          </button>
        </div>
      </div>

      {showPasteIcs && (
        <div className="cal-import__paste">
          <textarea
            className="app__context-input cal-import__paste-box"
            value={icsPasteText}
            onChange={(e) => setIcsPasteText(e.target.value)}
            placeholder={t('calPastePlaceholder')}
            rows={4}
            disabled={disabled}
          />
          <div className="cal-import__paste-actions">
            <button
              type="button"
              className="app__glossary-btn app__glossary-btn--add"
              onClick={() => handleIcsContent(icsPasteText)}
              disabled={disabled || !icsPasteText.trim()}
            >
              {t('calReadInvite')}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="cal-import__error" role="alert">
          {error}
        </div>
      )}

      {appliedBanner && (
        <div className="cal-import__banner" role="status">
          {appliedBanner}
        </div>
      )}

      {loadingEvents && <p className="cal-import__hint">{t('calLoadingMeetings')}</p>}

      {!reviewEvent && events.length > 0 && (
        <div className="cal-import__events">
          <div className="cal-import__events-label">{t('calUpcomingLabel')}</div>
          <ul className="cal-import__event-list">
            {events.map((ev) => (
              <li key={ev.id}>
                <button
                  type="button"
                  className="cal-import__event-row"
                  onClick={() => void openReview(ev)}
                  disabled={disabled}
                >
                  <span className="cal-import__event-title">{ev.title}</span>
                  <span className="cal-import__event-meta">
                    {formatEventWhen(ev)} · {ev.people.length} {t('calPeopleCount')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {reviewEvent && (
        <div className="cal-import__review">
          <div className="cal-import__review-head">
            <strong>
              {t('calAddedSummary').replace(
                '{count}',
                String(reviewPeople.filter((p) => p.selected).length),
              )}
            </strong>
            <button
              type="button"
              className="app__glossary-btn app__glossary-btn--cancel"
              onClick={() => setReviewEvent(null)}
            >
              {t('calBackToList')}
            </button>
          </div>

          <div className="cal-import__target-row">
            <label className="cal-import__radio">
              <input
                type="radio"
                name="cal-target-mode"
                checked={targetMode === 'active'}
                onChange={() => setTargetMode('active')}
              />
              <span>
                {t('calTargetActive')} ({activeProfileName})
              </span>
            </label>
            <label className="cal-import__radio">
              <input
                type="radio"
                name="cal-target-mode"
                checked={targetMode === 'new'}
                onChange={() => setTargetMode('new')}
              />
              <span>{t('calTargetNew')}</span>
            </label>
          </div>

          <div className="cal-import__review-fields">
            <input
              type="text"
              className="scenario-modal__subject-input"
              value={reviewTitle}
              onChange={(e) => setReviewTitle(e.target.value)}
              aria-label="Meeting subject"
            />
            {reviewEvent.joinUrl && (
              <div className="cal-import__join-link">
                <span>{t('calJoinLink')}: </span>
                <a href={reviewEvent.joinUrl} target="_blank" rel="noopener noreferrer">
                  {reviewEvent.joinUrl}
                </a>
              </div>
            )}
            <textarea
              className="app__context-input cal-import__agenda-input"
              value={reviewAgenda}
              onChange={(e) => setReviewAgenda(e.target.value)}
              placeholder={t('calAgendaPlaceholder')}
              rows={3}
            />
          </div>

          {loadingBurmese && (
            <p className="cal-import__hint">{t('calFetchingBurmese')}</p>
          )}

          {reviewPeople.length > 0 && (
            <ul className="cal-import__people-list">
              {reviewPeople.map((person, idx) => {
                const activeHon = getActiveHonorific(person.name);
                return (
                  <li key={person.key} className="cal-import__person-row">
                    <input
                      type="checkbox"
                      checked={person.selected}
                      onChange={(e) =>
                        setReviewPeople((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, selected: e.target.checked } : p)),
                        )
                      }
                      aria-label={`Include ${person.name}`}
                    />
                    <div className="cal-import__person-main">
                      <div className="cal-import__person-top">
                        <input
                          type="text"
                          className="app__glossary-input cal-import__name-input"
                          value={person.name}
                          onChange={(e) =>
                            setReviewPeople((prev) =>
                              prev.map((p, i) =>
                                i === idx
                                  ? { ...p, name: e.target.value, guessedFromEmail: false }
                                  : p,
                              ),
                            )
                          }
                          aria-label="Person name"
                        />
                        {person.guessedFromEmail && (
                          <span className="cal-import__guessed-badge">{t('calGuessedBadge')}</span>
                        )}
                        <div className="cal-import__hon-chips">
                          {HONORIFICS.map((hon) => (
                            <button
                              key={hon}
                              type="button"
                              className={`cal-import__hon-chip${
                                activeHon === hon ? ' cal-import__hon-chip--active' : ''
                              }`}
                              onClick={() =>
                                setReviewPeople((prev) =>
                                  prev.map((p, i) =>
                                    i === idx ? { ...p, name: applyHonorific(p.name, hon) } : p,
                                  ),
                                )
                              }
                            >
                              {hon}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="cal-import__person-sub">
                        <input
                          type="text"
                          className="app__glossary-input cal-import__my-input"
                          value={person.burmeseName}
                          onChange={(e) =>
                            setReviewPeople((prev) =>
                              prev.map((p, i) =>
                                i === idx ? { ...p, burmeseName: e.target.value } : p,
                              ),
                            )
                          }
                          placeholder={t('calBurmesePlaceholder')}
                          aria-label={`Burmese spelling for ${person.name}`}
                        />
                        <span className="cal-import__person-email">{person.email}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {(() => {
            const companies = extractCompaniesFromEmails(
              reviewPeople.filter((p) => p.selected).map((p) => p.email),
            );
            if (!companies.length) return null;
            return (
              <p className="cal-import__companies">
                Companies in this meeting: {companies.join(', ')}
              </p>
            );
          })()}

          <div className="cal-import__review-actions">
            <button
              type="button"
              className="app__btn app__btn--start app__btn--compact"
              onClick={handleSaveReview}
              disabled={disabled}
            >
              {t('calApplyBtn')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
