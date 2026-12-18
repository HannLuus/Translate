import { getApiBase } from '../api';
import type { MyanmarGrantStatusRow } from '../lib/myanmarPayment';
import type { HourPack } from '../lib/pricing';
import { getAccessToken, supabase } from '../lib/supabase';

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = getAccessToken(data.session);
  const anon =
    import.meta.env?.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzQ4OTk1MjAwLCJleHAiOjE5MDY3NjE2MDB9.jubwcM_kFYqzNNuiGBaWH3pyqb-25dpAnNuL_YYaYgM';
  if (!token) throw new Error('Not signed in');
  return {
    apikey: anon,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export async function setupProfile(payerRegion: 'myanmar' | 'international'): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/profile-setup`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ payer_region: payerRegion, agreement_accepted: true }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || 'Profile setup failed');
  }
}

export type MyanmarBookingCreated = {
  grant: { id: string };
  pack_id: string;
  amount_kyat: number;
  base_kyat: number;
  reference_code: string;
};

export async function createMyanmarBooking(packId: HourPack['id']): Promise<MyanmarBookingCreated> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-myanmar`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'create', pack_id: packId }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<MyanmarBookingCreated>;
}

export async function uploadPaymentProof(
  userId: string,
  grantId: string,
  file: File,
): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'pdf'].includes(ext)
    ? ext
    : 'jpg';
  const fallbackMime =
    safeExt === 'pdf'
      ? 'application/pdf'
      : safeExt === 'heic'
        ? 'image/heic'
        : safeExt === 'heif'
          ? 'image/heif'
          : safeExt === 'png'
            ? 'image/png'
            : 'image/jpeg';
  const path = `${userId}/${grantId}-${Date.now()}.${safeExt}`;
  const { error } = await supabase.storage.from('payment-proofs').upload(path, file, {
    upsert: false,
    contentType: file.type || fallbackMime,
  });
  if (error) throw new Error(error.message);
  return path;
}

export async function fetchLatestMyanmarGrantStatus(): Promise<MyanmarGrantStatusRow | null> {
  const { data, error } = await supabase
    .from('hour_grants')
    .select('id,status,proof_path,proof_submitted_at,rejected_at,rejected_reason,reference_code,created_at')
    .eq('payment_method', 'myanmar_qr')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return null;
  return data[0] as MyanmarGrantStatusRow;
}

export async function submitMyanmarPaymentProof(grantId: string, proofPath?: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-myanmar`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'notify_paid', grant_id: grantId, proof_path: proofPath }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function confirmMyanmarBooking(grantId: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-confirm`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ grant_id: grantId, action: 'confirm' }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function rejectMyanmarBooking(grantId: string, reason: string): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-confirm`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ grant_id: grantId, action: 'reject', reason }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export type PendingMyanmarBooking = {
  id: string;
  user_id: string;
  user_email?: string | null;
  pack_id?: string | null;
  hours_purchased: number;
  amount_value: number;
  list_amount_value?: number | null;
  reference_code?: string | null;
  proof_path?: string | null;
  proof_url?: string | null;
  created_at: string;
};

export async function listPendingMyanmarBookings(): Promise<PendingMyanmarBooking[]> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-pending`, { headers });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<PendingMyanmarBooking[]>;
}

export async function startPayfastCheckout(packId: HourPack['id']) {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/payfast-initiate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ pack_id: packId, gateway: 'payfast' }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<{ redirect_url: string; grant_id: string; amount_zar: number }>;
}

export async function startPaypalCheckout(packId: HourPack['id']) {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/paypal-create`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ pack_id: packId, gateway: 'paypal' }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<{
    approval_url: string;
    order_id: string;
    grant_id: string;
    amount_usd: number;
  }>;
}

export async function capturePaypalOrder(orderId: string, grantId: string) {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/paypal-capture`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ order_id: orderId, grant_id: grantId }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export type PurchaseGrantRecord = {
  id: string;
  pack_id: string | null;
  hours_purchased: number;
  seconds_remaining: number;
  status: string;
  payment_method: string;
  payment_source: string | null;
  amount_currency: string;
  amount_value: number;
  list_amount_value: number | null;
  launch_offer_applied: boolean;
  reference_code: string | null;
  rejected_reason: string | null;
  expires_at: string | null;
  activated_at: string | null;
  created_at: string;
};

export type UsageChargeRecord = {
  id: string;
  seconds: number;
  reason: string;
  created_at: string;
};

export async function fetchPurchasesAndUsage(): Promise<{
  grants: PurchaseGrantRecord[];
  charges: UsageChargeRecord[];
}> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [grantsRes, chargesRes] = await Promise.all([
    supabase
      .from('hour_grants')
      .select(
        'id,pack_id,hours_purchased,seconds_remaining,status,payment_method,payment_source,amount_currency,amount_value,list_amount_value,launch_offer_applied,reference_code,rejected_reason,expires_at,activated_at,created_at',
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('usage_charges')
      .select('id,seconds,reason,created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false }),
  ]);

  if (grantsRes.error) throw grantsRes.error;
  if (chargesRes.error) throw chargesRes.error;

  return {
    grants: (grantsRes.data ?? []) as PurchaseGrantRecord[],
    charges: (chargesRes.data ?? []) as UsageChargeRecord[],
  };
}

export type CompanyTrialStatusRow = {
  id: string;
  company_name: string;
  reg_no_raw: string;
  status: 'pending' | 'approved' | 'rejected';
  decided_reason?: string | null;
  created_at: string;
  decided_at?: string | null;
};

export async function fetchLatestCompanyTrialStatus(): Promise<CompanyTrialStatusRow | null> {
  const { data, error } = await supabase
    .from('company_trials')
    .select('id,company_name,reg_no_raw,status,decided_reason,created_at,decided_at')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return null;
  return data[0] as CompanyTrialStatusRow;
}

export async function uploadCompanyCertificate(userId: string, file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'pdf'].includes(ext)
    ? ext
    : 'jpg';
  const fallbackMime =
    safeExt === 'pdf'
      ? 'application/pdf'
      : safeExt === 'heic'
        ? 'image/heic'
        : safeExt === 'heif'
          ? 'image/heif'
          : safeExt === 'png'
            ? 'image/png'
            : 'image/jpeg';
  const path = `${userId}/cert-${Date.now()}.${safeExt}`;
  const { error } = await supabase.storage.from('company-certificates').upload(path, file, {
    upsert: false,
    contentType: file.type || fallbackMime,
  });
  if (error) throw new Error(error.message);
  return path;
}

export type CompanyTrialSubmitResult = {
  status: 'approved' | 'pending' | 'rejected';
  trial_granted?: boolean;
  seconds?: number;
  error?: string;
};

export async function submitCompanyTrial(payload: {
  company_name: string;
  reg_no: string;
  phone: string;
  user_role: string;
  cert_path: string;
  confirmed_genuine: boolean;
}): Promise<CompanyTrialSubmitResult> {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/company-trial-submit`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<CompanyTrialSubmitResult>;
  if (!res.ok) {
    return {
      status: data.status ?? 'rejected',
      error: data.error || 'Could not submit company verification.',
    };
  }
  return {
    status: data.status ?? 'pending',
    trial_granted: Boolean(data.trial_granted),
    seconds: data.seconds,
  };
}
