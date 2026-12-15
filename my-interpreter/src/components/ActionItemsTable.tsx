import { useI18n } from '../i18n';
import type { ActionItem } from '../types';

type Props = {
  items: ActionItem[];
};

export function ActionItemsTable({ items }: Props) {
  const { t } = useI18n();
  if (items.length === 0) return null;

  return (
    <div className="action-items-table-wrap">
      <table className="action-items-table">
        <thead>
          <tr>
            <th aria-label="Done" className="action-items-table__check-col" />
            <th>{t('actionColTask')}</th>
            <th>{t('actionColWho')}</th>
            <th>{t('actionColWhen')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => (
            <tr key={`${i}-${item.task.slice(0, 24)}`}>
              <td className="action-items-table__check-col">
                <span className="action-items-table__box" aria-hidden="true">☐</span>
              </td>
              <td>{item.task}</td>
              <td className="action-items-table__meta">{item.owner || '—'}</td>
              <td className="action-items-table__meta">{item.due || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
