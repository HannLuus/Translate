import { useI18n } from '../i18n';
import { MODE_SELECT_OPTIONS } from '../lib/meetingSetup';
import type { CaptureMode } from '../types';

interface ModeSelectProps {
  mode: CaptureMode;
  onModeChange: (mode: CaptureMode) => void;
  disabled?: boolean;
}

export function ModeSelect({ mode, onModeChange, disabled = false }: ModeSelectProps) {
  const { t } = useI18n();

  return (
    <div className="mode-select">
      <label className="mode-select__label" htmlFor="mma-mode-select">
        {t('modeSelectLabel')}
      </label>
      <select
        id="mma-mode-select"
        className="mode-select__control"
        data-testid="mode-select"
        value={mode}
        disabled={disabled}
        onChange={(e) => onModeChange(e.target.value as CaptureMode)}
      >
        {MODE_SELECT_OPTIONS.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {t(opt.labelKey)}
          </option>
        ))}
      </select>
    </div>
  );
}
