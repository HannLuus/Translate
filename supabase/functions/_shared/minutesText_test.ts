import { assert, assertEquals } from 'jsr:@std/assert@1';
import { buildMeetingSource, chunkLines, joinSections, parseDiscussion, parseSections, renderDiscussion } from './minutesText.ts';

const lines = Array.from({ length: 400 }, (_, i) => ({
  english: `Line ${i} ` + 'x'.repeat(290),
  burmese: 'က'.repeat(300),
  speaker: i % 2 ? 'Ko Ko' : 'Hann Luus',
  segmentIndex: i + 1,
}));

Deno.test('a long meeting is never cut: first and last line are always there, with names', () => {
  for (const cap of [1_000_000, 1000]) {
    const src = buildMeetingSource(lines, cap);
    for (let i = 0; i < 400; i++) assert(src.includes(`Line ${i} `));
    assert(src.startsWith('--- 1 · Hann Luus ---'));
    assertEquals(src.includes('[Burmese]'), cap === 1_000_000);
  }
});

Deno.test('transcript parts together hold every line once', () => {
  const chunks = chunkLines(lines, 14_000);
  assert(chunks.length > 5);
  assertEquals(chunks.flat().length, 400);
});

Deno.test('topics become headings and bullets', () => {
  const t = parseDiscussion([{ topic: '1. Price', points: [{ speaker: 'Ko Ko', text: 'Too old' }, 'Plain'], outcome: 'Update' }, { topic: 'Empty', points: [] }]);
  assertEquals(renderDiscussion(t), '## 1. Price\n- Ko Ko: Too old\n- Plain\n- Outcome: Update');
});

Deno.test('sections: same speaker joined, topic over the cut joined, junk ignored', () => {
  const a = parseSections([{ heading: 'Price', turns: [{ speaker: 'A', text: 'one' }, { speaker: 'A', text: 'two' }, null] }, 'x']);
  assertEquals(a[0].turns, [{ speaker: 'A', text: 'one two' }]);
  assertEquals(joinSections([a, parseSections([{ heading: 'price', turns: [{ speaker: 'B', text: 'three' }] }])]).length, 1);
});
