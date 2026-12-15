import { assertEquals } from 'jsr:@std/assert@1';
import { filterSelfChannelTranscript } from './groqStt.ts';
import { shouldFallbackToEnglishFromElevenLabs } from './elevenlabsStt.ts';
import { generateMeetingMinutes } from './gemini.ts';

Deno.test('self-channel filter drops empty, non-English, and low-confidence segments', () => {
  assertEquals(filterSelfChannelTranscript({ text: '   ' }).dropped, true);
  assertEquals(
    filterSelfChannelTranscript({ text: 'Mingalaba', language: 'myanmar' }).dropped,
    true,
  );
  assertEquals(
    filterSelfChannelTranscript({ text: 'မင်္ဂလာပါ ခင်ဗျာ', language: 'en' }).dropped,
    true,
  );
  assertEquals(
    filterSelfChannelTranscript({
      text: 'This might be speaker bleed',
      language: 'en',
      segments: [{ no_speech_prob: 0.8, avg_logprob: -0.3 }],
    }).dropped,
    true,
  );
  assertEquals(
    filterSelfChannelTranscript({
      text: 'Garbled low logprob',
      language: 'en',
      segments: [{ no_speech_prob: 0.1, avg_logprob: -1.4 }],
    }).dropped,
    true,
  );
  assertEquals(
    filterSelfChannelTranscript({
      text: 'Thank you.',
      language: 'en',
      segments: [{ no_speech_prob: 0.5, avg_logprob: -0.4 }],
    }).dropped,
    true,
  );

  const ok = filterSelfChannelTranscript({
    text: "Let's confirm the delivery date for Friday.",
    language: 'en',
    segments: [{ no_speech_prob: 0.04, avg_logprob: -0.18 }],
  });
  assertEquals(ok.dropped, false);
  assertEquals(ok.transcript, "Let's confirm the delivery date for Friday.");
});

Deno.test('ElevenLabs English detector keeps Burmese and flags Latin/low-prob English', () => {
  assertEquals(shouldFallbackToEnglishFromElevenLabs('မင်္ဂလာပါ', 0.95), false);
  assertEquals(shouldFallbackToEnglishFromElevenLabs('မင်္ဂလာပါ Teams မှာတွေ့မယ်', 0.9), false);
  assertEquals(shouldFallbackToEnglishFromElevenLabs('Hello everyone, can you hear me?', 0.8), true);
  assertEquals(shouldFallbackToEnglishFromElevenLabs('Testing English', 0.3), true);
});

Deno.test('generateMeetingMinutes includes You (English) lines in prompt', async () => {
  const origFetch = globalThis.fetch;
  const origVertexKey = Deno.env.get('VERTEX_AI_API_KEY');
  const origSupaUrl = Deno.env.get('SUPABASE_URL');
  Deno.env.set('VERTEX_AI_API_KEY', 'test-key');
  Deno.env.delete('SUPABASE_URL');

  let capturedPrompt = '';
  globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      contents?: Array<{ parts?: Array<{ text?: string }> }>;
    };
    capturedPrompt = body.contents?.[0]?.parts?.[0]?.text ?? '';
    return Promise.resolve(
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      executiveSummary: 'Confirmed Friday delivery.',
                      chronologicalRecord: 'Team discussed delivery.',
                      decisions: ['Deliver on Friday'],
                      actionItems: ['Send invoice'],
                      openQuestions: [],
                      keyPoints: ['Friday delivery'],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  }) as typeof fetch;

  try {
    const res = await generateMeetingMinutes('', null, [
      { segmentIndex: 1, english: 'We can ship tomorrow.', burmese: 'မနက်ဖြန် ပို့နိုင်ပါတယ်။', speaker: 'them' },
      { segmentIndex: 2, english: 'Please make it Friday morning.', speaker: 'you' },
    ]);
    assertEquals(res.decisions[0], 'Deliver on Friday');
    assertEquals(capturedPrompt.includes('You (English): Please make it Friday morning.'), true);
    assertEquals(capturedPrompt.includes('[English]: We can ship tomorrow.'), true);
  } finally {
    globalThis.fetch = origFetch;
    if (origVertexKey !== undefined) Deno.env.set('VERTEX_AI_API_KEY', origVertexKey);
    else Deno.env.delete('VERTEX_AI_API_KEY');
    if (origSupaUrl !== undefined) Deno.env.set('SUPABASE_URL', origSupaUrl);
  }
});
