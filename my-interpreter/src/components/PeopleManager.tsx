import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { deriveDepartment } from '../lib/department';
import {
  filterPeople,
  isOutOfDate,
  mergeDuplicatePeople,
  needsPosition,
  sortPeopleForManager,
  validatePersonFields,
  withDerivedDepartment,
} from '../lib/peopleDirectory';
import type { PersonRecord } from '../types';

export interface PeopleManagerProps {
  people: PersonRecord[];
  onChange: (people: PersonRecord[]) => void;
  onClose: () => void;
}

export function PeopleManager({ people, onChange, onClose }: PeopleManagerProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPosition, setEditPosition] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editBurmese, setEditBurmese] = useState('');
  const [mergeKeep, setMergeKeep] = useState('');
  const [mergeDrop, setMergeDrop] = useState('');

  const visible = useMemo(() => sortPeopleForManager(filterPeople(people, query)), [people, query]);
  const grouped = useMemo(() => {
    const map = new Map<string, PersonRecord[]>();
    for (const person of visible) {
      const key = needsPosition(person) ? t('peopleNeedsPosition') : person.department || 'Other';
      const list = map.get(key) ?? [];
      list.push(person);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [visible, t]);

  const startEdit = (person: PersonRecord) => {
    setEditingId(person.id);
    setEditName(person.name);
    setEditPosition(needsPosition(person) ? '' : person.position);
    setEditDepartment(person.department);
    setEditBurmese(person.burmeseName ?? '');
  };

  const saveEdit = () => {
    if (!editingId) return;
    const check = validatePersonFields(editName, editPosition);
    if (!check.ok) return;
    onChange(
      people.map((p) =>
        p.id === editingId
          ? withDerivedDepartment({
              ...p,
              name: editName.trim(),
              position: editPosition.trim(),
              department: editDepartment.trim() || deriveDepartment(editPosition),
              departmentManual: editDepartment.trim() !== deriveDepartment(editPosition),
              burmeseName: editBurmese.trim() || undefined,
            })
          : p,
      ),
    );
    setEditingId(null);
  };

  const editCheck = validatePersonFields(editName, editPosition);

  return (
    <div className="app__modal-backdrop" data-testid="people-manager">
      <div className="people-manager" role="dialog" aria-modal="true" aria-labelledby="people-manager-title">
        <div className="people-manager__head">
          <h2 id="people-manager-title">{t('peopleMenu')}</h2>
          <button type="button" className="wizard-shell__close" onClick={onClose} aria-label={t('close')}>
            ×
          </button>
        </div>
        <input
          className="wizard-step__input"
          data-testid="people-search"
          value={query}
          placeholder={t('peopleSearch')}
          onChange={(e) => setQuery(e.target.value)}
        />
        {grouped.map(([dept, list]) => (
          <section key={dept} className="people-manager__group">
            <h3>{dept}</h3>
            <ul className="wizard-step__list">
              {list.map((person) => (
                <li key={person.id} className="people-manager__row" data-testid="people-manager-row">
                  {editingId === person.id ? (
                    <div className="people-combo__new">
                      <input
                        className="wizard-step__input"
                        data-testid="people-edit-name"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      {!editName.trim() && <p className="people-combo__error">{t('peopleNameRequired')}</p>}
                      <input
                        className="wizard-step__input"
                        data-testid="people-edit-position"
                        value={editPosition}
                        onChange={(e) => {
                          setEditPosition(e.target.value);
                          setEditDepartment(deriveDepartment(e.target.value));
                        }}
                      />
                      {!editPosition.trim() && <p className="people-combo__error">{t('peoplePositionRequired')}</p>}
                      <input
                        className="people-chip"
                        value={editDepartment}
                        onChange={(e) => setEditDepartment(e.target.value)}
                      />
                      <input
                        className="wizard-step__input"
                        value={editBurmese}
                        placeholder={t('peopleBurmeseOptional')}
                        onChange={(e) => setEditBurmese(e.target.value)}
                      />
                      <button
                        type="button"
                        data-testid="people-edit-save"
                        disabled={!editCheck.ok}
                        onClick={saveEdit}
                      >
                        {t('save')}
                      </button>
                      <button type="button" onClick={() => setEditingId(null)}>
                        {t('cancel')}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <strong>{person.name}</strong>
                        <div>
                          {needsPosition(person) ? t('peoplePleaseAddPosition') : person.position}
                          {` · ${person.department}`}
                        </div>
                        <div className="wizard-step__hint">
                          {t('peopleLastUsed', {
                            date: person.lastUsedAt
                              ? new Date(person.lastUsedAt).toLocaleDateString()
                              : t('peopleNeverUsed'),
                          })}
                          {isOutOfDate(person) ? ` · ${t('peopleOutOfDate')}` : ''}
                        </div>
                      </div>
                      <div className="people-manager__actions">
                        <button type="button" data-testid="people-edit" onClick={() => startEdit(person)}>
                          {t('wizardEdit')}
                        </button>
                        <button
                          type="button"
                          data-testid="people-delete"
                          onClick={() => {
                            if (window.confirm(t('peopleDeleteConfirm', { name: person.name }))) {
                              onChange(people.filter((p) => p.id !== person.id));
                            }
                          }}
                        >
                          {t('delete')}
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}

        {people.length >= 2 && (
          <div className="people-manager__merge" data-testid="people-merge">
            <h3>{t('peopleMerge')}</h3>
            <select value={mergeKeep} onChange={(e) => setMergeKeep(e.target.value)}>
              <option value="">{t('peopleMergeKeep')}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select value={mergeDrop} onChange={(e) => setMergeDrop(e.target.value)}>
              <option value="">{t('peopleMergeDrop')}</option>
              {people.map((p) => (
                <option key={`d-${p.id}`} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!mergeKeep || !mergeDrop || mergeKeep === mergeDrop}
              onClick={() => {
                onChange(mergeDuplicatePeople(people, mergeKeep, mergeDrop));
                setMergeKeep('');
                setMergeDrop('');
              }}
            >
              {t('peopleMerge')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
