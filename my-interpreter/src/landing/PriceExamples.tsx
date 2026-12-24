import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { DOC_MINUTES_PER_PAGE, PACK_VALIDITY_MONTHS, TRIAL_MINUTES } from '../lib/pricing';
import {
  audioPlanMinutes,
  documentPlanMinutes,
  hoursMinutesToSeconds,
  priceExampleRows,
  quotePlanMinutes,
  trialExample,
  type CostQuote,
} from '../lib/priceExamples';

type CalcTab = 'document' | 'recording' | 'live';

function QuoteResult({ quote }: { quote: CostQuote }) {
  const { t } = useI18n();
  return (
    <p className="pub-cost-result" data-testid="price-calc-result">
      {t('priceCalcResultBefore')}
      <strong>{t('priceCalcMinutesWord', { minutes: quote.minutes })}</strong>
      {t('priceCalcResultMid')}
      <strong>
        {quote.oneHour.usdLabel} / {quote.oneHour.kyatLabel}
      </strong>
      {t('priceCalcResultOn1h')}
      <strong>
        {quote.twentyFiveHour.usdLabel} / {quote.twentyFiveHour.kyatLabel}
      </strong>
      {t('priceCalcResultOn25h')}
    </p>
  );
}

export function PriceExamples() {
  const { t } = useI18n();
  const [tab, setTab] = useState<CalcTab>('document');
  const [pages, setPages] = useState(5);
  const [hours, setHours] = useState(1);
  const [mins, setMins] = useState(0);

  const quote = useMemo(() => {
    if (tab === 'document') return quotePlanMinutes(documentPlanMinutes(pages));
    return quotePlanMinutes(audioPlanMinutes(hoursMinutesToSeconds(hours, mins)));
  }, [tab, pages, hours, mins]);

  const rows = priceExampleRows();
  const trial = trialExample();

  const exampleLabel = (id: string): string => {
    switch (id) {
      case 'doc-1':
        return t('priceExDoc1');
      case 'doc-5':
        return t('priceExDoc5');
      case 'doc-20':
        return t('priceExDoc20');
      case 'doc-100':
        return t('priceExDoc100');
      case 'rec-30':
        return t('priceExRec30');
      case 'rec-60':
        return t('priceExRec60');
      case 'live-60':
        return t('priceExLive60');
      case 'trial':
        return t('priceExTrial', {
          minutes: TRIAL_MINUTES,
          pages: trial.pages,
          meeting: trial.meetingMinutes,
        });
      default:
        return id;
    }
  };

  return (
    <section className="pub-section" id="what-will-it-cost">
      <div className="pub-container">
        <h2 className="pub-section__title">{t('priceCostTitle')}</h2>
        <p className="pub-section__lead">{t('priceCostLead', { minutes: DOC_MINUTES_PER_PAGE })}</p>

        <div className="pub-cost-calc" data-testid="price-calculator">
          <div className="pub-cost-tabs" role="tablist" aria-label={t('priceCostTitle')}>
            {([
              ['document', 'priceCalcTabDoc'],
              ['recording', 'priceCalcTabRec'],
              ['live', 'priceCalcTabLive'],
            ] as const).map(([id, key]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`pub-cost-tab${tab === id ? ' is-active' : ''}`}
                onClick={() => setTab(id)}
              >
                {t(key)}
              </button>
            ))}
          </div>

          {tab === 'document' ? (
            <label className="pub-cost-field">
              <span>{t('priceCalcPages')}</span>
              <input
                type="number"
                min={1}
                max={500}
                value={pages}
                data-testid="price-calc-pages"
                onChange={(e) => setPages(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
              />
            </label>
          ) : (
            <div className="pub-cost-fields">
              <label className="pub-cost-field">
                <span>{t('priceCalcHours')}</span>
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={hours}
                  data-testid="price-calc-hours"
                  onChange={(e) => setHours(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                />
              </label>
              <label className="pub-cost-field">
                <span>{t('priceCalcMinutes')}</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={mins}
                  data-testid="price-calc-mins"
                  onChange={(e) => setMins(Math.min(59, Math.max(0, Math.floor(Number(e.target.value) || 0))))}
                />
              </label>
            </div>
          )}

          <QuoteResult quote={quote} />
        </div>

        <div className="pub-cost-table-wrap">
          <table className="pub-cost-table" data-testid="price-examples-table">
            <thead>
              <tr>
                <th>{t('priceExColWhat')}</th>
                <th>{t('priceExColMinutes')}</th>
                <th>{t('priceExCol1h')}</th>
                <th>{t('priceExCol25h')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-example={row.id}>
                  <td data-label={t('priceExColWhat')}>{exampleLabel(row.id)}</td>
                  <td data-label={t('priceExColMinutes')}>{row.minutes}</td>
                  <td data-label={t('priceExCol1h')}>
                    {row.quote.oneHour.usdLabel} / {row.quote.oneHour.kyatLabel}
                  </td>
                  <td data-label={t('priceExCol25h')}>
                    {row.quote.twentyFiveHour.usdLabel} / {row.quote.twentyFiveHour.kyatLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="pub-cost-faq">
          <div>
            <dt>{t('priceFaqPageQ')}</dt>
            <dd>{t('priceFaqPageA', { minutes: DOC_MINUTES_PER_PAGE })}</dd>
          </div>
          <div>
            <dt>{t('priceFaqBlankQ')}</dt>
            <dd>{t('priceFaqBlankA', { minutes: DOC_MINUTES_PER_PAGE })}</dd>
          </div>
          <div>
            <dt>{t('priceFaqFailQ')}</dt>
            <dd>{t('priceFaqFailA')}</dd>
          </div>
          <div>
            <dt>{t('priceFaqExpireQ')}</dt>
            <dd>{t('priceFaqExpireA', { months: PACK_VALIDITY_MONTHS })}</dd>
          </div>
          <div>
            <dt>{t('priceFaqMinQ')}</dt>
            <dd>{t('priceFaqMinA', { minutes: DOC_MINUTES_PER_PAGE })}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
