import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { USD_PER_HOUR, hoursToSeconds } from '../_shared/bookingPricing.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

async function paypalAccessToken(): Promise<string> {
  const clientId = Deno.env.get('PAYPAL_CLIENT_ID');
  const secret = Deno.env.get('PAYPAL_CLIENT_SECRET');
  const base = Deno.env.get('PAYPAL_SANDBOX') === 'true'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';
  if (!clientId || !secret) throw new Error('PayPal not configured');
  const auth = btoa(`${clientId}:${secret}`);
  const res = await fetch(`${base}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`PayPal auth failed: ${await res.text()}`);
  const data = await res.json() as { access_token?: string };
  if (!data.access_token) throw new Error('PayPal token missing');
  return data.access_token;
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

  const user = await getUserFromRequest(req);
  if (!user) return unauthorized();

  const body = await req.json() as { hours?: number; gateway?: string };
  if (body.gateway && body.gateway !== 'paypal') {
    return new Response(JSON.stringify({ error: 'Use gateway paypal' }), {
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

  const returnUrl = Deno.env.get('PAYPAL_RETURN_URL');
  const cancelUrl = Deno.env.get('PAYPAL_CANCEL_URL') ?? returnUrl;
  if (!returnUrl) {
    return new Response(JSON.stringify({ error: 'PayPal return URL not configured' }), {
      status: 503,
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

  const amount = (Math.round(hours * USD_PER_HOUR * 100) / 100).toFixed(2);
  const insert = await rest('hour_grants', {
    method: 'POST',
    body: JSON.stringify({
      user_id: user.id,
      hours_purchased: hours,
      seconds_remaining: hoursToSeconds(hours),
      status: 'pending',
      payment_method: 'paypal',
      amount_currency: 'USD',
      amount_value: Number(amount),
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

  try {
    const token = await paypalAccessToken();
    const base = Deno.env.get('PAYPAL_SANDBOX') === 'true'
      ? 'https://api-m.sandbox.paypal.com'
      : 'https://api-m.paypal.com';
    const orderRes = await fetch(`${base}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [{
          reference_id: grantId,
          amount: { currency_code: 'USD', value: amount },
          description: `Interpreter ${hours} recorded hour(s)`,
        }],
        application_context: {
          return_url: `${returnUrl}?grant_id=${grantId}`,
          cancel_url: cancelUrl,
          user_action: 'PAY_NOW',
        },
      }),
    });
    if (!orderRes.ok) {
      return new Response(JSON.stringify({ error: await orderRes.text() }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const order = await orderRes.json() as {
      id?: string;
      links?: { rel: string; href: string }[];
    };
    const approve = order.links?.find((l) => l.rel === 'approve')?.href;
    if (!order.id || !approve) {
      return new Response(JSON.stringify({ error: 'PayPal order incomplete' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    await rest(`hour_grants?id=eq.${grantId}`, {
      method: 'PATCH',
      body: JSON.stringify({ external_ref: order.id }),
    });
    return new Response(JSON.stringify({
      order_id: order.id,
      approval_url: approve,
      grant_id: grantId,
      amount_usd: Number(amount),
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('not configured')) {
      return new Response(JSON.stringify({ error: 'PayPal is not configured on the server' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    throw e;
  }
});