import { assertEquals } from 'jsr:@std/assert@1';
import { maybeSendElevenLabsLowCreditAlert } from '../_shared/notify.ts';
import { handleOwnerStats } from './index.ts';

Deno.test('owner-stats rejects non-owner with 403', async () => {
  const origFetch = globalThis.fetch;
  const origUrl = Deno.env.get('SUPABASE_URL');
  const origAnon = Deno.env.get('SUPABASE_ANON_KEY');
  const origSvc = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
  Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');

  globalThis.fetch = ((input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/auth/v1/user')) {
      return Promise.resolve(
        new Response(JSON.stringify({ id: 'user-1', email: 'user@example.com' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('/rest/v1/profiles')) {
      return Promise.resolve(
        new Response(JSON.stringify([{ is_owner: false }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    return Promise.reject(new Error(`Unexpected fetch: ${url}`));
  }) as typeof fetch;

  try {
    const res = await handleOwnerStats(
      new Request('http://localhost/owner-stats', {
        method: 'GET',
        headers: { Authorization: 'Bearer user-jwt' },
      }),
    );
    assertEquals(res.status, 403);
  } finally {
    globalThis.fetch = origFetch;
    if (origUrl !== undefined) Deno.env.set('SUPABASE_URL', origUrl);
    else Deno.env.delete('SUPABASE_URL');
    if (origAnon !== undefined) Deno.env.set('SUPABASE_ANON_KEY', origAnon);
    else Deno.env.delete('SUPABASE_ANON_KEY');
    if (origSvc !== undefined) Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', origSvc);
    else Deno.env.delete('SUPABASE_SERVICE_ROLE_KEY');
  }
});

Deno.test('low-credit alert sends once per month and dedupes via alerts_sent', async () => {
  const origFetch = globalThis.fetch;
  const origBot = Deno.env.get('TELEGRAM_BOT_TOKEN');
  const origChat = Deno.env.get('OWNER_TELEGRAM_CHAT_ID');
  const origDry = Deno.env.get('NOTIFY_DRY_RUN');

  Deno.env.set('TELEGRAM_BOT_TOKEN', 'bot-token');
  Deno.env.set('OWNER_TELEGRAM_CHAT_ID', '12345');
  Deno.env.delete('NOTIFY_DRY_RUN');

  const sentKeys = new Set<string>();
  const telegramMessages: string[] = [];

  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/rest/v1/alerts_sent')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { alert_key: string };
      if (sentKeys.has(body.alert_key)) {
        return Promise.resolve(new Response('[]', { status: 201, headers: { 'Content-Type': 'application/json' } }));
      }
      sentKeys.add(body.alert_key);
      return Promise.resolve(
        new Response(JSON.stringify([{ alert_key: body.alert_key }]), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('api.telegram.org/bot')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { text: string };
      telegramMessages.push(body.text);
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }
    return Promise.reject(new Error(`Unexpected fetch: ${url}`));
  }) as typeof fetch;

  try {
    const first = await maybeSendElevenLabsLowCreditAlert({
      creditsUsed: 24600,
      planCredits: 30000,
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      now: new Date('2026-12-15T08:00:00Z'),
    });
    assertEquals(first, { alerted: true, pct: 82 });
    assertEquals(telegramMessages.length, 1);
    assertEquals(
      telegramMessages[0],
      'Meeting Assistant: ElevenLabs at 82 % of the monthly plan — top up before the next big meeting.',
    );

    const second = await maybeSendElevenLabsLowCreditAlert({
      creditsUsed: 26000,
      planCredits: 30000,
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      now: new Date('2026-12-15T09:00:00Z'),
    });
    assertEquals(second, { alerted: false, pct: 87 });
    assertEquals(telegramMessages.length, 1);
  } finally {
    globalThis.fetch = origFetch;
    if (origBot !== undefined) Deno.env.set('TELEGRAM_BOT_TOKEN', origBot);
    else Deno.env.delete('TELEGRAM_BOT_TOKEN');
    if (origChat !== undefined) Deno.env.set('OWNER_TELEGRAM_CHAT_ID', origChat);
    else Deno.env.delete('OWNER_TELEGRAM_CHAT_ID');
    if (origDry !== undefined) Deno.env.set('NOTIFY_DRY_RUN', origDry);
    else Deno.env.delete('NOTIFY_DRY_RUN');
  }
});
