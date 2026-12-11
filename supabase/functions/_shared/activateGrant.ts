import { rest } from './supabaseAuth.ts';
import { hoursToSeconds } from './bookingPricing.ts';

export async function activateHourGrant(
  grantId: string,
  externalRef?: string,
): Promise<{ ok: boolean; error?: string }> {
  const expires = new Date();
  expires.setMonth(expires.getMonth() + 1);
  const patch = await rest(
    `hour_grants?id=eq.${grantId}&status=eq.pending`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'active',
        activated_at: new Date().toISOString(),
        expires_at: expires.toISOString(),
        ...(externalRef ? { external_ref: externalRef } : {}),
      }),
      prefer: 'return=representation',
    },
  );
  if (!patch.ok) return { ok: false, error: await patch.text() };
  const rows = await patch.json();
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: 'Grant not found' };
  const grant = rows[0] as { hours_purchased?: number; seconds_remaining?: number };
  const seconds = hoursToSeconds(Number(grant.hours_purchased ?? 0));
  if (!grant.seconds_remaining || grant.seconds_remaining < seconds) {
    await rest(`hour_grants?id=eq.${grantId}`, {
      method: 'PATCH',
      body: JSON.stringify({ seconds_remaining: seconds }),
    });
  }
  return { ok: true };
}