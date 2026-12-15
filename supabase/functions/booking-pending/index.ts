import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { getUserFromRequest, rest, serviceClient, unauthorized } from '../_shared/supabaseAuth.ts';

async function createSignedProofUrl(proofPath: string | null | undefined): Promise<string | null> {
  if (!proofPath) return null;
  try {
    const { url, key } = serviceClient();
    const res = await fetch(`${url}/storage/v1/object/sign/payment-proofs/${proofPath}`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: 3600 }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { signedURL?: string };
    if (!data.signedURL) return null;
    return data.signedURL.startsWith('http') ? data.signedURL : `${url}/storage/v1${data.signedURL}`;
  } catch {
    return null;
  }
}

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
  const profiles = (await profRes.json()) as { is_owner?: boolean }[];
  if (!profiles[0]?.is_owner) {
    return new Response(JSON.stringify({ error: 'Owner only' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const list = await rest(
    'hour_grants?status=eq.pending&payment_method=eq.myanmar_qr&order=created_at.asc&select=id,user_id,user_email,pack_id,hours_purchased,amount_value,list_amount_value,reference_code,proof_path,created_at',
  );
  if (!list.ok) {
    return new Response(JSON.stringify({ error: await list.text() }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const rows = (await list.json()) as {
    id: string;
    user_id: string;
    user_email?: string | null;
    pack_id?: string | null;
    hours_purchased: number;
    amount_value: number;
    list_amount_value?: number | null;
    reference_code?: string | null;
    proof_path?: string | null;
    created_at: string;
  }[];

  const enriched = await Promise.all(
    rows.map(async (r) => ({
      ...r,
      proof_url: await createSignedProofUrl(r.proof_path),
    })),
  );

  return new Response(JSON.stringify(enriched), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
