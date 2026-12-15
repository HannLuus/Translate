import { activateHourGrant } from '../_shared/activateGrant.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

function paypalBaseUrl(): string {
  const isSandbox =
    Deno.env.get('PAYPAL_ENV') === 'sandbox' || Deno.env.get('PAYPAL_SANDBOX') === 'true';
  return isSandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
}

async function paypalAccessToken(): Promise<string> {
  const clientId = Deno.env.get('PAYPAL_CLIENT_ID');
  const secret = Deno.env.get('PAYPAL_CLIENT_SECRET');
  if (!clientId || !secret) throw new Error('PayPal not configured');
  const auth = btoa(`${clientId}:${secret}`);
  const res = await fetch(`${paypalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`PayPal auth failed: ${await res.text()}`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('PayPal token missing');
  return data.access_token;
}

type PayPalOrderData = {
  id?: string;
  status?: string;
  purchase_units?: {
    reference_id?: string;
    custom_id?: string;
    amount?: { currency_code?: string; value?: string };
    payments?: {
      captures?: {
        id?: string;
        status?: string;
        custom_id?: string;
        amount?: { currency_code?: string; value?: string };
      }[];
    };
  }[];
};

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

  const body = (await req.json()) as { order_id?: string; grant_id?: string };
  if (!body.order_id || !body.grant_id) {
    return new Response(JSON.stringify({ error: 'order_id and grant_id required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const grantRes = await rest(
    `hour_grants?id=eq.${body.grant_id}&user_id=eq.${user.id}&select=id,status,payment_method,amount_currency,amount_value`,
  );
  const grants = (await grantRes.json()) as {
    id: string;
    status: string;
    payment_method: string;
    amount_currency: string;
    amount_value: number;
  }[];
  const grant = grants[0];
  if (!grant || grant.payment_method !== 'paypal') {
    return new Response(JSON.stringify({ error: 'Grant not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (grant.status === 'active') {
    return new Response(JSON.stringify({ ok: true, already_active: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const token = await paypalAccessToken();
  const base = paypalBaseUrl();
  let orderData: PayPalOrderData;

  const cap = await fetch(`${base}/v2/checkout/orders/${body.order_id}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  if (cap.ok) {
    orderData = (await cap.json()) as PayPalOrderData;
  } else {
    const errText = await cap.text();
    if (errText.includes('ORDER_ALREADY_CAPTURED')) {
      const getRes = await fetch(`${base}/v2/checkout/orders/${body.order_id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!getRes.ok) {
        return new Response(JSON.stringify({ error: await getRes.text() }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      orderData = (await getRes.json()) as PayPalOrderData;
    } else {
      return new Response(JSON.stringify({ error: errText }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  }

  const unit = orderData.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  const captureStatus = capture?.status ?? orderData.status;
  const currency = capture?.amount?.currency_code ?? unit?.amount?.currency_code;
  const value = Number(capture?.amount?.value ?? unit?.amount?.value ?? NaN);
  const customId = capture?.custom_id ?? unit?.custom_id ?? unit?.reference_id;

  if (captureStatus !== 'COMPLETED') {
    return new Response(JSON.stringify({ error: `PayPal capture not completed (${captureStatus})` }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (customId !== grant.id) {
    return new Response(JSON.stringify({ error: 'PayPal custom_id mismatch' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (
    currency !== grant.amount_currency ||
    !Number.isFinite(value) ||
    Math.abs(value - Number(grant.amount_value)) > 0.01
  ) {
    return new Response(JSON.stringify({ error: 'PayPal amount or currency mismatch' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const result = await activateHourGrant({
    grantId: body.grant_id,
    source: 'paypal',
    externalRef: body.order_id,
  });
  if (!result.ok) {
    return new Response(JSON.stringify({ error: result.error }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ ok: true, already_active: Boolean(result.alreadyActive) }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
