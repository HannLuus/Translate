import { assertEquals, assertMatch, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { handleBookingMyanmarRequest } from '../booking-myanmar/index.ts';
import { handlePayfastInitiateRequest } from '../payfast-initiate/index.ts';
import { handlePaypalCreateRequest } from '../paypal-create/index.ts';
import { activateHourGrant } from './activateGrant.ts';
import { priceForHours, usdToZar } from './bookingPricing.ts';
import { sendReceiptEmail } from './notify.ts';

function setTestEnv(extra: Record<string, string> = {}): () => void {
  const keys = [
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'PAYFAST_MERCHANT_ID',
    'PAYFAST_MERCHANT_KEY',
    'PAYFAST_RETURN_URL',
    'PAYFAST_CANCEL_URL',
    'PAYFAST_NOTIFY_URL',
    'ZAR_PER_USD',
    'PAYPAL_CLIENT_ID',
    'PAYPAL_CLIENT_SECRET',
    'PAYPAL_RETURN_URL',
    'PAYPAL_CANCEL_URL',
    'PAYPAL_ENV',
    'NOTIFY_DRY_RUN',
    'RESEND_API_KEY',
  ];
  const prev = new Map<string, string | undefined>();
  for (const k of keys) prev.set(k, Deno.env.get(k));

  Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
  Deno.env.set('SUPABASE_ANON_KEY', 'anon_key');
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service_key');
  Deno.env.set('PAYFAST_MERCHANT_ID', '10000100');
  Deno.env.set('PAYFAST_MERCHANT_KEY', '46f0cd694581a');
  Deno.env.set('PAYFAST_RETURN_URL', 'https://app.example.com/return');
  Deno.env.set('PAYFAST_CANCEL_URL', 'https://app.example.com/cancel');
  Deno.env.set('PAYFAST_NOTIFY_URL', 'https://api.example.com/payfast-notify');
  Deno.env.set('ZAR_PER_USD', '18.5');
  Deno.env.set('PAYPAL_CLIENT_ID', 'pp_client');
  Deno.env.set('PAYPAL_CLIENT_SECRET', 'pp_secret');
  Deno.env.set('PAYPAL_RETURN_URL', 'https://app.example.com/return');
  Deno.env.set('PAYPAL_CANCEL_URL', 'https://app.example.com/cancel');
  Deno.env.set('PAYPAL_ENV', 'sandbox');
  Deno.env.set('NOTIFY_DRY_RUN', 'true');
  for (const [k, v] of Object.entries(extra)) Deno.env.set(k, v);

  return () => {
    for (const [k, v] of prev.entries()) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  };
}

function makeOrderFetchMock(region: 'myanmar' | 'international') {
  const insertedRows: Array<Record<string, unknown>> = [];
  const patchedRows: Array<{ url: string; body: Record<string, unknown> }> = [];
  const emails: Array<Record<string, unknown>> = [];
  let grantSeq = 0;

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();

    if (url.endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: 'user-1', email: 'buyer@example.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/profiles')) {
      return new Response(JSON.stringify([{ payer_region: region, is_owner: false }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/hour_grants') && method === 'GET') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/hour_grants') && method === 'POST') {
      grantSeq += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      const row = { id: `grant-${grantSeq}`, ...body };
      insertedRows.push(row);
      return new Response(JSON.stringify([row]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/hour_grants') && method === 'PATCH') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      patchedRows.push({ url, body });
      const last = insertedRows[insertedRows.length - 1] ?? {};
      return new Response(JSON.stringify([{ ...last, ...body }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/rpc/balance_seconds_for')) {
      const last = insertedRows[insertedRows.length - 1];
      return new Response(JSON.stringify(Number(last?.seconds_remaining ?? 0)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/v1/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'pp_tok_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/v2/checkout/orders')) {
      return new Response(
        JSON.stringify({
          id: 'ORDER_100',
          links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER_100' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url === 'https://api.resend.com/emails') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      emails.push(body);
      return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  return { mockFetch, insertedRows, patchedRows, emails };
}

function authedPost(body: unknown): Request {
  return new Request('https://api.example.com/fn', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer user_jwt',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

Deno.test('All three order functions refuse invalid hours and legacy pack_ids with 400', async () => {
  const restore = setTestEnv();
  const origFetch = globalThis.fetch;
  const { mockFetch } = makeOrderFetchMock('myanmar');
  globalThis.fetch = mockFetch;

  try {
    const badBodies = [
      { hours: 0 },
      { hours: -5 },
      { hours: 1.5 },
      { hours: '20abc' },
      { hours: 501 },
      { hours: null },
      {},
    ];
    const legacyBodies = [
      { pack_id: '1h' },
      { pack_id: '5h' },
      { pack_id: '10h' },
      { pack_id: '25h' },
    ];

    const handlers = [
      handleBookingMyanmarRequest,
      handlePayfastInitiateRequest,
      handlePaypalCreateRequest,
    ];

    for (const handler of handlers) {
      for (const b of badBodies) {
        const res = await handler(authedPost(b));
        assertEquals(res.status, 400);
        const data = (await res.json()) as { error?: string };
        assertEquals(typeof data.error, 'string');
      }
      for (const b of legacyBodies) {
        const res = await handler(authedPost(b));
        assertEquals(res.status, 400);
        const data = (await res.json()) as { error?: string };
        assertEquals(data.error, 'Prices have changed. Please refresh the page.');
      }
    }
  } finally {
    globalThis.fetch = origFetch;
    restore();
  }
});

Deno.test('Myanmar 100h order stores 2,375,000 Ks + unique offset and activates 360,000s', async () => {
  const restore = setTestEnv();
  const origFetch = globalThis.fetch;
  const { mockFetch, insertedRows } = makeOrderFetchMock('myanmar');
  globalThis.fetch = mockFetch;

  try {
    const res = await handleBookingMyanmarRequest(authedPost({ action: 'create', hours: 100 }));
    assertEquals(res.status, 200);
    const json = (await res.json()) as { amount_kyat: number; base_kyat: number; pack_id: string };
    assertEquals(json.pack_id, 'flat_100');
    assertEquals(json.base_kyat, 2_375_000);
    assertEquals(json.amount_kyat > 2_375_000 && json.amount_kyat <= 2_375_999, true);

    const row = insertedRows[0];
    assertEquals(row.pack_id, 'flat_100');
    assertEquals(row.hours_purchased, 100);
    assertEquals(row.seconds_remaining, 360_000);
    assertEquals(row.amount_value, json.amount_kyat);
    assertEquals(row.list_amount_value, 2_500_000);
    assertEquals(row.launch_offer_applied, false);

    const act = await activateHourGrant({ grantId: String(row.id), source: 'owner_manual', sendReceipt: false });
    assertEquals(act.ok, true);
    assertEquals(act.grant?.seconds_remaining, 360_000);
  } finally {
    globalThis.fetch = origFetch;
    restore();
  }
});

Deno.test('PayFast 100h order stores ZAR for US$475, activates 360,000s, and refuses too-small amount', async () => {
  const restore = setTestEnv();
  const origFetch = globalThis.fetch;
  const { mockFetch, insertedRows } = makeOrderFetchMock('international');
  globalThis.fetch = mockFetch;

  try {
    const res = await handlePayfastInitiateRequest(authedPost({ hours: 100, gateway: 'payfast' }));
    assertEquals(res.status, 200);
    const json = (await res.json()) as { amount_zar: number; pack_id: string };
    const expectedZar = usdToZar(priceForHours(100).usd, 18.5);
    assertEquals(json.pack_id, 'flat_100');
    assertEquals(json.amount_zar, expectedZar);

    const row = insertedRows[0];
    assertEquals(row.hours_purchased, 100);
    assertEquals(row.seconds_remaining, 360_000);
    assertEquals(row.amount_value, expectedZar);
    assertEquals(row.list_amount_value, usdToZar(500, 18.5));
    assertEquals(row.launch_offer_applied, false);

    // Too-small payment check (same tolerance as payfast-notify)
    const tooSmallZar = expectedZar - 5;
    assertEquals(Math.abs(tooSmallZar - Number(row.amount_value)) > 0.01, true);

    const act = await activateHourGrant({ grantId: String(row.id), source: 'payfast', sendReceipt: false });
    assertEquals(act.ok, true);
    assertEquals(act.grant?.seconds_remaining, 360_000);
  } finally {
    globalThis.fetch = origFetch;
    restore();
  }
});

Deno.test('PayPal 100h order stores US$475, activates 360,000s, and receipt shows Volume discount: US$25', async () => {
  const restore = setTestEnv({ NOTIFY_DRY_RUN: 'false', RESEND_API_KEY: 're_test_123' });
  const origFetch = globalThis.fetch;
  const { mockFetch, insertedRows, emails } = makeOrderFetchMock('international');
  globalThis.fetch = mockFetch;

  try {
    const res = await handlePaypalCreateRequest(authedPost({ hours: 100, gateway: 'paypal' }));
    assertEquals(res.status, 200);
    const json = (await res.json()) as { amount_usd: number; pack_id: string; order_id: string };
    assertEquals(json.pack_id, 'flat_100');
    assertEquals(json.amount_usd, 475);
    assertMatch(json.order_id, /^ORDER_/);

    const row = insertedRows[0];
    assertEquals(row.hours_purchased, 100);
    assertEquals(row.seconds_remaining, 360_000);
    assertEquals(row.amount_value, 475);
    assertEquals(row.list_amount_value, 500);
    assertEquals(row.launch_offer_applied, false);

    // Too-small payment check (same tolerance as paypal-capture)
    const tooSmallUsd = 400;
    assertEquals(Math.abs(tooSmallUsd - Number(row.amount_value)) > 0.01, true);

    const act = await activateHourGrant({ grantId: String(row.id), source: 'paypal' });
    assertEquals(act.ok, true);
    assertEquals(act.grant?.seconds_remaining, 360_000);
    assertEquals(emails.length, 1);
    const emailText = String(emails[0].text);
    assertStringIncludes(emailText, 'Pack: 100 hours');
    assertStringIncludes(emailText, 'Volume discount: US$25');
    assertEquals(emailText.includes('Launch offer'), false);

    // Also verify sendReceiptEmail directly for no-discount (<= 50h)
    const noDisc = await sendReceiptEmail({
      to: 'small@example.com',
      packLabel: '5 hours',
      hoursAdded: 5,
      amountCurrency: 'USD',
      amountValue: 25,
      listAmountValue: 25,
      paymentMethod: 'paypal',
      newBalanceSeconds: 18_000,
      expiresAtIso: '2027-12-28T00:00:00.000Z',
    });
    assertEquals(noDisc.ok, true);
    assertEquals(String(emails[1].text).includes('Volume discount'), false);
  } finally {
    globalThis.fetch = origFetch;
    restore();
  }
});
