import { getApiBase } from '../api';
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

export async function createMyanmarBooking(hours: number) {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-myanmar`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ hours }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<{ grant: { id: string }; amount_kyat: number }>;
}

export async function confirmMyanmarBooking(grantId: string) {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-confirm`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ grant_id: grantId }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function listPendingMyanmarBookings() {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/booking-pending`, { headers });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<
    { id: string; user_id: string; hours_purchased: number; amount_value: number; created_at: string }[]
  >;
}

export async function startPayfastCheckout(hours: number) {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/payfast-initiate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ hours, gateway: 'payfast' }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<{ redirect_url: string; grant_id: string }>;
}

export async function startPaypalCheckout(hours: number) {
  const headers = await authHeaders();
  const res = await fetch(`${getApiBase()}/paypal-create`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ hours, gateway: 'paypal' }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<{ approval_url: string; order_id: string; grant_id: string }>;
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