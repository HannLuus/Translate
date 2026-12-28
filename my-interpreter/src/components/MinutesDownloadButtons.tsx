import { useState } from 'react';
import { generateReadableTranscript, type TranscriptSegmentInput } from '../api';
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
  /** Lines of the meeting; without them there is no transcript to download. */
  transcriptLines?: TranscriptSegmentInput[];
  meetingContext?: string;
  /** Keeps the finished transcript, so the next download is instant. */
  onTranscriptReady?: (minutes: MeetingMinutesResult) => void;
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
  transcriptLines,
  meetingContext,
  onTranscriptReady,
}: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<'word' | 'pdf' | 'transcript-word' | 'transcript-pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onDownload = async (kind: 'word' | 'pdf') => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      const input = { minutes, title, startedAt, durationSeconds, people, attendanceBlock };
      if (kind === 'word') {
        const { downloadMinutesDocx } = await import('../lib/buildMinutesDocx');
        await downloadMinutesDocx(input);
      } else {
        const { downloadMinutesPdf } = await import('../lib/downloadMinutesPdf');
        await downloadMinutesPdf(input);
      }
    } catch {
      setError(t(kind === 'word' ? 'downloadMinutesWordError' : 'downloadMinutesPdfError'));
    } finally {
      setBusy(null);
    }
  };

  const onTranscript = async (kind: 'word' | 'pdf') => {
    if (busy || !transcriptLines?.length) return;
    setBusy(`transcript-${kind}`);
    setError(null);
    try {
      const saved = minutes.readableTranscript;
      let sections = saved?.sourceLines === transcriptLines.length ? saved.sections : null;
      if (!sections) {
        sections = await generateReadableTranscript(transcriptLines, meetingContext);
        onTranscriptReady?.({ ...minutes, readableTranscript: { sections, sourceLines: transcriptLines.length } });
      }
      const input = { sections, title, startedAt, durationSeconds, people, attendanceBlock };
      if (kind === 'word') await (await import('../lib/buildMinutesDocx')).downloadTranscriptDocx(input);
      else await (await import('../lib/downloadMinutesPdf')).downloadTranscriptPdf(input);
    } catch {
      setError(t('downloadTranscriptError'));
    } finally {
      setBusy(null);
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
        data-testid="download-minutes-word"
        onClick={() => void onDownload('word')}
        disabled={busy !== null}
      >
        {busy === 'word' ? t('downloadMinutesWordBusy') : t('downloadMinutesWord')}
      </button>
      <button
        type="button"
        className={`app__btn app__btn--secondary${compact ? ' app__btn--compact' : ''} app__clean-download`}
        data-testid="download-minutes-pdf"
        onClick={() => void onDownload('pdf')}
        disabled={busy !== null}
      >
        {busy === 'pdf' ? t('downloadMinutesPdfBusy') : t('downloadMinutesPdf')}
      </button>
      <button
        type="button"
        className="app__minutes-text-link"
        data-testid="download-minutes-text"
        onClick={onText}
      >
        {t('downloadMinutesText')}
      </button>
      {transcriptLines && transcriptLines.length > 0 && (
        <div className="app__minutes-downloads app__minutes-downloads--transcript">
          {(['word', 'pdf'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              className={`app__btn app__btn--secondary${compact ? ' app__btn--compact' : ''} app__clean-download`}
              data-testid={`download-transcript-${kind}`}
              onClick={() => void onTranscript(kind)}
              disabled={busy !== null}
            >
              {busy === `transcript-${kind}`
                ? t('downloadTranscriptBusy')
                : t(kind === 'word' ? 'downloadTranscriptWord' : 'downloadTranscriptPdf')}
            </button>
          ))}
        </div>
      )}
      {!compact && <p className="app__desktop-hint">{t('downloadMinutesWordHint')}</p>}
      {error && <p className="auth-message">{error}</p>}
    </div>
  );
}
