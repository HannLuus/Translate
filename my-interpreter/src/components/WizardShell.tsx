import type { ReactNode } from 'react';
import { useI18n } from '../i18n';

export const WIZARD_SHELL_CLASS = 'wizard-shell';

export interface WizardShellProps {
  stepLabel: string;
  title: string;
  why: string;
  children: ReactNode;
  onBack?: () => void;
  onNext: () => void;
  nextDisabled: boolean;
  nextLabel: string;
  onClose: () => void;
  backDisabled?: boolean;
  extraWhy?: ReactNode;
}

export function WizardShell({
  stepLabel,
  title,
  why,
  children,
  onBack,
  onNext,
  nextDisabled,
  nextLabel,
  onClose,
  backDisabled = false,
  extraWhy,
}: WizardShellProps) {
  const { t } = useI18n();

  return (
    <div className="wizard-backdrop" data-testid="wizard-backdrop">
      <div
        className={WIZARD_SHELL_CLASS}
        data-testid="wizard-shell"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wizard-shell-title"
      >
        <div className="wizard-shell__header">
          <div>
            <p className="wizard-shell__step" data-testid="wizard-step-label">
              {stepLabel}
            </p>
            <h2 id="wizard-shell-title" className="wizard-shell__title">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="wizard-shell__close"
            onClick={onClose}
            aria-label={t('close')}
          >
            ×
          </button>
        </div>

        <div className="wizard-shell__why" data-testid="wizard-why">
          <strong>{t('wizardWhyLabel')}</strong>
          <p>{why}</p>
          {extraWhy}
        </div>

        <div className="wizard-shell__body">{children}</div>

        <div className="wizard-shell__footer">
          <button
            type="button"
            className="app__btn app__btn--secondary"
            onClick={onBack}
            disabled={backDisabled || !onBack}
          >
            {t('back')}
          </button>
          <button
            type="button"
            className="app__btn app__btn--start"
            data-testid="wizard-next"
            onClick={onNext}
            disabled={nextDisabled}
          >
            {nextLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
