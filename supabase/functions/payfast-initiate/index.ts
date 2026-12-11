import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { USD_PER_HOUR, hoursToSeconds } from '../_shared/bookingPricing.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

const PAYFAST_HOST = Deno.env.get('PAYFAST_SANDBOX') === 'true'
  ? 'https://sandbox.payfast.co.za/eng/process'
  : 'https://www.payfast.co.za/eng/process';

function md5(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  return crypto.subtle.digest('MD5', data).then((buf) =>
    Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
  );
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

  const merchantId = Deno.env.get('PAYFAST_MERCHANT_ID');
  const merchantKey = Deno.env.get('PAYFAST_MERCHANT_KEY');
  const returnUrl = Deno.env.get('PAYFAST_RETURN_URL');
  const notifyUrl = Deno.env.get('PAYFAST_NOTIFY_URL');
  if (!merchantId || !merchantKey || !returnUrl || !notifyUrl) {
    return new Response(JSON.stringify({ error: 'PayFast is not configured on the server' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const user = await getUserFromRequest(req);
  if (!user) return unauthorized();

  const body = await req.json() as { hours?: number; gateway?: string };
  if (body.gateway && body.gateway !== 'payfast') {
    return new Response(JSON.stringify({ error: 'Use gateway payfast' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const hours = Number(body?.hours);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 48) {
    return new Response(JSON.stringify({ error: 'Invalid hours' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const profRes = await rest(`profiles?id=eq.${user.id}&select=payer_region,is_owner`);
  const profile = ((await profRes.json()) as { payer_region?: string; is_owner?: boolean }[])[0];
  if (!profile || profile.payer_region !== 'international' || profile.is_owner) {
    return new Response(JSON.stringify({ error: 'International paid accounts only' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const amount = Math.round(hours * USD_PER_HOUR * 100) / 100;
  const insert = await rest('hour_grants', {
    method: 'POST',
    body: JSON.stringify({
      user_id: user.id,
      hours_purchased: hours,
      seconds_remaining: hoursToSeconds(hours),
      status: 'pending',
      payment_method: 'payfast',
      amount_currency: 'USD',
      amount_value: amount,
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

  const params = new URLSearchParams({
    merchant_id: merchantId,
    merchant_key: merchantKey,
    return_url: returnUrl,
    cancel_url: returnUrl,
    notify_url: notifyUrl,
    email_address: user.email ?? '',
    m_payment_id: grantId,
    amount: amount.toFixed(2),
    item_name: `Interpreter ${hours}h`,
  });

  const passphrase = Deno.env.get('PAYFAST_PASSPHRASE');
  let signString = params.toString().replace(/%20/g, '+');
  if (passphrase) signString += `&passphrase=${encodeURIComponent(passphrase).replace(/%20/g, '+')}`;
  const signature = await md5(signString);
  params.set('signature', signature);

  const redirectUrl = `${PAYFAST_HOST}?${params.toString()}`;
  return new Response(JSON.stringify({ redirect_url: redirectUrl, grant_id: grantId, amount_usd: amount }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});