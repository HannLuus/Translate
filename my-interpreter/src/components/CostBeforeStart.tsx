import { useI18n } from '../i18n';
import {
  documentPlanMinutes,
  formatHoursMinutes,
  hasEnoughPlanSeconds,
  remainingPlanMinutes,
} from '../lib/priceExamples';

export interface CostBeforeStartProps {
  kind: 'document' | 'recording';
  pages?: number | null;
  durationSeconds?: number | null;
  remainingSeconds: number | null;
  isOwner: boolean;
  counting?: boolean;
  onBuyHours?: () => void;
}

export function costMinutesFor(props: Pick<CostBeforeStartProps, 'kind' | 'pages' | 'durationSeconds'>): number {
  if (props.kind === 'document') {
    return documentPlanMinutes(props.pages ?? 0);
  }
  const seconds = props.durationSeconds ?? 0;
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.ceil(seconds / 60 - 1e-9);
}

export function CostBeforeStart({
  kind,
  pages = null,
  durationSeconds = null,
  remainingSeconds,
  isOwner,
  counting = false,
  onBuyHours,
}: CostBeforeStartProps) {
  const { t } = useI18n();
  const minutes = costMinutesFor({ kind, pages, durationSeconds });
  if (counting) {
    return (
      <p className="cost-before-start" role="status">
        {t('costCounting')}
      </p>
    );
  }
  if (minutes <= 0) return null;

  const enough = hasEnoughPlanSeconds(minutes, remainingSeconds, isOwner);
  const left = remainingPlanMinutes(remainingSeconds);
  const durationLabel =
    kind === 'recording' ? formatHoursMinutes(minutes) : String(pages ?? 0);

  return (
    <div className="cost-before-start" role="status">
      <p className="cost-before-start__line">
        {kind === 'document'
          ? pages === 1
            ? t('costDocBeforeOne')
            : t('costDocBefore', { pages: pages ?? 0 })
          : t('costRecBefore', { duration: durationLabel })}
        <strong>{t('costMinutesStrong', { minutes })}</strong>
        {t('costPlanAfter')}
      </p>
      {!isOwner && left != null && (
        <p className="cost-before-start__left">{t('costMinutesLeft', { minutes: left })}</p>
      )}
      {!enough && (
        <p className="cost-before-start__short">
          {t('costNotEnough', { need: minutes, have: left ?? 0 })}{' '}
          {onBuyHours && (
            <button type="button" className="app__btn app__btn--start app__account-btn" onClick={onBuyHours}>
              {t('costBuyHours')}
            </button>
          )}
        </p>
      )}
    </div>
  );
}
