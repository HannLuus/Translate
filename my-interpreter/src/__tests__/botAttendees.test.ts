import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BotAttendeeStrip } from '../components/BotAttendeeStrip';
import { LanguageProvider } from '../i18n';
import { en } from '../i18n/en';
import { my } from '../i18n/my';
import {
  buildAttendanceBlock,
  matchDirectoryPerson,
  normalizePersonName,
  rematchAttendees,
  speakerLabelFor,
} from '../lib/botAttendeeMatch';

function wrap(node: ReturnType<typeof createElement>) {
  return renderToStaticMarkup(createElement(LanguageProvider, null, node));
}

describe('Task 23 — bot attendees', () => {
  it('normalises titles, guest tags, and phone numbers', () => {
    expect(normalizePersonName('Mr Aye Chan (Guest)')).toBe('aye chan');
    expect(normalizePersonName('0912345678')).toBe('');
  });

  it('matches directory names and never a single common word', () => {
    const directory = [
      { id: 'p1', name: 'Aye Chan', position: 'Branch Manager' },
      { id: 'p2', name: 'Su Su Win', position: 'Marketing Executive' },
    ];
    expect(matchDirectoryPerson('Aye Chan Win', directory)?.id).toBe('p1');
    expect(matchDirectoryPerson('Aye', directory)).toBeNull();
    expect(matchDirectoryPerson('အေးချမ်း', [{ id: 'b1', name: 'အေးချမ်း', position: 'CFO' }])?.id).toBe('b1');
    expect(matchDirectoryPerson('အေး', [{ id: 'b1', name: 'အေးချမ်း', position: 'CFO' }])).toBeNull();
  });

  it('builds the minutes attendance block once per person', () => {
    const block = buildAttendanceBlock(
      [
        {
          participantId: 1,
          name: 'Aye Chan',
          displayName: 'Aye Chan',
          isHost: true,
          joinedAt: '2026-12-24T04:00:00.000Z',
          leftAt: null,
          matchedPersonId: 'p1',
          position: 'Branch Manager',
        },
        {
          participantId: 2,
          name: 'Ko Ko',
          displayName: 'Ko Ko',
          isHost: false,
          joinedAt: '2026-12-24T04:00:00.000Z',
          leftAt: '2026-12-24T04:40:00.000Z',
          matchedPersonId: null,
          position: null,
        },
      ],
      '2026-12-24T04:00:00.000Z',
      '2026-12-24T05:00:00.000Z',
    );
    expect(block).toContain('Present: Aye Chan (Branch Manager), Ko Ko');
    expect(block).toContain('Left early: Ko Ko');
  });

  it('uses the directory name on the timeline when matched', () => {
    const attendees = rematchAttendees(
      [
        {
          participantId: 1,
          name: 'Aye Chan Win',
          isHost: false,
          joinedAt: null,
          leftAt: null,
          matchedPersonId: null,
          position: null,
        },
      ],
      [{ id: 'p1', name: 'Aye Chan', position: 'Branch Manager' }],
    );
    expect(speakerLabelFor('Aye Chan Win', attendees)).toEqual({
      name: 'Aye Chan',
      position: 'Branch Manager',
    });
  });

  it('renders the calm in-meeting strip and the unmatched prompt', () => {
    const html = wrap(
      createElement(BotAttendeeStrip, {
        attendees: [
          {
            participantId: 1,
            name: 'Aye Chan',
            displayName: 'Aye Chan',
            isHost: true,
            joinedAt: '2026-12-24T04:00:00.000Z',
            leftAt: null,
            matchedPersonId: 'p1',
            position: 'Branch Manager',
          },
          {
            participantId: 2,
            name: 'Ko Ko',
            displayName: 'Ko Ko',
            isHost: false,
            joinedAt: '2026-12-24T04:00:00.000Z',
            leftAt: null,
            matchedPersonId: null,
            position: null,
          },
        ],
        dismissedIds: [],
        onAddPerson: () => {},
        onDismiss: () => {},
      }),
    );
    expect(html).toContain('In the meeting (2)');
    expect(html).toContain('New person: Ko Ko — add name and position?');
    expect(html).toContain('Two people on one device show as one name.');
    expect(html).toContain(en.wizardAdd);
  });

  it('keeps EN/MY key parity including task 23 strings', () => {
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
    expect(en.botInMeeting).toContain('In the meeting');
  });
});
