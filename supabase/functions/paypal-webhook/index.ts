import { activateHourGrant } from '../_shared/activateGrant.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { rest } from '../_shared/supabaseAuth.ts';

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

async function verifyWebhookSignature(req: Request, eventBody: unknown): Promise<boolean> {
  const webhookId = Deno.env.get('PAYPAL_WEBHOOK_ID_TRANSLATE');
  if (!webhookId) throw new Error('PAYPAL_WEBHOOK_ID_TRANSLATE not configured');

  const authAlgo = req.headers.get('paypal-auth-algo');
  const certUrl = req.headers.get('paypal-cert-url');
  const transmissionId = req.headers.get('paypal-transmission-id');
  const transmissionSig = req.headers.get('paypal-transmission-sig');
  const transmissionTime = req.headers.get('paypal-transmission-time');

  if (!authAlgo || !certUrl || !transmissionId || !transmissionSig || !transmissionTime) {
    return false;
  }

  const token = await paypalAccessToken();
  const res = await fetch(`${paypalBaseUrl()}/v1/notifications/verify-webhook-signature`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      auth_algo: authAlgo,
      cert_url: certUrl,
      transmission_id: transmissionId,
      transmission_sig: transmissionSig,
      transmission_time: transmissionTime,
      webhook_id: webhookId,
      webhook_event: eventBody,
    }),
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { verification_status?: string };
  return data.verification_status === 'SUCCESS';
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') {
    return new Response('POST only', { status: 405, headers: corsHeaders });
  }

  const rawText = await req.text();
  let event: {
    event_type?: string;
    resource?: {
      id?: string;
      status?: string;
      custom_id?: string;
      amount?: { currency_code?: string; value?: string };
      supplementary_data?: { related_ids?: { order_id?: string } };
    };
  };
  try {
    event = JSON.parse(rawText);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const valid = await verifyWebhookSignature(req, event);
    if (!valid) {
      return new Response(JSON.stringify({ error: 'Invalid PayPal webhook signature' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
    const resource = event.resource;
    const grantId = resource?.custom_id;
    const currency = resource?.amount?.currency_code;
    const value = Number(resource?.amount?.value ?? NaN);
    const orderId = resource?.supplementary_data?.related_ids?.order_id;

    if (!grantId) {
      return new Response(JSON.stringify({ ok: true, ignored: 'missing custom_id' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const grantRes = await rest(
      `hour_grants?id=eq.${grantId}&select=id,status,payment_method,amount_currency,amount_value`,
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
    if (
      currency !== grant.amount_currency ||
      !Number.isFinite(value) ||
      Math.abs(value - Number(grant.amount_value)) > 0.01
    ) {
      return new Response(JSON.stringify({ error: 'Amount/currency mismatch' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const result = await activateHourGrant({
      grantId: grant.id,
      source: 'paypal_webhook',
      externalRef: orderId || resource?.id,
    });
    if (!result.ok) {
      return new Response(JSON.stringify({ error: result.error }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
