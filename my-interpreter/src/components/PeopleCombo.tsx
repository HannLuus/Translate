import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { deriveDepartment, groupPickLabel } from '../lib/department';
import {
  PLACEHOLDER_POSITION,
  addPeopleToMeeting,
  filterPeople,
  listGroups,
  makePerson,
  needsPosition,
  peopleInGroup,
  validatePersonFields,
} from '../lib/peopleDirectory';
import type { PersonRecord } from '../types';

export interface PeopleComboProps {
  directory: PersonRecord[];
  selected: PersonRecord[];
  disabled?: boolean;
  onDirectoryChange: (people: PersonRecord[]) => void;
  onSelectedChange: (people: PersonRecord[]) => void;
}

export function PeopleCombo({
  directory,
  selected,
  disabled = false,
  onDirectoryChange,
  onSelectedChange,
}: PeopleComboProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPosition, setNewPosition] = useState('');
  const [newBurmese, setNewBurmese] = useState('');
  const [newDepartment, setNewDepartment] = useState('');
  const [deptTouched, setDeptTouched] = useState(false);
  const [groupValue, setGroupValue] = useState('');

  const selectedIds = useMemo(() => new Set(selected.map((p) => p.id)), [selected]);
  const suggestions = useMemo(() => {
    const pool = directory.filter((p) => !selectedIds.has(p.id));
    return filterPeople(pool, query).slice(0, 8);
  }, [directory, query, selectedIds]);

  const groups = useMemo(() => listGroups(directory), [directory]);
  const needs = directory.filter(needsPosition);
  const typed = query.trim();
  const exactMatch = directory.some((p) => p.name.trim().toLowerCase() === typed.toLowerCase());
  const validation = validatePersonFields(newName, newPosition);
  const autoDept = deriveDepartment(newPosition);

  const addSelected = (people: PersonRecord[]) => {
    const next = addPeopleToMeeting(selected, people);
    onSelectedChange(next);
    setQuery('');
  };

  const saveNewPerson = () => {
    if (!validation.ok) return;
    const existing = directory.find((p) => p.name.trim().toLowerCase() === newName.trim().toLowerCase());
    const person = makePerson({
      id: existing?.id,
      name: newName,
      position: newPosition,
      department: deptTouched ? newDepartment : autoDept,
      departmentManual: deptTouched,
      burmeseName: newBurmese || existing?.burmeseName,
      email: existing?.email,
      company: existing?.company,
      createdAt: existing?.createdAt,
    });
    onDirectoryChange(
      existing
        ? directory.map((p) => (p.id === existing.id ? person : p))
        : [...directory, person],
    );
    addSelected([person]);
    setNewName('');
    setNewPosition('');
    setNewBurmese('');
    setNewDepartment('');
    setDeptTouched(false);
    setShowNew(false);
  };

  return (
    <div className="people-combo" data-testid="people-combo">
      <label className="wizard-step__label" htmlFor="people-combo-input">
        {t('peopleComboLabel')}
      </label>
      <input
        id="people-combo-input"
        className="wizard-step__input"
        data-testid="people-combo-input"
        value={query}
        disabled={disabled}
        placeholder={t('peopleComboPlaceholder')}
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
      />
      {typed && (
        <ul className="people-combo__suggest" data-testid="people-combo-suggest">
          {suggestions.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                data-testid="people-combo-suggestion"
                disabled={disabled}
                onClick={() => addSelected([person])}
              >
                <strong>{person.name}</strong>
                <span>
                  {person.position} · {person.department}
                </span>
              </button>
            </li>
          ))}
          {!exactMatch && (
            <li>
              <button
                type="button"
                data-testid="people-combo-add-new"
                disabled={disabled}
                onClick={() => {
                  setNewName(typed);
                  setShowNew(true);
                  setQuery('');
                }}
              >
                {t('peopleAddAsNew', { name: typed })}
              </button>
            </li>
          )}
        </ul>
      )}

      <label className="wizard-step__label" htmlFor="people-group-select">
        {t('peopleAddGroup')}
      </label>
      <select
        id="people-group-select"
        className="wizard-step__input"
        data-testid="people-group-select"
        value={groupValue}
        disabled={disabled || groups.length === 0}
        onChange={(e) => {
          const group = e.target.value;
          setGroupValue('');
          if (!group) return;
          addSelected(peopleInGroup(directory, group));
        }}
      >
        <option value="">{t('peopleAddGroupPick')}</option>
        {groups.map(({ group, count }) => (
          <option key={group} value={group}>
            {group === 'Branch Managers' ? groupPickLabel(group, count) : t('peopleGroupCount', { group, count })}
          </option>
        ))}
      </select>

      <button
        type="button"
        className="app__btn app__btn--secondary"
        data-testid="people-new-toggle"
        disabled={disabled}
        onClick={() => setShowNew((v) => !v)}
      >
        {t('peopleNewPerson')}
      </button>

      {showNew && (
        <div className="people-combo__new" data-testid="people-new-form">
          <input
            className="wizard-step__input"
            data-testid="people-new-name"
            value={newName}
            disabled={disabled}
            placeholder={t('peopleName')}
            onChange={(e) => setNewName(e.target.value)}
          />
          {!newName.trim() && <p className="people-combo__error">{t('peopleNameRequired')}</p>}
          <input
            className="wizard-step__input"
            data-testid="people-new-position"
            value={newPosition}
            disabled={disabled}
            placeholder={t('peoplePosition')}
            onChange={(e) => {
              setNewPosition(e.target.value);
              if (!deptTouched) setNewDepartment(deriveDepartment(e.target.value));
            }}
          />
          {(!newPosition.trim() || newPosition.trim() === PLACEHOLDER_POSITION) && (
            <p className="people-combo__error">{t('peoplePositionRequired')}</p>
          )}
          <input
            className="wizard-step__input"
            data-testid="people-new-burmese"
            value={newBurmese}
            disabled={disabled}
            placeholder={t('peopleBurmeseOptional')}
            onChange={(e) => setNewBurmese(e.target.value)}
          />
          <label className="people-combo__dept">
            <span>{t('peopleDepartment')}</span>
            <input
              className="people-chip"
              data-testid="people-new-department"
              value={deptTouched ? newDepartment : autoDept}
              disabled={disabled}
              onChange={(e) => {
                setDeptTouched(true);
                setNewDepartment(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="app__glossary-btn app__glossary-btn--add"
            data-testid="people-new-save"
            disabled={disabled || !validation.ok}
            onClick={saveNewPerson}
          >
            {t('wizardAdd')}
          </button>
        </div>
      )}

      {needs.length > 0 && (
        <div className="people-combo__needs" data-testid="people-needs-position">
          <p className="wizard-step__label">{t('peopleNeedsPosition')}</p>
          <ul className="wizard-step__list">
            {needs.map((person) => (
              <li key={person.id}>
                <span>
                  {person.name}
                  {person.email ? ` · ${person.email}` : ''}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setNewName(person.name);
                    setNewPosition('');
                    setNewBurmese(person.burmeseName ?? '');
                    setShowNew(true);
                  }}
                >
                  {t('peopleAddPosition')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {selected.length > 0 && (
        <ul className="wizard-step__list" data-testid="wizard-attendee-list">
          {selected.map((person) => (
            <li key={person.id} className="people-combo__selected">
              <span>
                {person.name}
                {person.burmeseName ? ` (${person.burmeseName})` : ''}
                {` · ${person.position}`}
              </span>
              <input
                className="people-chip"
                data-testid="people-dept-chip"
                value={person.department}
                disabled={disabled}
                aria-label={t('peopleDepartment')}
                onChange={(e) => {
                  const department = e.target.value;
                  const updated = selected.map((p) =>
                    p.id === person.id ? { ...p, department, departmentManual: true } : p,
                  );
                  onSelectedChange(updated);
                  onDirectoryChange(
                    directory.map((p) =>
                      p.id === person.id ? { ...p, department, departmentManual: true } : p,
                    ),
                  );
                }}
              />
              <button
                type="button"
                data-testid="people-remove-from-meeting"
                disabled={disabled}
                aria-label={t('peopleRemoveFromMeeting')}
                onClick={() => onSelectedChange(selected.filter((p) => p.id !== person.id))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
