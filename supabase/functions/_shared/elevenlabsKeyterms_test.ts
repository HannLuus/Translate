import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { sanitizeKeyterms } from './elevenlabsStt.ts';

Deno.test('sanitizeKeyterms drops long, many-word and bracketed text', () => {
  const long = 'x'.repeat(51);
  const out = sanitizeKeyterms([
    'Aye Chan (Branch Manager, Branches)',
    long,
    'one two three four five six',
    'Hino  truck',
    'Hino truck',
    'a',
  ]);
  assertEquals(out, ['Aye Chan', 'Hino truck']);
  assertEquals(out.every((t) => t.length <= 50), true);
});

Deno.test('sanitizeKeyterms removes characters ElevenLabs rejects (< > [ ] { } \\)', () => {
  assertEquals(sanitizeKeyterms(['Ko <Win> Tun', 'plan [A]', 'a{b}c', 'path\\x', 'Okay Term']), ['Ko Win Tun', 'plan A', 'a b c', 'path x', 'Okay Term']);
});
