import { corsHeaders } from './cors.ts';
import { type AuthUser, getUserFromRequest, rest } from './supabaseAuth.ts';
import { setCurrentUsageUserId } from './usage.ts';

export type ChargeResult = {
  ok: boolean;
  seconds_remaining: number | null;
  insufficient: boolean;
};

export type BillingContext = {
  user: AuthUser;
  owner: boolean;
  secondsRemaining: number | null;
};

const JSON_HEADERS = { ...corsHeaders, 'Content-Type': 'application/json' };

export function loginRequiredResponse(): Response {
  return new Response(JSON.stringify({ error: 'login_required' }), {
    status: 401,
    headers: JSON_HEADERS,
  });
}

export function noBalanceResponse(): Response {
  return new Response(JSON.stringify({ error: 'no_balance' }), {
    status: 402,
    headers: JSON_HEADERS,
  });
}

export async function requireUser(
  req: Request,
): Promise<{ user: AuthUser } | { response: Response }> {
  const user = await getUserFromRequest(req);
  if (!user) return { response: loginRequiredResponse() };
  setCurrentUsageUserId(user.id);
  return { user };
}

export async function isOwner(
  userId: string,
  cache?: Map<string, boolean>,
): Promise<boolean> {
  if (cache?.has(userId)) {
    return cache.get(userId)!;
  }
  const res = await rest(
    `profiles?id=eq.${encodeURIComponent(userId)}&select=is_owner&limit=1`,
  );
  if (!res.ok) {
    throw new Error(`Failed to check owner status (${res.status})`);
  }
  const rows = (await res.json()) as Array<{ is_owner?: boolean }>;
  const owner = Boolean(rows?.[0]?.is_owner);
  cache?.set(userId, owner);
  return owner;
}

export async function getBalanceSeconds(userId: string): Promise<number> {
  const res = await rest('rpc/balance_seconds_for', {
    method: 'POST',
    body: JSON.stringify({ p_user: userId }),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch balance (${res.status})`);
  }
  const raw = await res.json();
  return Number(raw ?? 0);
}

export async function chargeSeconds(
  userId: string,
  seconds: number,
  reason: string,
): Promise<ChargeResult> {
  const res = await rest('rpc/charge_seconds_for', {
    method: 'POST',
    body: JSON.stringify({
      p_user: userId,
      p_seconds: seconds,
      p_reason: reason,
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to charge balance (${res.status})`);
  }
  const data = (await res.json()) as {
    ok?: boolean;
    seconds_remaining?: number | null;
    insufficient?: boolean;
  };
  return {
    ok: Boolean(data?.ok),
    seconds_remaining:
      data?.seconds_remaining == null ? null : Number(data.seconds_remaining),
    insufficient: Boolean(data?.insufficient),
  };
}

export async function requireUserWithBalance(
  req: Request,
): Promise<{ billing: BillingContext } | { response: Response }> {
  const auth = await requireUser(req);
  if ('response' in auth) return auth;

  const ownerCache = new Map<string, boolean>();
  const owner = await isOwner(auth.user.id, ownerCache);
  if (owner) {
    return {
      billing: {
        user: auth.user,
        owner: true,
        secondsRemaining: null,
      },
    };
  }

  const bal = await getBalanceSeconds(auth.user.id);
  if (bal <= 0) {
    return { response: noBalanceResponse() };
  }

  return {
    billing: {
      user: auth.user,
      owner: false,
      secondsRemaining: bal,
    },
  };
}

/** Charge without ever failing the request: a paid-for translation is never thrown away over a billing hiccup. */
export async function chargeSecondsSafe(
  userId: string,
  seconds: number,
  reason: string,
  fallbackRemaining: number | null,
): Promise<number | null> {
  try {
    return (await chargeSeconds(userId, seconds, reason)).seconds_remaining;
  } catch (err) {
    console.error(JSON.stringify({ event: 'billing_charge_failed', userId, seconds, reason, error: String(err) }));
    return fallbackRemaining;
  }
}
