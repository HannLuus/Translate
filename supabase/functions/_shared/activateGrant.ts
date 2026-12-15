import { PACK_VALIDITY_DAYS, getPackById, hoursToSeconds } from './bookingPricing.ts';
import { sendReceiptEmail } from './notify.ts';
import { rest } from './supabaseAuth.ts';

export type PaymentSource =
  | 'paypal'
  | 'paypal_webhook'
  | 'payfast'
  | 'owner_manual'
  | 'telegram_callback'
  | 'telegram_link'
  | 'kbzpay'
  | 'wavepay'
  | 'kbzpay_api'
  | 'wavepay_api'
  | 'mmqr_api';

export type GrantRow = {
  id: string;
  user_id: string;
  user_email?: string | null;
  pack_id?: string | null;
  hours_purchased: number;
  seconds_remaining: number;
  status: string;
  payment_method: string;
  payment_source?: string | null;
  amount_currency: string;
  amount_value: number;
  list_amount_value?: number | null;
  launch_offer_applied?: boolean;
  reference_code?: string | null;
  expires_at?: string | null;
  activated_at?: string | null;
  external_ref?: string | null;
  receipt_sent_at?: string | null;
};

async function resolveUserEmail(userId: string, cachedEmail?: string | null): Promise<string | null> {
  if (cachedEmail) return cachedEmail;
  try {
    const url = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return null;
    const res = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { email?: string };
    return data.email ?? null;
  } catch {
    return null;
  }
}

async function fetchBalanceSeconds(userId: string): Promise<number> {
  const res = await rest('rpc/balance_seconds_for', {
    method: 'POST',
    body: JSON.stringify({ p_user: userId }),
  });
  if (!res.ok) return 0;
  const val = await res.json();
  return Number(val ?? 0);
}

/**
 * Shared idempotent grant activation used by PayPal, PayFast, Myanmar auto-match,
 * Telegram one-tap, owner panel, and future official KBZPay/WavePay/MMQR APIs.
 */
export async function activateHourGrant(
  grantIdOrOpts:
    | string
    | {
        grantId: string;
        source: PaymentSource;
        externalRef?: string;
        sendReceipt?: boolean;
      },
  legacyExternalRef?: string,
): Promise<{
  ok: boolean;
  alreadyActive?: boolean;
  grant?: GrantRow;
  newBalanceSeconds?: number;
  error?: string;
}> {
  const opts =
    typeof grantIdOrOpts === 'string'
      ? { grantId: grantIdOrOpts, source: 'owner_manual' as PaymentSource, externalRef: legacyExternalRef }
      : grantIdOrOpts;

  const now = new Date();
  const expires = new Date(now.getTime() + PACK_VALIDITY_DAYS * 86_400_000);
  const expiresIso = expires.toISOString();
  const activatedIso = now.toISOString();

  const patch = await rest(`hour_grants?id=eq.${opts.grantId}&status=eq.pending`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'active',
      activated_at: activatedIso,
      expires_at: expiresIso,
      payment_source: opts.source,
      ...(opts.externalRef ? { external_ref: opts.externalRef } : {}),
    }),
    prefer: 'return=representation',
  });

  if (!patch.ok) {
    return { ok: false, error: await patch.text() };
  }

  const rows = (await patch.json()) as GrantRow[];
  if (!Array.isArray(rows) || rows.length === 0) {
    // Check if already active (idempotent retry from webhook / double-capture / double-notify).
    const existingRes = await rest(`hour_grants?id=eq.${opts.grantId}&select=*`);
    if (existingRes.ok) {
      const existingRows = (await existingRes.json()) as GrantRow[];
      const existing = existingRows[0];
      if (existing && existing.status === 'active') {
        return { ok: true, alreadyActive: true, grant: existing };
      }
    }
    return { ok: false, error: 'Pending grant not found' };
  }

  const grant = rows[0];
  const expectedSeconds = hoursToSeconds(Number(grant.hours_purchased ?? 0));
  if (!grant.seconds_remaining || Number(grant.seconds_remaining) < expectedSeconds) {
    await rest(`hour_grants?id=eq.${opts.grantId}`, {
      method: 'PATCH',
      body: JSON.stringify({ seconds_remaining: expectedSeconds }),
    });
    grant.seconds_remaining = expectedSeconds;
  }

  const newBalanceSeconds = await fetchBalanceSeconds(grant.user_id);

  if (opts.sendReceipt !== false && !grant.receipt_sent_at) {
    const email = await resolveUserEmail(grant.user_id, grant.user_email);
    if (email) {
      const pack = getPackById(grant.pack_id);
      const packLabel = pack ? pack.label : `${Number(grant.hours_purchased)} hour(s)`;
      const emailRes = await sendReceiptEmail({
        to: email,
        packLabel,
        hoursAdded: Number(grant.hours_purchased),
        amountCurrency: grant.amount_currency,
        amountValue: Number(grant.amount_value),
        listAmountValue: grant.list_amount_value ? Number(grant.list_amount_value) : null,
        launchOfferApplied: Boolean(grant.launch_offer_applied),
        paymentMethod: grant.payment_method,
        paymentSource: opts.source,
        referenceCode: grant.reference_code,
        newBalanceSeconds,
        expiresAtIso: expiresIso,
      });
      if (emailRes.ok) {
        await rest(`hour_grants?id=eq.${opts.grantId}`, {
          method: 'PATCH',
          body: JSON.stringify({ receipt_sent_at: new Date().toISOString() }),
        });
      }
    }
  }

  console.log(
    JSON.stringify({
      event: 'grant_activated',
      grant_id: opts.grantId,
      source: opts.source,
      external_ref: opts.externalRef ?? null,
    }),
  );

  return { ok: true, grant, newBalanceSeconds };
}
