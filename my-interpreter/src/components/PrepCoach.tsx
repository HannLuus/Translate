import { Users } from 'lucide-react';
import { useI18n } from '../i18n';
import type { ScenarioProfile } from '../types';
import { getPrepCounts } from '../lib/exampleProfile';

export interface PrepCoachProps {
  onPrepareNow: () => void;
  onStartAnyway: () => void;
}

export function PrepCoach({ onPrepareNow, onStartAnyway }: PrepCoachProps) {
  const { t } = useI18n();

  return (
    <div
      className="prep-coach"
      role="region"
      aria-label={t('prepCoachTitle')}
      data-testid="prep-coach"
    >
      <div className="prep-coach__head">
        <span className="prep-coach__icon" aria-hidden>
          <Users size={18} />
        </span>
        <strong className="prep-coach__title">{t('prepCoachTitle')}</strong>
      </div>
      <p className="prep-coach__body">{t('prepCoachBody')}</p>
      <div className="prep-coach__actions">
        <button
          type="button"
          className="app__btn app__btn--start prep-coach__btn"
          onClick={onPrepareNow}
        >
          {t('prepCoachPrepareBtn')}
        </button>
        <button
          type="button"
          className="app__btn app__btn--secondary prep-coach__btn"
          onClick={onStartAnyway}
        >
          {t('prepCoachStartAnywayBtn')}
        </button>
      </div>
    </div>
  );
}

export interface PrepStatusLineProps {
  profile: ScenarioProfile | undefined;
  meetingTitle: string;
}

export function PrepStatusLine({ profile, meetingTitle }: PrepStatusLineProps) {
  const { t } = useI18n();
  const { peopleCount, glossaryCount, hasSubject } = getPrepCounts(profile, meetingTitle);

  const peopleLabel =
    peopleCount === 1
      ? t('prepStatusPersonOne')
      : t('prepStatusPeopleMany', { count: peopleCount });

  const wordsLabel =
    glossaryCount === 1
      ? t('prepStatusWordOne')
      : t('prepStatusWordsMany', { count: glossaryCount });

  const subjectLabel = hasSubject ? t('prepStatusSubjectOk') : t('prepStatusNoSubject');

  return (
    <p className="prep-status-line" data-testid="prep-status-line">
      {t('prepStatusLine', {
        people: peopleLabel,
        words: wordsLabel,
        subject: subjectLabel,
      })}
    </p>
  );
}
