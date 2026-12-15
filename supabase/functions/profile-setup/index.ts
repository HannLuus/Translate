import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getUserFromRequest, isOwnerEmail, rest, unauthorized } from '../_shared/supabaseAuth.ts';
import { grantTrialIfEligible } from '../_shared/trial.ts';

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

  let body: { payer_region?: string; agreement_accepted?: boolean };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const region = body.payer_region === 'international' ? 'international' : body.payer_region === 'myanmar' ? 'myanmar' : null;
  if (!region || body.agreement_accepted !== true) {
    return new Response(JSON.stringify({ error: 'payer_region and agreement_accepted required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const isOwner = isOwnerEmail(user.email);
  const existingRes = await rest(
    `profiles?id=eq.${encodeURIComponent(user.id)}&select=id&limit=1`,
  );
  const existingRows = existingRes.ok
    ? ((await existingRes.json()) as Array<{ id?: string }>)
    : [];
  const isFirstCreate = existingRes.ok && existingRows.length === 0;

  const row = {
    id: user.id,
    payer_region: region,
    is_owner: isOwner,
    agreement_accepted_at: new Date().toISOString(),
  };

  const res = await rest('profiles', {
    method: 'POST',
    body: JSON.stringify(row),
    prefer: 'resolution=merge-duplicates,return=representation',
  });

  let savedProfile: Record<string, unknown>;
  if (!res.ok) {
    const patch = await rest(`profiles?id=eq.${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        payer_region: region,
        is_owner: isOwner,
        agreement_accepted_at: row.agreement_accepted_at,
      }),
      prefer: 'return=representation',
    });
    if (!patch.ok) {
      const err = await patch.text();
      return new Response(JSON.stringify({ error: err }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const profile = await patch.json();
    savedProfile = (Array.isArray(profile) ? profile[0] : profile) as Record<string, unknown>;
  } else {
    const profile = await res.json();
    savedProfile = (Array.isArray(profile) ? profile[0] : profile) as Record<string, unknown>;
  }

  let trialGranted = false;
  if (isFirstCreate && !isOwner) {
    const trial = await grantTrialIfEligible(user.id, user.email);
    trialGranted = trial.granted;
  }

  return new Response(JSON.stringify({ ...savedProfile, trial_granted: trialGranted }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});