import { useEffect, useRef, useState } from 'react';
import { FileText, Download, Upload, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { isAuthError, isNoBalanceError, translateDocumentPage, translateDocumentSummary } from '../api';
import { CostBeforeStart, costMinutesFor } from './CostBeforeStart';
import { useI18n } from '../i18n';
import { formatUserError } from '../lib/errorMessages';
import { hasEnoughPlanSeconds } from '../lib/priceExamples';
import {
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_PAGES,
  countDocumentPages,
  prepareDocumentPages,
} from '../document/imagePrep';
import { orderTranslatedPages } from '../document/pageOrder';
import { buildDocxBlob, buildDocxFileName } from '../document/buildDocx';
import type {
  DocumentSummary,
  OrderedTranslatedPage,
  RawTranslatedPage,
} from '../document/types';

const CONCURRENCY = 4;

interface DocumentTranslatorProps {
  accessToken: string | undefined;
  remainingSeconds?: number | null;
  isOwner?: boolean;
  onNoBalance?: () => void;
  onAuthError?: () => void;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function DocumentTranslator({
  accessToken,
  remainingSeconds = null,
  isOwner = false,
  onNoBalance,
  onAuthError,
}: DocumentTranslatorProps) {
  const { lang, t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [countingPages, setCountingPages] = useState(false);
  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [outOfMinutes, setOutOfMinutes] = useState(false);

  const [summary, setSummary] = useState<DocumentSummary | null>(null);
  const [orderedPages, setOrderedPages] = useState<OrderedTranslatedPage[]>([]);
  const [wasReordered, setWasReordered] = useState(false);
  const [docxBlob, setDocxBlob] = useState<Blob | null>(null);
  const [docxFileName, setDocxFileName] = useState('Translated Document - ENGLISH.docx');

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
  const overSizeLimit = totalBytes > MAX_DOCUMENT_BYTES;

  const handleFilesSelected = (list: FileList | null) => {
    const picked = list ? Array.from(list) : [];
    setFiles(picked);
    setPageCount(null);
    setError(null);
    if (picked.length > MAX_DOCUMENT_PAGES) {
      setError(t('errDocTooManyPages', { count: picked.length, max: MAX_DOCUMENT_PAGES }));
    } else if (picked.reduce((s, f) => s + f.size, 0) > MAX_DOCUMENT_BYTES) {
      setError(t('errDocTooLarge'));
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (files.length === 0) {
      setPageCount(null);
      setCountingPages(false);
      return;
    }
    setCountingPages(true);
    void countDocumentPages(files)
      .then((count) => {
        if (!cancelled) setPageCount(count);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPageCount(null);
          setError(err instanceof Error ? err.message : t('errDocTooLarge'));
        }
      })
      .finally(() => {
        if (!cancelled) setCountingPages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [files, t]);

  const costMinutes = costMinutesFor({ kind: 'document', pages: pageCount });
  const enoughMinutes = hasEnoughPlanSeconds(costMinutes, remainingSeconds, isOwner);
  const blockStart = files.length > 0 && (countingPages || pageCount == null || (costMinutes > 0 && !enoughMinutes));

  const handleTranslate = async () => {
    if (!accessToken) {
      setError(t('errAuthRequired'));
      return;
    }
    if (files.length === 0 || running) return;
    if (blockStart) return;

    setRunning(true);
    setError(null);
    setOutOfMinutes(false);
    setSummary(null);
    setOrderedPages([]);
    setDocxBlob(null);
    setProgressText('Preparing document pages…');

    try {
      const prepared = await prepareDocumentPages(files, setProgressText);
      const total = prepared.length;
      const rawResults: RawTranslatedPage[] = new Array(total);
      let completed = 0;
      let cursor = 0;
      let fatalError: unknown = null;

      setProgressText(`Page 0 of ${total}…`);

      const worker = async () => {
        while (true) {
          if (fatalError) return;
          const idx = cursor;
          cursor += 1;
          if (idx >= total) return;

          const pageImg = prepared[idx];
          try {
            const res = await translateDocumentPage(pageImg.base64, pageImg.mime, accessToken);
            rawResults[idx] = {
              uploadIndex: pageImg.uploadIndex,
              printed_page_number: res.printed_page_number,
              blocks: res.blocks,
            };
          } catch (err) {
            if (isAuthError(err) || isNoBalanceError(err)) {
              fatalError = err;
              return;
            }
            const msg = formatUserError(err, 'document', lang);
            rawResults[idx] = {
              uploadIndex: pageImg.uploadIndex,
              printed_page_number: null,
              blocks: [],
              error: msg,
            };
          } finally {
            completed += 1;
            setProgressText(`Page ${completed} of ${total}…`);
          }
        }
      };

      const workerCount = Math.min(CONCURRENCY, total);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      if (fatalError) {
        throw fatalError;
      }

      const ordered = orderTranslatedPages(rawResults.filter(Boolean));
      setOrderedPages(ordered.pages);
      setWasReordered(ordered.wasReordered);

      const readablePages = ordered.pages.filter((p) => !p.error && p.blocks.length > 0);
      if (readablePages.length === 0) {
        throw new Error(t('errDocNoText'));
      }

      setProgressText('Writing plain-English summary…');
      const englishText = readablePages
        .flatMap((p) =>
          p.blocks.map(
            (b) => `[p${p.pageNumber}] ${b.type === 'heading' ? '## ' : ''}${b.english}`,
          ),
        )
        .join('\n');

      const docSummary = await translateDocumentSummary(englishText, accessToken);
      setSummary(docSummary);

      setProgressText('Building Word document…');
      const blob = await buildDocxBlob({
        summary: docSummary,
        pages: ordered.pages,
        wasReordered: ordered.wasReordered,
      });
      const filename = buildDocxFileName(docSummary.title);
      setDocxBlob(blob);
      setDocxFileName(filename);
      triggerBlobDownload(blob, filename);
      setProgressText('');
    } catch (err) {
      if (isNoBalanceError(err)) {
        setOutOfMinutes(true);
        setError(t('errOutOfMinutes'));
      } else if (isAuthError(err)) {
        setError(t('errAuthRequired'));
        onAuthError?.();
      } else {
        setError(formatUserError(err, 'document', lang));
      }
      setProgressText('');
    } finally {
      setRunning(false);
    }
  };

  const totalItems = orderedPages.reduce(
    (sum, p) => sum + p.blocks.filter((b) => b.type === 'item').length,
    0,
  );

  return (
    <div className="doc-translator">
      <div className="doc-translator__card">
        <div className="doc-translator__header">
          <FileText size={20} aria-hidden className="doc-translator__header-icon" />
          <div>
            <h2 className="doc-translator__title">Translate a Burmese document</h2>
            <p className="doc-translator__subtitle">
              Upload a scanned PDF or photos (JPG, PNG, HEIC) — up to 30 pages, 25 MB max.
              Pages stay in your browser and are never stored on the server.
            </p>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf,image/jpeg,image/png,image/heic,image/heif,.heic,.heif"
          multiple
          className="doc-translator__file-input"
          disabled={running}
          onChange={(e) => handleFilesSelected(e.target.files)}
        />

        {files.length > 0 && (
          <CostBeforeStart
            kind="document"
            pages={pageCount}
            remainingSeconds={remainingSeconds}
            isOwner={isOwner}
            counting={countingPages}
            onBuyHours={onNoBalance}
          />
        )}

        <div className="doc-translator__actions">
          <button
            type="button"
            className="app__btn app__btn--secondary doc-translator__pick-btn"
            disabled={running}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={16} aria-hidden />
            <span>{files.length > 0 ? 'Change PDF / photos…' : 'Choose PDF or photos…'}</span>
          </button>

          <button
            type="button"
            className="app__btn app__btn--start doc-translator__go-btn"
            disabled={
              running ||
              files.length === 0 ||
              overSizeLimit ||
              files.length > MAX_DOCUMENT_PAGES ||
              blockStart
            }
            onClick={handleTranslate}
          >
            {running ? progressText || 'Translating…' : 'Translate document'}
          </button>

          {docxBlob && (
            <button
              type="button"
              className="app__btn app__btn--listen doc-translator__download-btn"
              onClick={() => triggerBlobDownload(docxBlob, docxFileName)}
            >
              <Download size={16} aria-hidden />
              <span>Download Word (.docx)</span>
            </button>
          )}
        </div>

        {files.length > 0 && (
          <p className="doc-translator__file-summary" role="status">
            <CheckCircle2 size={15} aria-hidden />
            <span>
              {files.length === 1 ? files[0].name : `${files.length} files selected`} · {totalMb} MB
            </span>
          </p>
        )}

        {running && progressText && (
          <div className="doc-translator__progress" role="status">
            <div className="doc-translator__spinner" aria-hidden />
            <span>{progressText}</span>
          </div>
        )}

        {error && (
          <p className="doc-translator__error" role="alert">
            <AlertTriangle size={16} aria-hidden />
            <span>{error}</span>
            {outOfMinutes && onNoBalance && (
              <button
                type="button"
                className="app__btn app__btn--start app__account-btn"
                onClick={onNoBalance}
              >
                Buy more minutes
              </button>
            )}
          </p>
        )}
      </div>

      {summary && (
        <div className="doc-translator__results">
          <div className="doc-translator__disclaimer">
            AI translation — for understanding only, NOT a certified translation. Confirm important details with the issuing office.
          </div>

          <section className="doc-translator__summary">
            <h3 className="doc-translator__summary-title">{summary.title}</h3>
            <dl className="doc-translator__summary-grid">
              <dt>Issued by</dt>
              <dd>{summary.from}</dd>
              <dt>What it is</dt>
              <dd>{summary.what_it_is}</dd>
              <dt>What it means</dt>
              <dd>{summary.what_it_means}</dd>
              <dt>Actions / deadlines</dt>
              <dd>{summary.actions_deadlines}</dd>
              <dt>Check with office</dt>
              <dd>{summary.check_with_official}</dd>
              <dt>Size</dt>
              <dd>
                {orderedPages.length} pages, {totalItems} items
                {wasReordered
                  ? ` · Pages were scanned out of order — sorted by printed page numbers 1–${orderedPages.length}.`
                  : ''}
              </dd>
            </dl>

            {summary.main_points.length > 0 && (
              <div className="doc-translator__main-points">
                <h4>Main points</h4>
                <ul>
                  {summary.main_points.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="doc-translator__pages">
            {orderedPages.map((page) => (
              <div key={`${page.uploadIndex}-${page.pageNumber}`} className="doc-translator__page">
                <h4 className="doc-translator__page-heading">
                  {page.error
                    ? `Page ${page.pageNumber} could not be read`
                    : `Page ${page.pageNumber}`}
                </h4>
                {page.error ? (
                  <p className="doc-translator__page-error">
                    Page {page.pageNumber} could not be read ({page.error}).
                  </p>
                ) : (
                  <div className="doc-translator__table-wrap">
                    <table className="doc-translator__table">
                      <thead>
                        <tr>
                          <th className="doc-translator__col-num">#</th>
                          <th className="doc-translator__col-my">Burmese</th>
                          <th className="doc-translator__col-en">English</th>
                        </tr>
                      </thead>
                      <tbody>
                        {page.blocks.map((block, idx) => {
                          const isHeading = block.type !== 'item';
                          return (
                            <tr key={idx} className={isHeading ? 'is-heading' : ''}>
                              <td className="doc-translator__col-num">{block.number}</td>
                              <td className="doc-translator__col-my" lang="my">
                                {block.burmese}
                              </td>
                              <td className="doc-translator__col-en">{block.english}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
