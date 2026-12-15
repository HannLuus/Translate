import { activateHourGrant } from '../_shared/activateGrant.ts';
import { getPackById } from '../_shared/bookingPricing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { sendRejectionEmail } from '../_shared/notify.ts';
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
  const profiles = (await profRes.json()) as { is_owner?: boolean }[];
  if (!profiles[0]?.is_owner) {
    return new Response(JSON.stringify({ error: 'Owner only' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const body = (await req.json()) as {
    grant_id?: string;
    action?: 'confirm' | 'reject';
    reason?: string;
  };
  if (!body.grant_id) {
    return new Response(JSON.stringify({ error: 'grant_id required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (body.action === 'reject') {
    const reason = body.reason?.trim();
    if (!reason) {
      return new Response(JSON.stringify({ error: 'Rejection reason is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const patch = await rest(
      `hour_grants?id=eq.${body.grant_id}&status=eq.pending&payment_method=eq.myanmar_qr`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'rejected',
          rejected_reason: reason,
          rejected_at: new Date().toISOString(),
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
    const updated = (await patch.json()) as {
      id: string;
      user_email?: string | null;
      pack_id?: string | null;
      hours_purchased: number;
      amount_value: number;
      reference_code?: string | null;
    }[];
    const grant = updated[0];
    if (!grant) {
      return new Response(JSON.stringify({ error: 'Pending booking not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (grant.user_email) {
      const pack = getPackById(grant.pack_id);
      await sendRejectionEmail({
        to: grant.user_email,
        packLabel: pack ? pack.label : `${Number(grant.hours_purchased)} hour(s)`,
        amountKyat: Number(grant.amount_value),
        referenceCode: grant.reference_code,
        reason,
      });
    }

    return new Response(JSON.stringify({ ok: true, status: 'rejected', grant }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const result = await activateHourGrant({
    grantId: body.grant_id,
    source: 'owner_manual',
  });
  if (!result.ok) {
    return new Response(JSON.stringify({ error: result.error }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ ok: true, grant: result.grant }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
