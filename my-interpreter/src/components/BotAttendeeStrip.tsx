import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { validatePersonFields } from '../lib/peopleDirectory';
import type { BotAttendee } from '../lib/botAttendeeMatch';

export interface BotAttendeeStripProps {
  attendees: BotAttendee[];
  dismissedIds: number[];
  onAddPerson: (participantId: number, name: string, position: string) => void;
  onDismiss: (participantId: number) => void;
}

export function BotAttendeeStrip({
  attendees,
  dismissedIds,
  onAddPerson,
  onDismiss,
}: BotAttendeeStripProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, { name: string; position: string }>>({});

  const presentCount = attendees.filter((a) => !a.leftAt).length;
  const unmatched = attendees.filter(
    (a) => !a.matchedPersonId && !dismissedIds.includes(a.participantId),
  );

  const label = t('botInMeeting', { count: presentCount || attendees.length });

  const draftFor = (row: BotAttendee) =>
    drafts[row.participantId] ?? {
      name: row.displayName && row.displayName !== 'Phone caller' ? row.displayName : row.name,
      position: '',
    };

  const namesLine = useMemo(
    () =>
      attendees
        .map((a) => {
          const name = a.displayName || a.name;
          return a.position ? `${name} (${a.position})` : name;
        })
        .join(', '),
    [attendees],
  );

  if (attendees.length === 0) return null;

  return (
    <div className="app__bot-attendees" data-testid="bot-attendee-strip">
      <button
        type="button"
        className="app__bot-attendees-toggle"
        data-testid="bot-attendee-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>{label}</span>
        {!open && namesLine ? <span className="app__bot-attendees-preview">{namesLine}</span> : null}
      </button>
      {open && (
        <ul className="app__bot-attendees-list" data-testid="bot-attendee-list">
          {attendees.map((row) => (
            <li key={row.participantId} className="app__bot-attendees-row">
              <span
                className={`app__bot-attendees-dot${row.leftAt ? '' : ' app__bot-attendees-dot--on'}`}
                aria-hidden
              />
              <span>
                {row.displayName || row.name}
                {row.position ? ` · ${row.position}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {unmatched.map((row) => {
        const draft = draftFor(row);
        const check = validatePersonFields(draft.name, draft.position);
        return (
          <div
            key={`new-${row.participantId}`}
            className="app__bot-attendees-new"
            data-testid={`bot-attendee-new-${row.participantId}`}
          >
            <p className="app__bot-attendees-prompt">
              {t('botNewPerson', { name: row.displayName || row.name })}
            </p>
            <div className="app__bot-attendees-fields">
              <input
                data-testid={`bot-attendee-name-${row.participantId}`}
                value={draft.name}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [row.participantId]: { ...draft, name: e.target.value },
                  }))
                }
                placeholder={t('peopleName')}
                aria-label={t('peopleName')}
              />
              <input
                data-testid={`bot-attendee-position-${row.participantId}`}
                value={draft.position}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [row.participantId]: { ...draft, position: e.target.value },
                  }))
                }
                placeholder={t('peoplePosition')}
                aria-label={t('peoplePosition')}
              />
              <button
                type="button"
                className="app__btn"
                data-testid={`bot-attendee-add-${row.participantId}`}
                disabled={!check.ok}
                onClick={() => {
                  if (!check.ok) return;
                  onAddPerson(row.participantId, draft.name.trim(), draft.position.trim());
                }}
              >
                {t('wizardAdd')}
              </button>
              <button
                type="button"
                className="app__bot-attendees-dismiss"
                data-testid={`bot-attendee-dismiss-${row.participantId}`}
                onClick={() => onDismiss(row.participantId)}
              >
                {t('botDismissPerson')}
              </button>
            </div>
            {!check.ok && (draft.name || draft.position) ? (
              <p className="app__bot-attendees-error">{check.nameError || check.positionError}</p>
            ) : null}
          </div>
        );
      })}
      <p className="app__bot-attendees-limit">{t('botTwoOnOneDevice')}</p>
    </div>
  );
}
