import { useI18n } from '../i18n';
import type { ListenMode } from '../lib/botMeeting';

export function ListenChoice({
  mode,
  link,
  disabled,
  allowShare = false,
  onModeChange,
  onLinkChange,
}: {
  mode: ListenMode;
  link: string;
  disabled?: boolean;
  /** Owner-only: the old screen-share way is not shown to customers. */
  allowShare?: boolean;
  onModeChange: (mode: ListenMode) => void;
  onLinkChange: (link: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="app__listen-choice" data-testid="listen-choice">
      {allowShare && <p className="app__listen-choice-title">{t('howShouldIListen')}</p>}
      {allowShare && <div className="app__listen-choice-row">
        <button
          type="button"
          className={`app__listen-choice-btn${mode === 'bot' ? ' app__listen-choice-btn--on' : ''}`}
          data-testid="listen-bot"
          disabled={disabled}
          onClick={() => onModeChange('bot')}
        >
          {t('sendTheBot')}
        </button>
        <button
          type="button"
          className={`app__listen-choice-btn${mode === 'share' ? ' app__listen-choice-btn--on' : ''}`}
          data-testid="listen-share"
          disabled={disabled}
          onClick={() => onModeChange('share')}
        >
          {t('iWillShareScreen')}
        </button>
      </div>}
      {mode === 'bot' && (
        <>
          <label className="app__listen-link-label" htmlFor="meeting-bot-link">
            {t('pasteMeetingLink')}
          </label>
          <input
            id="meeting-bot-link"
            data-testid="meeting-bot-link"
            className="app__listen-link"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            value={link}
            disabled={disabled}
            onChange={(e) => onLinkChange(e.target.value)}
          />
          <p className="app__desktop-hint" role="status">
            {t('botJoinNotice')}
          </p>
        </>
      )}
    </div>
  );
}
