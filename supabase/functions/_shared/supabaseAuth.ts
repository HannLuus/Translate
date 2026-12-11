import { corsHeaders } from './cors.ts';

export type AuthUser = { id: string; email?: string };

export async function getUserFromRequest(req: Request): Promise<AuthUser | null> {
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  const jwt = auth.slice(7);
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anon) return null;
  const res = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${jwt}`,
      apikey: anon,
    },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { id?: string; email?: string };
  if (!data?.id) return null;
  return { id: data.id, email: data.email };
}

export function unauthorized(): Response {
  return new Response(JSON.stringify({ error: 'Unauthorized' }), {
    status: 401,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Supabase service role not configured');
  return { url, key };
}

export async function rest(
  path: string,
  init: RequestInit & { prefer?: string } = {},
): Promise<Response> {
  const { url, key } = serviceClient();
  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.prefer) headers.Prefer = init.prefer;
  const { prefer: _p, ...restInit } = init;
  return fetch(`${url}/rest/v1/${path}`, { ...restInit, headers });
}

export function isOwnerEmail(email: string | undefined): boolean {
  if (!email) return false;
  const raw = Deno.env.get('OWNER_EMAILS') ?? Deno.env.get('OWNER_EMAIL') ?? '';
  const list = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}