import { activateHourGrant, type PaymentSource } from '../_shared/activateGrant.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { parseMyanmarPaymentAmount } from '../_shared/mmPaymentParser.ts';
import {
  formatAutoConfirmedTelegramText,
  sendTelegramMessage,
  signTelegramCallback,
} from '../_shared/notify.ts';
import { rest } from '../_shared/supabaseAuth.ts';

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'POST only' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const secret = Deno.env.get('MM_NOTIFY_SECRET');
  const provided =
    req.headers.get('x-mm-notify-secret') ??
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!secret || provided !== secret) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const body = (await req.json()) as {
    source?: PaymentSource;
    amount?: number;
    sender_name?: string;
    text?: string;
    received_at?: string;
  };

  const allowedSources: PaymentSource[] = [
    'kbzpay',
    'wavepay',
    'kbzpay_api',
    'wavepay_api',
    'mmqr_api',
  ];
  const source: PaymentSource =
    body.source && allowedSources.includes(body.source) ? body.source : 'kbzpay';

  const parsedFromText = body.text ? parseMyanmarPaymentAmount(body.text) : null;
  const amount =
    parsedFromText ??
    (Number.isFinite(Number(body.amount)) && Number(body.amount) > 0
      ? Math.round(Number(body.amount))
      : null);

  if (!amount) {
    await sendTelegramMessage(
      `⚠️ Myanmar payment notification (${source}) could not parse an amount.\nText: ${body.text ?? '(empty)'}`,
    );
    return new Response(JSON.stringify({ ok: false, error: 'Could not parse amount' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const dedupeKey = await sha256Hex(
    `${source}|${amount}|${body.text ?? ''}|${body.received_at ?? ''}`,
  );
  const existingNotif = await rest(`payment_notifications?dedupe_key=eq.${dedupeKey}&select=dedupe_key,matched,grant_id`);
  if (existingNotif.ok) {
    const prev = (await existingNotif.json()) as { matched: boolean; grant_id?: string | null }[];
    if (prev.length > 0) {
      return new Response(
        JSON.stringify({ ok: true, duplicate: true, matched: prev[0].matched, grant_id: prev[0].grant_id }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }
  }

  const cutoff48h = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
  const matchRes = await rest(
    `hour_grants?payment_method=eq.myanmar_qr&status=eq.pending&amount_value=eq.${amount}&created_at=gte.${encodeURIComponent(cutoff48h)}&select=id,user_id,user_email,hours_purchased,amount_value,reference_code`,
  );
  if (!matchRes.ok) {
    return new Response(JSON.stringify({ error: await matchRes.text() }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const matches = (await matchRes.json()) as {
    id: string;
    user_id: string;
    user_email?: string | null;
    hours_purchased: number;
    amount_value: number;
    reference_code?: string | null;
  }[];

  if (matches.length === 1) {
    const grant = matches[0];
    const act = await activateHourGrant({
      grantId: grant.id,
      source,
      externalRef: dedupeKey,
    });
    await rest('payment_notifications', {
      method: 'POST',
      body: JSON.stringify({
        dedupe_key: dedupeKey,
        source,
        amount_mmk: amount,
        grant_id: grant.id,
        matched: true,
      }),
    });
    if (act.ok && !act.alreadyActive) {
      await sendTelegramMessage(
        formatAutoConfirmedTelegramText({
          email: grant.user_email ?? grant.user_id,
          amountKyat: amount,
          hours: Number(grant.hours_purchased),
        }),
      );
    }
    return new Response(
      JSON.stringify({
        ok: true,
        matched: true,
        grant_id: grant.id,
        already_active: Boolean(act.alreadyActive),
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  await rest('payment_notifications', {
    method: 'POST',
    body: JSON.stringify({
      dedupe_key: dedupeKey,
      source,
      amount_mmk: amount,
      grant_id: null,
      matched: false,
    }),
  });

  if (matches.length === 0) {
    await sendTelegramMessage(
      `⚠️ Myanmar payment received (${source}): ${amount.toLocaleString('en-US')} Ks` +
        `${body.sender_name ? ` from ${body.sender_name}` : ''}. No open order matched in last 48h — check owner panel.`,
    );
  } else {
    const first = matches[0];
    const cData = await signTelegramCallback('c', first.id);
    const rData = await signTelegramCallback('r', first.id);
    await sendTelegramMessage(
      `⚠️ Myanmar payment received (${source}): ${amount.toLocaleString('en-US')} Ks matched ${matches.length} open orders. Please confirm manually in owner panel.`,
      [[{ text: `✅ Confirm ${first.reference_code ?? first.id.slice(0, 6)}`, callback_data: cData }, { text: '❌ Reject', callback_data: rData }]],
    );
  }

  return new Response(
    JSON.stringify({ ok: true, matched: false, matches: matches.length }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});
