import { describe, expect, it } from 'vitest';
import { deriveDepartment, deriveGroup, groupPickLabel } from '../lib/department';
import { buildMeetingContext } from '../lib/meetingSetup';
import { peopleToContextText } from '../lib/directoryFormat';
import {
  addPeopleToMeeting,
  filterPeople,
  makePerson,
  migrateAccountPeopleAndGlossary,
  peopleInGroup,
  validatePersonFields,
} from '../lib/peopleDirectory';
import type { ScenarioProfile } from '../types';

function glossaryToText(entries: { term: string; meaning: string }[]): string {
  return entries.map((e) => `${e.term} = ${e.meaning}`).join('\n');
}

describe('Task 18 — people directory and permanent glossary', () => {
  it('maps at least 25 made-up positions to departments', () => {
    const cases: Array<[string, string]> = [
      ['Chief Financial Officer', 'Finance'],
      ['CFO', 'Finance'],
      ['Finance Manager', 'Finance'],
      ['Senior Accountant', 'Finance'],
      ['Marketing Executive', 'Marketing'],
      ['Head of Marketing', 'Marketing'],
      ['HR Officer', 'Human Resources'],
      ['Human Resources Manager', 'Human Resources'],
      ['Logistics Coordinator', 'Logistics & Warehouse'],
      ['Warehouse Supervisor', 'Logistics & Warehouse'],
      ['Sales Executive', 'Sales'],
      ['Regional Sales Lead', 'Sales'],
      ['Service Advisor', 'Service'],
      ['Workshop Foreman', 'Service'],
      ['Spare Parts Clerk', 'Spare parts'],
      ['Admin Assistant', 'Administration'],
      ['Operations Manager', 'Operations'],
      ['Ops Lead', 'Operations'],
      ['General Manager', 'Management'],
      ['Director of Strategy', 'Management'],
      ['CEO', 'Management'],
      ['MD', 'Management'],
      ['Branch Manager', 'Branches'],
      ['Training Officer', 'Training'],
      ['Office Receptionist', 'Other'],
      ['ဘဏ္ဍာရေးမှူး', 'Finance'],
      ['ဌာနခွဲမန်နေဂျာ', 'Branches'],
      ['စျေးကွက်အရာရှိ', 'Marketing'],
    ];
    expect(cases.length).toBeGreaterThanOrEqual(25);
    for (const [position, department] of cases) {
      expect(deriveDepartment(position), position).toBe(department);
    }
    expect(deriveGroup('Branch Manager')).toBe('Branch Managers');
    expect(groupPickLabel('Branch Managers', 6)).toBe('All Branch Managers (6)');
  });

  it('requires name and position', () => {
    expect(validatePersonFields('', 'CFO').ok).toBe(false);
    expect(validatePersonFields('Aye Chan', '').ok).toBe(false);
    expect(validatePersonFields('Aye Chan', 'Please add').ok).toBe(false);
    expect(validatePersonFields('Aye Chan', 'Branch Manager').ok).toBe(true);
    expect(validatePersonFields('  ', 'Sales').nameError).toBeTruthy();
    expect(validatePersonFields('Su Su', '  ').positionError).toBeTruthy();
  });

  it('migrates old profile people and glossary once, without duplicates, notes become position', () => {
    const profiles: ScenarioProfile[] = [
      {
        id: 'p1',
        name: 'One',
        briefing: '',
        glossary: [{ id: 1, term: 'AMC', meaning: 'Annual Maintenance Contract' }],
        directory: [
          { id: 1, name: 'Aye Chan', category: 'person', notes: 'Branch Manager', active: true },
          { id: 2, name: 'Min Thu', category: 'person', notes: 'CFO', active: true },
        ],
        createdAt: 1,
      },
      {
        id: 'p2',
        name: 'Two',
        briefing: '',
        glossary: [
          { id: 2, term: 'amc', meaning: 'duplicate term' },
          { id: 3, term: 'Kyat', meaning: 'Myanmar currency' },
        ],
        directory: [
          { id: 3, name: 'aye chan', category: 'person', notes: 'Branch Manager', active: true },
          { id: 4, name: 'Su Su', category: 'person', notes: 'Marketing Executive', active: true },
        ],
        createdAt: 2,
      },
    ];

    const first = migrateAccountPeopleAndGlossary({
      profiles,
      peopleDirectory: [],
      permanentGlossary: [],
      alreadyMigrated: false,
    });
    expect(first.peopleDirectory).toHaveLength(3);
    const aye = first.peopleDirectory.find((p) => p.name.toLowerCase() === 'aye chan');
    expect(aye?.position).toBe('Branch Manager');
    expect(aye?.department).toBe('Branches');
    expect(first.permanentGlossary.map((g) => g.term.toLowerCase()).sort()).toEqual(['amc', 'kyat']);
    expect(profiles[0].directory).toHaveLength(2);

    const second = migrateAccountPeopleAndGlossary({
      profiles,
      peopleDirectory: first.peopleDirectory,
      permanentGlossary: first.permanentGlossary,
      alreadyMigrated: true,
    });
    expect(second.peopleDirectory).toHaveLength(3);
    expect(second.permanentGlossary).toHaveLength(2);

    const again = migrateAccountPeopleAndGlossary({
      profiles,
      peopleDirectory: first.peopleDirectory,
      permanentGlossary: first.permanentGlossary,
      alreadyMigrated: false,
    });
    expect(again.peopleDirectory).toHaveLength(3);
    expect(again.permanentGlossary).toHaveLength(2);
  });

  it('filters the combo by name, Burmese name, position, and department', () => {
    const people = [
      makePerson({ name: 'Aye Chan', position: 'Branch Manager', burmeseName: 'အေးချမ်း' }),
      makePerson({ name: 'Min Thu', position: 'CFO' }),
      makePerson({ name: 'Su Su', position: 'Marketing Executive' }),
    ];
    expect(filterPeople(people, 'aye').map((p) => p.name)).toEqual(['Aye Chan']);
    expect(filterPeople(people, 'အေး').map((p) => p.name)).toEqual(['Aye Chan']);
    expect(filterPeople(people, 'cfo').map((p) => p.name)).toEqual(['Min Thu']);
    expect(filterPeople(people, 'marketing').map((p) => p.name)).toEqual(['Su Su']);
    expect(filterPeople(people, 'branches').map((p) => p.name)).toEqual(['Aye Chan']);
  });

  it('adds a whole group in one step', () => {
    const directory = [
      makePerson({ id: '1', name: 'Aye Chan', position: 'Branch Manager' }),
      makePerson({ id: '2', name: 'Ko Ko', position: 'Branch Manager' }),
      makePerson({ id: '3', name: 'Su Su', position: 'Marketing Executive' }),
    ];
    const group = peopleInGroup(directory, 'Branch Managers');
    expect(group).toHaveLength(2);
    const selected = addPeopleToMeeting([], group);
    expect(selected.map((p) => p.name).sort()).toEqual(['Aye Chan', 'Ko Ko']);
    const again = addPeopleToMeeting(selected, group);
    expect(again).toHaveLength(2);
  });

  it('puts Name (Position, Department) in the meeting context string', () => {
    const people = [
      makePerson({ name: 'Aye Chan', position: 'Branch Manager' }),
      makePerson({ name: 'Min Thu', position: 'CFO' }),
    ];
    const text = peopleToContextText(people);
    expect(text).toContain('Aye Chan (Branch Manager, Branches)');
    expect(text).toContain('Min Thu (CFO, Finance)');

    const context = buildMeetingContext({
      useGlossaryAndBriefing: true,
      glossary: [{ id: 9, term: 'PO', meaning: 'purchase order' }],
      permanentGlossary: [{ id: 1, term: 'AMC', meaning: 'Annual Maintenance Contract' }],
      selectedPeople: people,
      briefing: 'Weekly branch review',
      businessBackground: 'We sell farm machines.',
      glossaryToText,
      directoryToText: () => '',
    });
    expect(context).toContain('Business background:');
    expect(context).toContain('AMC = Annual Maintenance Contract');
    expect(context).toContain('PO = purchase order');
    expect(context).toContain('Aye Chan (Branch Manager, Branches)');
    expect(context).toContain('Min Thu (CFO, Finance)');
    expect(context).toContain('Weekly branch review');
  });
});
