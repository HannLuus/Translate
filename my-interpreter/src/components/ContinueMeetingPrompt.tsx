import { useI18n } from '../i18n';

type Props = {
  subject: string;
  highlightContinue: boolean;
  onContinue: () => void;
  onStartNew: () => void;
};

export function ContinueMeetingPrompt({
  subject,
  highlightContinue,
  onContinue,
  onStartNew,
}: Props) {
  const { t } = useI18n();
  return (
    <div className="continue-prompt-backdrop" data-testid="continue-prompt">
      <div className="continue-prompt" role="dialog" aria-modal="true" aria-labelledby="continue-prompt-title">
        <h2 id="continue-prompt-title" className="continue-prompt__title">
          {t('continueMeetingAsk', { subject })}
        </h2>
        <div className="continue-prompt__actions">
          <button
            type="button"
            className={`app__btn continue-prompt__btn${highlightContinue ? ' app__btn--start' : ' app__btn--secondary'}`}
            data-testid="continue-it"
            onClick={onContinue}
          >
            {t('continueMeetingYes')}
          </button>
          <button
            type="button"
            className={`app__btn continue-prompt__btn${!highlightContinue ? ' app__btn--start' : ' app__btn--secondary'}`}
            data-testid="start-new-meeting"
            onClick={onStartNew}
          >
            {t('continueMeetingNew')}
          </button>
        </div>
      </div>
    </div>
  );
}
