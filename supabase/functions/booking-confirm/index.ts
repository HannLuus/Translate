import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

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

  const profRes = await rest(`profiles?id=eq.${user.id}&select=is_owner`);
  const profiles = await profRes.json() as { is_owner?: boolean }[];
  if (!profiles[0]?.is_owner) {
    return new Response(JSON.stringify({ error: 'Owner only' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const body = await req.json() as { grant_id?: string };
  if (!body.grant_id) {
    return new Response(JSON.stringify({ error: 'grant_id required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const expires = new Date();
  expires.setMonth(expires.getMonth() + 1);
  const activated = new Date().toISOString();

  const patch = await rest(
    `hour_grants?id=eq.${body.grant_id}&status=eq.pending&payment_method=eq.myanmar_qr`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'active',
        activated_at: activated,
        expires_at: expires.toISOString(),
      }),
      prefer: 'return=representation',
    },
  );
  if (!patch.ok) {
    return new Response(JSON.stringify({ error: await patch.text() }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const updated = await patch.json();
  if (!Array.isArray(updated) || updated.length === 0) {
    return new Response(JSON.stringify({ error: 'Pending booking not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({ grant: updated[0] }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});