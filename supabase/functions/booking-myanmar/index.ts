import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

const KYAT_PER_HOUR = 36_000;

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

  const body = await req.json() as { hours?: number };
  const hours = Number(body?.hours);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 48) {
    return new Response(JSON.stringify({ error: 'hours must be between 0 and 48' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const profRes = await rest(`profiles?id=eq.${user.id}&select=payer_region,is_owner`);
  if (!profRes.ok) {
    return new Response(JSON.stringify({ error: 'Profile not found' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const profiles = await profRes.json() as { payer_region?: string; is_owner?: boolean }[];
  const profile = profiles[0];
  if (!profile) {
    return new Response(JSON.stringify({ error: 'Complete signup first' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (profile.is_owner) {
    return new Response(JSON.stringify({ error: 'Owner account does not require booking' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (profile.payer_region !== 'myanmar') {
    return new Response(JSON.stringify({ error: 'Myanmar QR booking is only for Myanmar accounts' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const amount = Math.round(hours * KYAT_PER_HOUR);
  const row = {
    user_id: user.id,
    hours_purchased: hours,
    seconds_remaining: hours * 3600,
    status: 'pending',
    payment_method: 'myanmar_qr',
    amount_currency: 'MMK',
    amount_value: amount,
  };

  const insert = await rest('hour_grants', {
    method: 'POST',
    body: JSON.stringify(row),
    prefer: 'return=representation',
  });
  if (!insert.ok) {
    const err = await insert.text();
    return new Response(JSON.stringify({ error: err }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const grant = await insert.json();
  const g = Array.isArray(grant) ? grant[0] : grant;
  return new Response(JSON.stringify({ grant: g, amount_kyat: amount }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});