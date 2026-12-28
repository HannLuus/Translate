import { assertEquals } from 'jsr:@std/assert@1';
import { readInterpretResult } from './textFilters.ts';

Deno.test('English speech is kept, without the internal marker', () => {
  assertEquals(readInterpretResult({ englishText: '[English] I agree.', burmeseText: '', fallbackReason: 'english_detected' }), {
    english: 'I agree.',
    burmese: '',
    failure: null,
  });
});

Deno.test('real failures are still reported', () => {
  assertEquals(readInterpretResult({ englishText: '', burmeseText: '', fallbackReason: 'empty_stt_transcript' }).failure, 'empty_stt_transcript');
});
