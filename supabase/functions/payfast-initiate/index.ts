import {
  formatHoursLabel,
  hoursToSeconds,
  packIdForHours,
  priceForHours,
  resolveOrderHours,
  usdToZar,
} from '../_shared/bookingPricing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { buildPayfastSignature } from '../_shared/payfast.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

function payfastProcessUrl(): string {
  return Deno.env.get('PAYFAST_SANDBOX') === 'true'
    ? 'https://sandbox.payfast.co.za/eng/process'
    : 'https://www.payfast.co.za/eng/process';
}

export async function handlePayfastInitiateRequest(req: Request): Promise<Response> {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'POST only' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const merchantId = Deno.env.get('PAYFAST_MERCHANT_ID');
  const merchantKey = Deno.env.get('PAYFAST_MERCHANT_KEY');
  const returnUrl = Deno.env.get('PAYFAST_RETURN_URL');
  const cancelUrl = Deno.env.get('PAYFAST_CANCEL_URL') ?? returnUrl;
  const notifyUrl = Deno.env.get('PAYFAST_NOTIFY_URL');
  if (!merchantId || !merchantKey || !returnUrl || !cancelUrl || !notifyUrl) {
    return new Response(JSON.stringify({ error: 'PayFast is not configured on the server' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const user = await getUserFromRequest(req);
  if (!user) return unauthorized();

  const body = (await req.json()) as { hours?: unknown; pack_id?: string; gateway?: string };
  if (body.gateway && body.gateway !== 'payfast') {
    return new Response(JSON.stringify({ error: 'Use gateway payfast' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const resolved = resolveOrderHours(body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ error: resolved.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const hours = resolved.hours;
  const quote = priceForHours(hours);
  const packId = packIdForHours(hours);

  const profRes = await rest(`profiles?id=eq.${user.id}&select=payer_region,is_owner`);
  const profile = ((await profRes.json()) as { payer_region?: string; is_owner?: boolean }[])[0];
  if (!profile || profile.payer_region !== 'international' || profile.is_owner) {
    return new Response(JSON.stringify({ error: 'International paid accounts only' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const zarPerUsd = Number(Deno.env.get('ZAR_PER_USD') || '18.5');
  const amountZar = usdToZar(quote.usd, zarPerUsd);
  const listAmountZar = usdToZar(quote.listUsd, zarPerUsd);

  const insert = await rest('hour_grants', {
    method: 'POST',
    body: JSON.stringify({
      user_id: user.id,
      user_email: user.email ?? null,
      pack_id: packId,
      hours_purchased: hours,
      seconds_remaining: hoursToSeconds(hours),
      status: 'pending',
      payment_method: 'payfast',
      payment_source: 'payfast',
      amount_currency: 'ZAR',
      amount_value: amountZar,
      list_amount_value: listAmountZar,
      launch_offer_applied: false,
    }),
    prefer: 'return=representation',
  });
  if (!insert.ok) {
    return new Response(JSON.stringify({ error: await insert.text() }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const inserted = await insert.json();
  const grantRow = (Array.isArray(inserted) ? inserted[0] : inserted) as { id: string };
  const grantId = grantRow.id;

  const returnSep = returnUrl.includes('?') ? '&' : '?';
  const cancelSep = cancelUrl.includes('?') ? '&' : '?';

  const entries: [string, string][] = [
    ['merchant_id', merchantId],
    ['merchant_key', merchantKey],
    ['return_url', `${returnUrl}${returnSep}payfast_return=1&grant_id=${grantId}`],
    ['cancel_url', `${cancelUrl}${cancelSep}payfast_cancel=1&grant_id=${grantId}`],
    ['notify_url', notifyUrl],
    ['email_address', user.email ?? ''],
    ['m_payment_id', grantId],
    ['amount', amountZar.toFixed(2)],
    ['item_name', `Myanmar Meeting Assistant — ${formatHoursLabel(hours)}`],
  ];

  const passphrase = Deno.env.get('PAYFAST_PASSPHRASE');
  const signature = buildPayfastSignature(entries, passphrase);
  const params = new URLSearchParams([...entries, ['signature', signature]]);
  const redirectUrl = `${payfastProcessUrl()}?${params.toString()}`;

  console.log(
    JSON.stringify({
      event: 'payfast_initiated',
      grant_id: grantId,
      pack_id: packId,
      hours_purchased: hours,
      amount_zar: amountZar,
    }),
  );

  return new Response(
    JSON.stringify({
      redirect_url: redirectUrl,
      grant_id: grantId,
      pack_id: packId,
      hours_purchased: hours,
      amount_zar: amountZar,
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    },
  );
}

if (import.meta.main) {
  Deno.serve(handlePayfastInitiateRequest);
}
