import { useRef } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';
import { useI18n } from '../i18n';
import type { CaptureMode } from '../types';
import { ModeSelect } from './ModeSelect';

interface PlatformSelectorProps {
  mode: CaptureMode;
  onModeChange: (mode: CaptureMode) => void;
  uploadFile: File | null;
  onUploadFileChange: (file: File | null) => void;
  uploadFileInputKey?: number;
  disabled?: boolean;
  uploadMinutesOnly?: boolean;
  onUploadMinutesOnlyChange?: (value: boolean) => void;
}

export function PlatformSelector({
  mode,
  onModeChange,
  uploadFile,
  onUploadFileChange,
  uploadFileInputKey = 0,
  disabled = false,
  uploadMinutesOnly = false,
  onUploadMinutesOnlyChange,
}: PlatformSelectorProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="platform-selector">
      <ModeSelect mode={mode} onModeChange={onModeChange} disabled={disabled} />
      {mode === 'upload_recording' && (
        <motion.div
          className="platform-selector__upload"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <input
            ref={fileInputRef}
            key={uploadFileInputKey}
            id="upload-recording-file"
            type="file"
            accept="audio/*,.mp3,.m4a,.wav,.webm,.ogg,.aac,.mp4"
            className="platform-selector__file platform-selector__file--hidden"
            disabled={disabled}
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              onUploadFileChange(file);
            }}
          />
          <p className="platform-selector__file-hint" role="status" data-testid="upload-phone-record-hint">
            {t('uploadPhoneRecordHint')}
          </p>
          <button
            type="button"
            className="platform-selector__choose-file"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploadFile ? t('uploadChangeFile') : t('uploadChooseFile')}
          </button>
          {uploadFile ? (
            <p className="platform-selector__file-ready" title={uploadFile.name}>
              <CheckCircle2 size={16} aria-hidden />
              <span>
                {t('uploadReady')}: {uploadFile.name}
                {uploadFile.size > 0
                  ? ` · ${(uploadFile.size / (1024 * 1024)).toFixed(1)} MB`
                  : ''}
              </span>
            </p>
          ) : (
            <p className="platform-selector__file-hint" role="status">
              {t('uploadNoFile')}
            </p>
          )}
          <label className="platform-selector__english-only">
            <input
              type="checkbox"
              checked={uploadMinutesOnly}
              onChange={(e) => onUploadMinutesOnlyChange?.(e.target.checked)}
              disabled={disabled}
            />
            <span>{t('uploadMinutesOnly')}</span>
          </label>
        </motion.div>
      )}
    </div>
  );
}
