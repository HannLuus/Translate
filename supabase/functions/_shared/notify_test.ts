import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  checkAndSend12hPaymentReminders,
  sendPendingMyanmarTelegram,
  sendReceiptEmail,
  sendRejectionEmail,
} from './notify.ts';

Deno.test('Approve email (sendReceiptEmail) sends English + Burmese with expiry and app link', async () => {
  const prevDry = Deno.env.get('NOTIFY_DRY_RUN');
  const prevKey = Deno.env.get('RESEND_API_KEY');
  const prevUrl = Deno.env.get('APP_PUBLIC_URL');
  Deno.env.set('NOTIFY_DRY_RUN', 'false');
  Deno.env.set('RESEND_API_KEY', 're_test_123');
  Deno.env.set('APP_PUBLIC_URL', 'https://meetings.vetrojunction.com');

  const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    captured.push({ url, body });
    return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 });
  }) as typeof fetch;

  try {
    const res = await sendReceiptEmail({
      to: 'customer@example.com',
      packLabel: '5 hours',
      hoursAdded: 5,
      amountCurrency: 'MMK',
      amountValue: 50037,
      paymentMethod: 'myanmar_qr',
      referenceCode: 'MM-4K2P9Q',
      newBalanceSeconds: 18000,
      expiresAtIso: '2027-12-18T00:00:00.000Z',
    });
    assertEquals(res.ok, true);
    assertEquals(captured.length, 1);
    assertEquals(captured[0].url, 'https://api.resend.com/emails');
    const text = String(captured[0].body.text);
    assertStringIncludes(
      text,
      'Your 5 hours are added. Valid until 2027-12-18. Open the app: https://meetings.vetrojunction.com',
    );
    assertStringIncludes(text, 'သင့်အကောင့်သို့ 5 နာရီ ထည့်သွင်းပြီးပါပြီ။');
  } finally {
    globalThis.fetch = origFetch;
    if (prevDry === undefined) Deno.env.delete('NOTIFY_DRY_RUN');
    else Deno.env.set('NOTIFY_DRY_RUN', prevDry);
    if (prevKey === undefined) Deno.env.delete('RESEND_API_KEY');
    else Deno.env.set('RESEND_API_KEY', prevKey);
    if (prevUrl === undefined) Deno.env.delete('APP_PUBLIC_URL');
    else Deno.env.set('APP_PUBLIC_URL', prevUrl);
  }
});

Deno.test('Reject email (sendRejectionEmail) sends English + Burmese with amount and ref', async () => {
  const prevDry = Deno.env.get('NOTIFY_DRY_RUN');
  const prevKey = Deno.env.get('RESEND_API_KEY');
  Deno.env.set('NOTIFY_DRY_RUN', 'false');
  Deno.env.set('RESEND_API_KEY', 're_test_123');

  const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    captured.push({ url, body });
    return new Response(JSON.stringify({ id: 'email_2' }), { status: 200 });
  }) as typeof fetch;

  try {
    const res = await sendRejectionEmail({
      to: 'customer@example.com',
      packLabel: '5 hours',
      amountKyat: 50037,
      referenceCode: 'MM-4K2P9Q',
      reason: 'Payment not received',
    });
    assertEquals(res.ok, true);
    assertEquals(captured.length, 1);
    const text = String(captured[0].body.text);
    assertStringIncludes(
      text,
      'We could not match your payment of 50,037 Ks (ref MM-4K2P9Q). Please reply to this email or contact us with the transaction ID.',
    );
    assertStringIncludes(text, 'သင်ပေးပို့ထားသော 50,037 Ks (Ref MM-4K2P9Q) ငွေလွှဲမှုကို စစ်ဆေးတွေ့ရှိခြင်းမရှိပါ။');
  } finally {
    globalThis.fetch = origFetch;
    if (prevDry === undefined) Deno.env.delete('NOTIFY_DRY_RUN');
    else Deno.env.set('NOTIFY_DRY_RUN', prevDry);
    if (prevKey === undefined) Deno.env.delete('RESEND_API_KEY');
    else Deno.env.set('RESEND_API_KEY', prevKey);
  }
});

Deno.test('sendPendingMyanmarTelegram sends photo with caption and Approve/Reject buttons', async () => {
  const prevDry = Deno.env.get('NOTIFY_DRY_RUN');
  const prevBot = Deno.env.get('TELEGRAM_BOT_TOKEN');
  const prevChat = Deno.env.get('OWNER_TELEGRAM_CHAT_ID');
  const prevUrl = Deno.env.get('SUPABASE_URL');
  const prevKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  Deno.env.set('NOTIFY_DRY_RUN', 'false');
  Deno.env.set('TELEGRAM_BOT_TOKEN', 'bot_test_token');
  Deno.env.set('OWNER_TELEGRAM_CHAT_ID', '999999');
  Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'srv_key');

  const calls: Array<{ url: string; hasForm: boolean; caption?: string; replyMarkup?: string }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/storage/v1/object/payment-proofs/')) {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }
    if (init?.body instanceof FormData) {
      calls.push({
        url,
        hasForm: true,
        caption: String(init.body.get('caption') ?? ''),
        replyMarkup: String(init.body.get('reply_markup') ?? ''),
      });
    } else {
      calls.push({ url, hasForm: false });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    const res = await sendPendingMyanmarTelegram({
      grantId: '11111111-2222-3333-4444-555555555555',
      email: 'buyer@example.com',
      amountKyat: 50037,
      hours: 5,
      referenceCode: 'MM-4K2P9Q',
      proofPath: 'user1/proof.jpg',
    });
    assertEquals(res.ok, true);
    assertEquals(calls.length, 1);
    assertEquals(calls[0].url, 'https://api.telegram.org/botbot_test_token/sendPhoto');
    assertEquals(calls[0].hasForm, true);
    assertStringIncludes(calls[0].caption ?? '', '50,037 Ks');
    assertStringIncludes(calls[0].caption ?? '', 'MM-4K2P9Q');
    assertStringIncludes(calls[0].caption ?? '', 'buyer@example.com');
    assertStringIncludes(calls[0].replyMarkup ?? '', 'Approve');
    assertStringIncludes(calls[0].replyMarkup ?? '', 'Reject');
  } finally {
    globalThis.fetch = origFetch;
    if (prevDry === undefined) Deno.env.delete('NOTIFY_DRY_RUN');
    else Deno.env.set('NOTIFY_DRY_RUN', prevDry);
    if (prevBot === undefined) Deno.env.delete('TELEGRAM_BOT_TOKEN');
    else Deno.env.set('TELEGRAM_BOT_TOKEN', prevBot);
    if (prevChat === undefined) Deno.env.delete('OWNER_TELEGRAM_CHAT_ID');
    else Deno.env.set('OWNER_TELEGRAM_CHAT_ID', prevChat);
    if (prevUrl === undefined) Deno.env.delete('SUPABASE_URL');
    else Deno.env.set('SUPABASE_URL', prevUrl);
    if (prevKey === undefined) Deno.env.delete('SUPABASE_SERVICE_ROLE_KEY');
    else Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', prevKey);
  }
});

Deno.test('checkAndSend12hPaymentReminders sends one Telegram reminder only for 12h+ waiting payments', async () => {
  const prevDry = Deno.env.get('NOTIFY_DRY_RUN');
  const prevBot = Deno.env.get('TELEGRAM_BOT_TOKEN');
  const prevChat = Deno.env.get('OWNER_TELEGRAM_CHAT_ID');
  Deno.env.set('NOTIFY_DRY_RUN', 'false');
  Deno.env.set('TELEGRAM_BOT_TOKEN', 'bot_test_token');
  Deno.env.set('OWNER_TELEGRAM_CHAT_ID', '999999');

  const now = new Date('2026-12-18T14:00:00.000Z');
  const telegramPayloads: Array<{ text: string }> = [];
  const patchedIds: string[] = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/rest/v1/hour_grants') && (!init?.method || init.method === 'GET')) {
      return new Response(
        JSON.stringify([
          {
            id: '11111111-1111-1111-1111-111111111111',
            user_id: 'u1',
            user_email: 'old@example.com',
            hours_purchased: 5,
            amount_value: 50037,
            reference_code: 'MM-OLD123',
            proof_submitted_at: '2026-12-18T01:00:00.000Z', // 13h ago
            created_at: '2026-12-18T00:55:00.000Z',
          },
          {
            id: '22222222-2222-2222-2222-222222222222',
            user_id: 'u2',
            user_email: 'recent@example.com',
            hours_purchased: 1,
            amount_value: 12005,
            reference_code: 'MM-NEW123',
            proof_submitted_at: '2026-12-18T10:00:00.000Z', // 4h ago
            created_at: '2026-12-18T09:55:00.000Z',
          },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/sendMessage')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      telegramPayloads.push({ text: String(body.text ?? '') });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes('/rest/v1/hour_grants?id=eq.') && init?.method === 'PATCH') {
      patchedIds.push(url.split('id=eq.')[1]);
      return new Response('', { status: 204 });
    }
    return new Response('unexpected', { status: 500 });
  }) as typeof fetch;

  try {
    const out = await checkAndSend12hPaymentReminders({
      now,
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'srv_key',
    });
    assertEquals(out, { checked: 2, reminded: 1 });
    assertEquals(telegramPayloads.length, 1);
    assertStringIncludes(telegramPayloads[0].text, 'old@example.com');
    assertStringIncludes(telegramPayloads[0].text, 'MM-OLD123');
    assertEquals(patchedIds, ['11111111-1111-1111-1111-111111111111']);
  } finally {
    globalThis.fetch = origFetch;
    if (prevDry === undefined) Deno.env.delete('NOTIFY_DRY_RUN');
    else Deno.env.set('NOTIFY_DRY_RUN', prevDry);
    if (prevBot === undefined) Deno.env.delete('TELEGRAM_BOT_TOKEN');
    else Deno.env.set('TELEGRAM_BOT_TOKEN', prevBot);
    if (prevChat === undefined) Deno.env.delete('OWNER_TELEGRAM_CHAT_ID');
    else Deno.env.set('OWNER_TELEGRAM_CHAT_ID', prevChat);
  }
});
