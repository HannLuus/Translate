import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'GET only' }), {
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

  const list = await rest(
    'hour_grants?status=eq.pending&payment_method=eq.myanmar_qr&order=created_at.asc&select=id,user_id,hours_purchased,amount_value,created_at',
  );
  if (!list.ok) {
    return new Response(JSON.stringify({ error: await list.text() }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  return new Response(await list.text(), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});