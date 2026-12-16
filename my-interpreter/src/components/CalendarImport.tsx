import { useEffect, useRef, useState } from 'react';
import { Check, Copy, HelpCircle, Mail, X } from 'lucide-react';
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
import {
  deleteInboxInvitation,
  inboxMeetingToCalendarEvent,
  INVITE_INBOX_ADDRESS,
  listInboxInvitations,
  markInboxInvitation,
  sortInboxMeetings,
  type InboxMeetingItem,
} from '../services/inviteInboxApi';
import type { DirectoryEntry } from '../types';
import { InviteHelpModal } from './InviteHelpModal';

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

function formatReceivedAgo(iso: string): string {
  try {
    const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (diffSec < 60) return 'received just now';
    const mins = Math.round(diffSec / 60);
    if (mins < 60) return `received ${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `received ${hrs} h ago`;
    const days = Math.round(hrs / 24);
    return `received ${days} d ago`;
  } catch {
    return '';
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

  // Invite inbox state
  const [inboxMeetings, setInboxMeetings] = useState<InboxMeetingItem[]>([]);
  const [copiedInboxAddr, setCopiedInboxAddr] = useState(false);
  const [showInviteHelp, setShowInviteHelp] = useState(false);
  const [inboxToast, setInboxToast] = useState<string | null>(null);
  const seenInboxIdsRef = useRef<Set<string> | null>(null);

  // Review state
  const [reviewEvent, setReviewEvent] = useState<CalendarEventItem | null>(null);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewAgenda, setReviewAgenda] = useState('');
  const [reviewPeople, setReviewPeople] = useState<ReviewPerson[]>([]);
  const [targetMode, setTargetMode] = useState<'active' | 'new'>('active');
  const [loadingBurmese, setLoadingBurmese] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshInbox(detectNew = false) {
    if (!isSignedIn) return;
    try {
      const res = await listInboxInvitations();
      const sorted = sortInboxMeetings(res.meetings || []);
      if (detectNew && seenInboxIdsRef.current) {
        const newlyArrived = sorted.find(
          (m) => !seenInboxIdsRef.current!.has(m.id) && m.status !== 'cancelled',
        );
        if (newlyArrived) {
          setInboxToast(
            t('inviteNewToast')
              .replace('{title}', newlyArrived.title || 'Meeting')
              .replace('{count}', String(newlyArrived.people?.length ?? 0)),
          );
          setTimeout(() => setInboxToast(null), 6000);
        }
      }
      seenInboxIdsRef.current = new Set(sorted.map((m) => m.id));
      setInboxMeetings(sorted);
    } catch {
      // Non-fatal if invite-inbox function is not deployed yet
    }
  }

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
    void refreshInbox(false);
    if (!isSignedIn) return;
    const timer = setInterval(() => {
      void refreshInbox(true);
    }, 20_000);
    return () => clearInterval(timer);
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
    if (reviewEvent.id.startsWith('inbox:')) {
      const inboxId = reviewEvent.id.slice('inbox:'.length);
      setInboxMeetings((prev) =>
        prev.map((m) => (m.id === inboxId ? { ...m, status: 'used' } : m)),
      );
      void markInboxInvitation(inboxId, 'used').catch(() => {});
    }
    setReviewEvent(null);
  }

  function handleCopyInboxAddress() {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(INVITE_INBOX_ADDRESS).then(() => {
        setCopiedInboxAddr(true);
        setTimeout(() => setCopiedInboxAddr(false), 2000);
      });
    }
  }

  async function handleDeleteInbox(id: string) {
    setInboxMeetings((prev) => prev.filter((m) => m.id !== id));
    try {
      await deleteInboxInvitation(id);
    } catch {
      // Ignore if offline
    }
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
      {/* First block: Send us your invitation */}
      <div className="invite-inbox-box" data-testid="invite-inbox-block">
        <div className="invite-inbox-box__head">
          <div>
            <h3 className="cal-import__title">{t('inviteBoxTitle')}</h3>
            <p className="invite-inbox-box__why">
              {t('inviteOneLineWhy')}{' '}
              <button
                type="button"
                className="invite-inbox-box__how-link"
                onClick={() => setShowInviteHelp(true)}
              >
                <HelpCircle size={14} aria-hidden />
                <span>{t('inviteHowLink')}</span>
              </button>
            </p>
          </div>
        </div>

        <div className="invite-inbox-box__addr-row">
          <code className="invite-inbox-box__email" data-testid="invite-inbox-address">
            {INVITE_INBOX_ADDRESS.split('@')[0]}
            <wbr />@{INVITE_INBOX_ADDRESS.split('@')[1]}
          </code>
          <div className="invite-inbox-box__addr-actions">
            <button
              type="button"
              className="app__btn app__btn--secondary cal-import__btn"
              onClick={handleCopyInboxAddress}
              disabled={disabled}
            >
              {copiedInboxAddr ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
              <span>{copiedInboxAddr ? t('inviteCopied') : t('inviteCopyBtn')}</span>
            </button>
            <a
              href={`mailto:${INVITE_INBOX_ADDRESS}?subject=Meeting%20invitation`}
              className="app__btn app__btn--secondary cal-import__btn invite-inbox-box__mailto"
            >
              <Mail size={14} aria-hidden />
              <span>{t('inviteOpenMailBtn')}</span>
            </a>
          </div>
        </div>

        {inboxToast && (
          <div className="invite-inbox-box__toast" role="status">
            {inboxToast}
          </div>
        )}

        {!reviewEvent && inboxMeetings.length > 0 && (
          <div className="cal-import__events" data-testid="invite-inbox-list">
            <div className="cal-import__events-label">{t('inviteListTitle')}</div>
            <ul className="cal-import__event-list">
              {inboxMeetings.map((m) => {
                const isCancelled = m.status === 'cancelled';
                const ev = inboxMeetingToCalendarEvent(m);
                return (
                  <li
                    key={m.id}
                    className={`cal-import__inbox-li${isCancelled ? ' cal-import__inbox-li--cancelled' : ''}`}
                  >
                    <button
                      type="button"
                      className="cal-import__event-row"
                      onClick={() => {
                        if (!isCancelled) void openReview(ev);
                      }}
                      disabled={disabled || isCancelled}
                    >
                      <span className="cal-import__event-title">
                        {m.title || '(no title)'}
                        {isCancelled && (
                          <span className="cal-import__cancelled-badge">
                            {' · '}
                            {t('inviteCancelledBadge')}
                          </span>
                        )}
                      </span>
                      <span className="cal-import__event-meta">
                        {m.starts_at ? formatEventWhen(ev) : ''}
                        {m.starts_at ? ' · ' : ''}
                        {(m.people || []).length} {t('calPeopleCount')}
                        {' · '}
                        {formatReceivedAgo(m.received_at)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="cal-import__inbox-del"
                      onClick={() => void handleDeleteInbox(m.id)}
                      aria-label={`${t('inviteDeleteBtn')} ${m.title}`}
                      disabled={disabled}
                    >
                      <X size={14} aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {showInviteHelp && <InviteHelpModal onClose={() => setShowInviteHelp(false)} />}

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
