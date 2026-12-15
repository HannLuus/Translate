import { activateHourGrant } from '../_shared/activateGrant.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';
import { buildPayfastSignature, isKnownPayfastIp } from '../_shared/payfast.ts';
import { rest } from '../_shared/supabaseAuth.ts';

function payfastValidateUrl(): string {
  return Deno.env.get('PAYFAST_SANDBOX') === 'true'
    ? 'https://sandbox.payfast.co.za/eng/query/validate'
    : 'https://www.payfast.co.za/eng/query/validate';
}

async function checkPayfastSourceIp(req: Request): Promise<boolean> {
  if (Deno.env.get('PAYFAST_SKIP_IP_CHECK') === 'true') return true;
  const forwarded =
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-real-ip') ??
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    '';
  if (!forwarded) return false;
  if (isKnownPayfastIp(forwarded)) return true;

  const hosts =
    Deno.env.get('PAYFAST_SANDBOX') === 'true'
      ? ['sandbox.payfast.co.za']
      : ['www.payfast.co.za', 'w1w.payfast.co.za', 'w2w.payfast.co.za'];
  for (const host of hosts) {
    try {
      const records = await Deno.resolveDns(host, 'A');
      if (records.includes(forwarded)) return true;
    } catch {
      // Ignore DNS resolution failure for individual host
    }
  }
  return false;
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') {
    return new Response('POST only', { status: 405, headers: corsHeaders });
  }

  const raw = await req.text();
  const params = new URLSearchParams(raw);
  const receivedSig = params.get('signature') ?? '';

  // Check 1: Signature with passphrase
  const entries: [string, string][] = [];
  for (const [k, v] of params.entries()) {
    if (k !== 'signature') entries.push([k, v]);
  }
  const passphrase = Deno.env.get('PAYFAST_PASSPHRASE');
  const expectedSig = buildPayfastSignature(entries, passphrase);
  if (!receivedSig || receivedSig.toLowerCase() !== expectedSig.toLowerCase()) {
    return new Response('Invalid signature', { status: 400, headers: corsHeaders });
  }

  // Check 2: Source IP / valid-host check
  if (!(await checkPayfastSourceIp(req))) {
    return new Response('Invalid source IP', { status: 403, headers: corsHeaders });
  }

  const grantId = params.get('m_payment_id');
  const amountGross = Number(params.get('amount_gross') ?? NaN);
  const status = params.get('payment_status');
  const pfPaymentId = params.get('pf_payment_id') ?? undefined;

  if (!grantId) {
    return new Response('Missing m_payment_id', { status: 400, headers: corsHeaders });
  }

  // Check 3: Amount match against server grant
  const grantRes = await rest(
    `hour_grants?id=eq.${grantId}&select=id,status,payment_method,amount_value`,
  );
  const grants = (await grantRes.json()) as {
    id: string;
    status: string;
    payment_method: string;
    amount_value: number;
  }[];
  const grant = grants[0];
  if (!grant || grant.payment_method !== 'payfast') {
    return new Response('Grant not found', { status: 404, headers: corsHeaders });
  }
  if (!Number.isFinite(amountGross) || Math.abs(amountGross - Number(grant.amount_value)) > 0.01) {
    return new Response('Amount mismatch', { status: 400, headers: corsHeaders });
  }

  // Check 4: Server-to-server validate call
  if (Deno.env.get('PAYFAST_SKIP_VALIDATE') !== 'true') {
    const valRes = await fetch(payfastValidateUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: raw,
    });
    const valText = (await valRes.text()).trim();
    if (!valRes.ok || valText !== 'VALID') {
      return new Response('PayFast validation failed', { status: 400, headers: corsHeaders });
    }
  }

  if (status === 'COMPLETE') {
    const res = await activateHourGrant({
      grantId,
      source: 'payfast',
      externalRef: pfPaymentId,
    });
    if (!res.ok) {
      return new Response(res.error ?? 'Activation failed', { status: 500, headers: corsHeaders });
    }
  }

  return new Response('OK', { headers: corsHeaders });
});
