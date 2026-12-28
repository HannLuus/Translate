import { describe, expect, it } from 'vitest';
import { askLinesAfter, mergeBotLines } from '../lib/botLines';
import { addRoomPeople, applyRoomVoices, type RoomVoicesJob } from '../lib/roomVoices';
import type { TranslationSegment } from '../types';

const rows = [
  { segmentIndex: 1, english: 'Hello', speaker: 'Room PC' },
  { segmentIndex: 2, english: 'Price is old', speaker: 'Room PC' },
  { segmentIndex: 1, english: 'Other day', speaker: 'Hann Luus' },
];
const job = (names: Record<string, string>): RoomVoicesJob => ({
  id: 'j', bot_meeting_id: 'b', participant_id: 9, device_name: 'Room PC', status: 'done', detail: null, names,
  result: { voices: [], lines: [{ idx: 1, voice: '1', english: 'Hello ' }, { idx: 2, voice: '2', english: 'Price is old' }] },
});

describe('room voices', () => {
  it('names the lines, keeps other people, and can be renamed later', () => {
    const once = applyRoomVoices(rows, [job({ '1': 'Ko Ko' })]);
    expect(once.map((r) => r.speaker)).toEqual(['Ko Ko', 'Room voice 2', 'Hann Luus']);
    expect(applyRoomVoices(once, [job({ '1': 'Ma Ma', '2': 'U Ba' })]).map((r) => r.speaker)).toEqual(['Ma Ma', 'U Ba', 'Hann Luus']);
    expect(applyRoomVoices(rows, [job({})])).toEqual(rows);
    const unsure = job({ '2': 'U Ba' });
    unsure.result!.lines[0].voice = '';
    expect(applyRoomVoices(rows, [unsure])[0].speaker).toBe('Speaker in the room');
  });

  it('adds the named people to the attendance once, with their position', () => {
    const snap = {
      ids: ['a'], people: [{ id: 'a', name: 'Room PC', position: '', department: '', joinedAt: '2026-12-28T04:00:00Z' }],
      attendanceBlock: 'Present: Room PC · Joined late: Room PC 11:03',
    };
    const known = [{ id: 'k', name: 'Ko Ko', position: 'Technician' }];
    const one = addRoomPeople(snap, [job({ '1': 'ko ko', '2': 'Room PC' })], known);
    expect(one.attendanceBlock).toBe('Present: Room PC, ko ko (Technician) · Joined late: Room PC 11:03');
    expect(one.people[1].joinedAt).toBe('2026-12-28T04:00:00Z');
    expect(addRoomPeople(one, [job({ '1': 'Ma Ma' })], known).people.map((p) => p.name)).toEqual(['Room PC', 'Ma Ma']);
  });
});

describe('late bot lines', () => {
  const make = (l: { idx: number; english: string; speaker: string }): TranslationSegment => ({
    id: l.idx, segmentIndex: l.idx, text: l.english, shownAt: 0, speakerName: l.speaker,
  });
  const line = (idx: number) => ({ idx, speaker: 'A', burmese: '', english: `line ${idx}` });

  it('a line that is ready late still lands in its place; a removed line stays away', () => {
    const seen = new Set<number>();
    let list = mergeBotLines([], [line(1), line(3)], seen, make);
    expect(askLinesAfter(3)).toBe(0);
    list = mergeBotLines(list, [line(1), line(2), line(3)], seen, make);
    expect(list.map((s) => s.segmentIndex)).toEqual([1, 2, 3]);
    const removed = list.filter((s) => s.segmentIndex !== 2);
    expect(mergeBotLines(removed, [line(1), line(2), line(3)], seen, make)).toBe(removed);
  });
});
