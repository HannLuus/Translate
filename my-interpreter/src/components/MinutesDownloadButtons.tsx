import { useState } from 'react';
import { useI18n } from '../i18n';
import { formatMinutesDownload } from '../lib/meetingFormat';
import type { MinutesPdfPerson } from '../lib/minutesPdfModel';
import type { MeetingMinutesResult } from '../types';

type Props = {
  minutes: MeetingMinutesResult;
  title?: string | null;
  startedAt?: string | Date | null;
  durationSeconds?: number | null;
  people?: MinutesPdfPerson[] | null;
  attendanceBlock?: string | null;
  compact?: boolean;
};

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function MinutesDownloadButtons({
  minutes,
  title,
  startedAt,
  durationSeconds,
  people,
  attendanceBlock,
  compact = false,
}: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onPdf = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { downloadMinutesPdf } = await import('../lib/downloadMinutesPdf');
      await downloadMinutesPdf({
        minutes,
        title,
        startedAt,
        durationSeconds,
        people,
        attendanceBlock,
      });
    } catch {
      setError(t('downloadMinutesPdfError'));
    } finally {
      setBusy(false);
    }
  };

  const onText = () => {
    const day =
      startedAt instanceof Date
        ? startedAt.toISOString().slice(0, 10)
        : typeof startedAt === 'string' && startedAt
          ? startedAt.slice(0, 10)
          : new Date().toISOString().slice(0, 10);
    downloadText(`meeting-minutes-${day}.txt`, formatMinutesDownload(minutes));
  };

  return (
    <div className={`app__minutes-downloads${compact ? ' app__minutes-downloads--compact' : ''}`}>
      <button
        type="button"
        className={`app__btn app__btn--primary${compact ? ' app__btn--compact' : ''} app__clean-download`}
        data-testid="download-minutes-pdf"
        onClick={() => void onPdf()}
        disabled={busy}
      >
        {busy ? t('downloadMinutesPdfBusy') : t('downloadMinutesPdf')}
      </button>
      <button
        type="button"
        className="app__minutes-text-link"
        data-testid="download-minutes-text"
        onClick={onText}
      >
        {t('downloadMinutesText')}
      </button>
      {error && <p className="auth-message">{error}</p>}
    </div>
  );
}
