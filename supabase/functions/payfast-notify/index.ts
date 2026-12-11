import { activateHourGrant } from '../_shared/activateGrant.ts';
import { corsHeaders, handleCors } from '../_shared/cors.ts';

async function md5(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('MD5', data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') {
    return new Response('OK', { status: 405 });
  }

  const raw = await req.text();
  const params = new URLSearchParams(raw);
  const receivedSig = params.get('signature') ?? '';
  params.delete('signature');

  const passphrase = Deno.env.get('PAYFAST_PASSPHRASE');
  let signString = params.toString().replace(/%20/g, '+');
  if (passphrase) signString += `&passphrase=${encodeURIComponent(passphrase).replace(/%20/g, '+')}`;
  const expected = await md5(signString);

  if (receivedSig.toLowerCase() !== expected.toLowerCase()) {
    return new Response('Invalid signature', { status: 400, headers: corsHeaders });
  }

  const status = params.get('payment_status');
  const grantId = params.get('m_payment_id');
  if (status === 'COMPLETE' && grantId) {
    await activateHourGrant(grantId, params.get('pf_payment_id') ?? undefined);
  }

  return new Response('OK', { headers: corsHeaders });
});