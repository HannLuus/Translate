import { rest, serviceClient } from './supabaseAuth.ts';

const DEFAULT_TRIAL_SECONDS = 1800;
const TRIAL_VALIDITY_DAYS = 30;

/**
 * Normalize an email for one-trial-ever deduplication:
 * - trim + lower-case
 * - for gmail.com / googlemail.com: strip +tag, strip dots in local part,
 *   and canonicalize googlemail.com -> gmail.com
 */
export function normalizeEmailForTrial(email: string): string {
  const lower = email.trim().toLowerCase();
  const at = lower.lastIndexOf('@');
  if (at <= 0) return lower;
  let local = lower.slice(0, at);
  let domain = lower.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const plus = local.indexOf('+');
    if (plus !== -1) local = local.slice(0, plus);
    local = local.replaceAll('.', '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

export function getTrialSeconds(): number {
  const raw = typeof Deno !== 'undefined' ? Deno.env.get('TRIAL_SECONDS') : undefined;
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
  return DEFAULT_TRIAL_SECONDS;
}

export async function isEmailConfirmed(userId: string): Promise<boolean> {
  const { url, key } = serviceClient();
  const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
    },
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { email_confirmed_at?: string | null };
  return Boolean(data?.email_confirmed_at);
}

export type TrialGrantOutcome = {
  granted: boolean;
  reason?: 'no_email' | 'unconfirmed' | 'already_claimed' | 'error';
  seconds?: number;
};

/**
 * Grant a one-time free trial to a newly created profile if their email is confirmed
 * and their normalized email has never claimed a trial before.
 */
export async function grantTrialIfEligible(
  userId: string,
  email: string | undefined,
): Promise<TrialGrantOutcome> {
  if (!email || !email.trim()) {
    return { granted: false, reason: 'no_email' };
  }

  const confirmed = await isEmailConfirmed(userId);
  if (!confirmed) {
    return { granted: false, reason: 'unconfirmed' };
  }

  const emailNormalized = normalizeEmailForTrial(email);
  const claimRes = await rest('trial_claims', {
    method: 'POST',
    body: JSON.stringify({
      email_normalized: emailNormalized,
      user_id: userId,
    }),
    prefer: 'return=minimal',
  });

  if (claimRes.status === 409) {
    return { granted: false, reason: 'already_claimed' };
  }
  if (!claimRes.ok) {
    console.error(JSON.stringify({
      event: 'trial_claim_failed',
      userId,
      status: claimRes.status,
      body: await claimRes.text(),
    }));
    return { granted: false, reason: 'error' };
  }

  const trialSeconds = getTrialSeconds();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TRIAL_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
  const hoursPurchased = Math.max(0.01, Number((trialSeconds / 3600).toFixed(2)));

  const grantRes = await rest('hour_grants', {
    method: 'POST',
    body: JSON.stringify({
      user_id: userId,
      hours_purchased: hoursPurchased,
      seconds_remaining: trialSeconds,
      status: 'active',
      payment_method: 'trial',
      amount_currency: 'USD',
      amount_value: 0,
      expires_at: expiresAt.toISOString(),
      activated_at: now.toISOString(),
    }),
    prefer: 'return=minimal',
  });

  if (!grantRes.ok) {
    console.error(JSON.stringify({
      event: 'trial_grant_insert_failed',
      userId,
      status: grantRes.status,
      body: await grantRes.text(),
    }));
    return { granted: false, reason: 'error' };
  }

  return { granted: true, seconds: trialSeconds };
}
