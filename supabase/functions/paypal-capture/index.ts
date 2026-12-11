import { activateHourGrant } from '../_shared/activateGrant.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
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

  const body = await req.json() as { order_id?: string; grant_id?: string };
  if (!body.order_id || !body.grant_id) {
    return new Response(JSON.stringify({ error: 'order_id and grant_id required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const grantRes = await rest(
    `hour_grants?id=eq.${body.grant_id}&user_id=eq.${user.id}&select=id,status,payment_method`,
  );
  const grants = await grantRes.json() as { id: string; status: string; payment_method: string }[];
  if (!grants[0] || grants[0].payment_method !== 'paypal') {
    return new Response(JSON.stringify({ error: 'Grant not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const token = await paypalAccessToken();
  const base = Deno.env.get('PAYPAL_SANDBOX') === 'true'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';
  const cap = await fetch(`${base}/v2/checkout/orders/${body.order_id}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  if (!cap.ok) {
    return new Response(JSON.stringify({ error: await cap.text() }), {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const result = await activateHourGrant(body.grant_id, body.order_id);
  if (!result.ok) {
    return new Response(JSON.stringify({ error: result.error }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});