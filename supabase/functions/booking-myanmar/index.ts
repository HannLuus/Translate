import {
  hoursToSeconds,
  packIdForHours,
  priceForHours,
  resolveOrderHours,
} from '../_shared/bookingPricing.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { generateMyanmarRefCode, pickUniqueKyatAmount } from '../_shared/mmPaymentParser.ts';
import {
  checkAndSend12hPaymentReminders,
  sendPendingMyanmarTelegram,
} from '../_shared/notify.ts';
import { getUserFromRequest, rest, unauthorized } from '../_shared/supabaseAuth.ts';

export async function handleBookingMyanmarRequest(req: Request): Promise<Response> {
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

  const body = (await req.json()) as {
    action?: 'create' | 'notify_paid';
    hours?: unknown;
    pack_id?: string;
    grant_id?: string;
    proof_path?: string;
  };

  if (body.action === 'notify_paid') {
    if (!body.grant_id) {
      return new Response(JSON.stringify({ error: 'grant_id required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const grantRes = await rest(
      `hour_grants?id=eq.${body.grant_id}&user_id=eq.${user.id}&payment_method=eq.myanmar_qr&select=*`,
    );
    const grants = (await grantRes.json()) as {
      id: string;
      status: string;
      hours_purchased: number;
      amount_value: number;
      reference_code?: string | null;
      user_email?: string | null;
      proof_path?: string | null;
    }[];
    const grant = grants[0];
    if (!grant) {
      return new Response(JSON.stringify({ error: 'Booking not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (grant.status !== 'pending') {
      return new Response(JSON.stringify({ ok: true, already_processed: true, grant }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const validProofPath =
      body.proof_path && body.proof_path.startsWith(`${user.id}/`) && !body.proof_path.includes('..')
        ? body.proof_path
        : grant.proof_path ?? null;

    if (!validProofPath) {
      return new Response(JSON.stringify({ error: 'Payment screenshot (proof_path) is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const submittedAt = new Date().toISOString();
    await rest(`hour_grants?id=eq.${grant.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        proof_path: validProofPath,
        proof_submitted_at: submittedAt,
      }),
    });

    await sendPendingMyanmarTelegram({
      grantId: grant.id,
      email: grant.user_email ?? user.email ?? user.id,
      amountKyat: Number(grant.amount_value),
      hours: Number(grant.hours_purchased),
      referenceCode: grant.reference_code ?? grant.id.slice(0, 8).toUpperCase(),
      proofPath: validProofPath,
    });

    checkAndSend12hPaymentReminders().catch(() => {});

    return new Response(JSON.stringify({ ok: true, grant: { ...grant, proof_path: validProofPath, proof_submitted_at: submittedAt } }), {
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
  if (!profRes.ok) {
    return new Response(JSON.stringify({ error: 'Profile not found' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const profiles = (await profRes.json()) as { payer_region?: string; is_owner?: boolean }[];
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

  const cutoff48h = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
  const openRes = await rest(
    `hour_grants?payment_method=eq.myanmar_qr&status=eq.pending&created_at=gte.${encodeURIComponent(cutoff48h)}&select=amount_value`,
  );
  const openRows = openRes.ok
    ? ((await openRes.json()) as { amount_value: number }[])
    : [];
  const usedAmounts = openRows.map((r) => Number(r.amount_value));

  const baseKyat = quote.kyat;
  const uniqueKyat = pickUniqueKyatAmount(baseKyat, usedAmounts);
  const referenceCode = generateMyanmarRefCode();

  const row = {
    user_id: user.id,
    user_email: user.email ?? null,
    pack_id: packId,
    hours_purchased: hours,
    seconds_remaining: hoursToSeconds(hours),
    status: 'pending',
    payment_method: 'myanmar_qr',
    amount_currency: 'MMK',
    amount_value: uniqueKyat,
    list_amount_value: quote.listKyat,
    launch_offer_applied: false,
    reference_code: referenceCode,
    proof_path: body.proof_path && body.proof_path.startsWith(`${user.id}/`) && !body.proof_path.includes('..') ? body.proof_path : null,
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

  console.log(
    JSON.stringify({
      event: 'myanmar_booking_created',
      grant_id: g.id,
      pack_id: packId,
      hours_purchased: hours,
      amount_kyat: uniqueKyat,
      reference_code: referenceCode,
    }),
  );

  return new Response(
    JSON.stringify({
      grant: g,
      pack_id: packId,
      hours_purchased: hours,
      amount_kyat: uniqueKyat,
      base_kyat: baseKyat,
      reference_code: referenceCode,
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    },
  );
}

if (import.meta.main) {
  Deno.serve(handleBookingMyanmarRequest);
}
