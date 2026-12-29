import { assert, assertEquals } from 'jsr:@std/assert@1';
import { assignLines, fillGaps, pickClip, recordingGone, summarizeVoices, textMatch, toMeetingTime, type SpokenWord } from './roomVoicesCore.ts';

const say = (voice: string, start: number, text: string): SpokenWord[] =>
  text.split(' ').map((t, i) => ({ voice, start: start + i * 0.5, end: start + i * 0.5 + 0.4, text: t }));

Deno.test('recording pieces go back to meeting time', () => {
  const parts = [{ file: 0, meeting: 100, duration: 10 }, { file: 10, meeting: 500, duration: 5 }];
  assertEquals(toMeetingTime(4, parts), 104);
  assertEquals(toMeetingTime(12, parts), 502);
});

Deno.test('each line gets the voice that said it, also when its time is late or missing', () => {
  const words = [
    ...say('a', 10, 'we need the new price list today'),
    ...say('b', 16, 'the commission is too low for us'),
    ...say('a', 60, 'please send the report before friday'),
    ...say('b', 90, 'thank you everybody goodbye now'),
  ];
  const line = (idx: number, startedAtRel: number, burmese: string) => ({ idx, startedAtRel, burmese, english: burmese });
  const got = assignLines([
    line(1, 14.6, 'we need the new price list today'),
    line(2, 20.8, 'the commission is too low for us'),
    line(3, 88, 'please send the report before friday'),
    line(4, 0, 'thank you everybody goodbye now'),
  ], words);
  assertEquals(got.map((l) => [l.idx, l.voice]), [[1, 'a'], [2, 'b'], [3, 'a'], [4, 'b']]);
});

Deno.test('a line without sound stays unassigned; a cough is not a person', () => {
  assertEquals(assignLines([{ idx: 1, startedAtRel: 500, burmese: 'x', english: 'x' }], say('a', 10, 'hello there')), []);
  const words = [...say('s0', 0, 'one two three four five six seven eight nine ten'), ...say('s1', 20, 'hm')];
  const out = summarizeVoices([{ idx: 1, voice: 's0', english: 'Long' }, { idx: 2, voice: 's1', english: 'Hm' }], words);
  assertEquals(out.voices.map((v) => v.id), ['1']);
  assertEquals(out.lines.map((l) => l.idx), [1]);
});

Deno.test('the sound clip has one voice only and is short', () => {
  const words = [...say('a', 0, 'yes'), ...say('b', 1, 'one two three four five six'), ...say('a', 5, 'x '.repeat(60).trim())];
  const clip = pickClip(words, 'b')!;
  assert(clip.start >= 0.8 && clip.start + clip.seconds < 5);
  assert(pickClip(words, 'a')!.seconds <= 9.5);
});

Deno.test('text match', () => {
  assertEquals(textMatch('မင်္ဂလာပါ', 'မင်္ဂလာ ပါ'), 1);
  assertEquals(textMatch('', 'abc'), 0);
});

Deno.test('a word stretched over minutes never makes a long clip or a fake talker', () => {
  const words = [...say('a', 0, 'one two three four'), { voice: 'a', start: 10, end: 240, text: 'hm' }, ...say('a', 241, 'five six')];
  const clip = pickClip(words, 'a')!;
  assert(clip.start < 1 && clip.seconds < 3);
  assert(summarizeVoices([{ idx: 1, voice: 'a', english: 'x' }], words).voices[0].seconds < 6);
});

Deno.test('unclear lines: same person around it, or nobody', () => {
  const line = (idx: number, startedAtRel: number) => ({ idx, startedAtRel, burmese: '', english: `l${idx}` });
  const lines = [line(1, 10), line(2, 20), line(3, 30), line(4, 40), line(5, 50), line(6, 300)];
  const v = (idx: number, voice: string) => ({ idx, voice, english: `l${idx}` });
  assertEquals(fillGaps(lines, [v(1, '1'), v(3, '1'), v(5, '2')]).map((l) => l.voice), ['1', '1', '1', '', '2', '']);
});

Deno.test('a deleted or expired recording is gone; a waiting or partly kept one is not', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  assertEquals(recordingGone([], now, null), false);
  assertEquals(recordingGone([], now, '2026-12-29T11:50:00Z'), false);
  assertEquals(recordingGone([], now, '2026-12-28T11:50:00Z'), true);
  assertEquals(recordingGone([{ id: 'a', status: { code: 'done' }, expires_at: null }], now, null), false);
  assertEquals(recordingGone([{ id: 'a', status: { code: 'done' }, expires_at: '2026-12-30T00:00:00Z' }], now, null), false);
  assertEquals(recordingGone([{ id: 'a', status: { code: 'done' }, expires_at: '2026-12-29T11:00:00Z' }], now, null), true);
  assertEquals(recordingGone([{ id: 'a', status: { code: 'deleted' } }], now, null), true);
  assertEquals(recordingGone([{ id: 'a', status: { code: 'deleted' } }, { id: 'b', status: { code: 'done' } }], now, null), false);
});
