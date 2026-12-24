import { assertEquals } from 'jsr:@std/assert@1';
import {
  applyParticipantEvent,
  attendeesStillInCall,
  buildAttendanceBlock,
  isBotParticipant,
  matchDirectoryPerson,
  normalizePersonName,
  type AttendeeRecord,
} from './botAttendees.ts';

Deno.test('normalise strips titles, guest tags, and digits-only names', () => {
  assertEquals(normalizePersonName('  Mr Aye Chan  '), 'aye chan');
  assertEquals(normalizePersonName('Daw Su Su Win (Guest)'), 'su su win');
  assertEquals(normalizePersonName('Ko Ko Lwin (External)'), 'ko ko lwin');
  assertEquals(normalizePersonName('Dr Min Thu'), 'min thu');
  assertEquals(normalizePersonName('0912345678'), '');
  assertEquals(normalizePersonName('+95 9 123 456 789'), '');
});

Deno.test('match exact, subset of two words, never a single common word', () => {
  const directory = [
    { id: 'p1', name: 'Aye Chan', position: 'Branch Manager' },
    { id: 'p2', name: 'Su Su Win', position: 'Marketing Executive' },
    { id: 'p3', name: 'Min', position: 'Driver' },
  ];
  assertEquals(matchDirectoryPerson('Aye Chan', directory)?.id, 'p1');
  assertEquals(matchDirectoryPerson('Mr Aye Chan (Guest)', directory)?.id, 'p1');
  assertEquals(matchDirectoryPerson('Aye Chan Win', directory)?.id, 'p1');
  assertEquals(matchDirectoryPerson('Aye', directory), null);
  assertEquals(matchDirectoryPerson('Min', directory)?.id, 'p3');
  assertEquals(matchDirectoryPerson('Chan', directory), null);
  assertEquals(matchDirectoryPerson('09111222333', directory), null);
});

Deno.test('Burmese-script names match only when identical', () => {
  const directory = [
    { id: 'b1', name: 'အေးချမ်း', position: 'Branch Manager', burmeseName: 'အေးချမ်း' },
    { id: 'b2', name: 'Aye Chan', position: 'CFO', burmeseName: 'အေးချမ်းမောင်' },
  ];
  assertEquals(matchDirectoryPerson('အေးချမ်း', directory)?.id, 'b1');
  assertEquals(matchDirectoryPerson('အေးချမ်းမောင်', directory)?.id, 'b2');
  assertEquals(matchDirectoryPerson('အေး', directory), null);
});

Deno.test('bot self-exclusion by name, platform, and extra data', () => {
  assertEquals(isBotParticipant({ id: 9, name: 'Myanmar Meeting Assistant' }), true);
  assertEquals(isBotParticipant({ id: 9, name: 'Aye Chan', platform: 'bot' }), true);
  assertEquals(isBotParticipant({ id: 9, name: 'Aye Chan', extra_data: { is_bot: true } }), true);
  assertEquals(isBotParticipant({ id: 1, name: 'Aye Chan', platform: 'teams' }), false);
});

Deno.test('attendee map join, leave, and rejoin keeps one row', () => {
  const map = new Map<number, AttendeeRecord>();
  const join1 = applyParticipantEvent(
    map,
    'participant_events.join',
    { id: 1, name: 'Aye Chan', is_host: true },
    { absolute: '2026-12-24T04:00:00.000Z' },
    '2026-12-24T04:00:00.000Z',
  );
  assertEquals(join1?.joinedAt, '2026-12-24T04:00:00.000Z');
  applyParticipantEvent(
    map,
    'participant_events.leave',
    { id: 1, name: 'Aye Chan' },
    { absolute: '2026-12-24T04:40:00.000Z' },
    '2026-12-24T04:40:00.000Z',
  );
  assertEquals(map.get(1)?.leftAt, '2026-12-24T04:40:00.000Z');
  applyParticipantEvent(
    map,
    'participant_events.join',
    { id: 1, name: 'Aye Chan', is_host: true },
    { absolute: '2026-12-24T04:50:00.000Z' },
    '2026-12-24T04:50:00.000Z',
  );
  const row = map.get(1)!;
  assertEquals(map.size, 1);
  assertEquals(row.joinedAt, '2026-12-24T04:00:00.000Z');
  assertEquals(row.leftAt, null);
  assertEquals(row.visits.length, 2);
  assertEquals(attendeesStillInCall(map), 1);

  applyParticipantEvent(
    map,
    'participant_events.join',
    { id: 99, name: 'Myanmar Meeting Assistant' },
    { absolute: '2026-12-24T04:00:00.000Z' },
    '2026-12-24T04:00:00.000Z',
  );
  assertEquals(map.size, 1);
});

Deno.test('minutes attendance block lists present, left early, joined late once', () => {
  const block = buildAttendanceBlock(
    [
      {
        name: 'Aye Chan',
        displayName: 'Aye Chan',
        position: 'Branch Manager',
        joinedAt: '2026-12-24T04:00:00.000Z',
        leftAt: null,
      },
      {
        name: 'Su Su Win',
        displayName: 'Su Su Win',
        position: 'Marketing Executive',
        joinedAt: '2026-12-24T04:12:00.000Z',
        leftAt: null,
      },
      {
        name: 'Ko Ko',
        displayName: 'Ko Ko',
        position: null,
        joinedAt: '2026-12-24T04:00:00.000Z',
        leftAt: '2026-12-24T04:40:00.000Z',
      },
    ],
    '2026-12-24T04:00:00.000Z',
    '2026-12-24T05:00:00.000Z',
  );
  assertEquals(block.includes('Present: Aye Chan (Branch Manager), Su Su Win (Marketing Executive), Ko Ko'), true);
  assertEquals(block.includes('Left early: Ko Ko'), true);
  assertEquals(block.includes('Joined late: Su Su Win'), true);
});
