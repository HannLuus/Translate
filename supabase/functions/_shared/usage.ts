/**
 * Usage metering (added 2026-11-27 after the ElevenLabs quota outage).
 * One row per paid API call in public.usage_events, so we can see what each
 * meeting really costs. Fire-and-forget: a metering failure never breaks
 * interpretation.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { maybeSendElevenLabsLowCreditAlert } from './notify.ts';

export const PCM_BYTES_PER_SECOND = 16000 * 2;

const ALERT_CHECK_INTERVAL_MS = 5 * 60 * 1000;
let lastAlertCheckMs = 0;

const usageUserStore = new AsyncLocalStorage<string>();

export function setCurrentUsageUserId(userId: string | null | undefined): void {
  if (userId) usageUserStore.enterWith(userId);
}

export function getCurrentUsageUserId(): string | null {
  return usageUserStore.getStore() ?? null;
}

export interface UsageEvent {
  provider: 'elevenlabs' | 'google_speech' | 'gemini';
  op?: string;
  audio_seconds?: number | null;
  ok: boolean;
  error_code?: string | null;
  detail?: Record<string, unknown> | null;
  user_id?: string | null;
}

/** Short machine-readable code from a provider error message. */
export function errorCode(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const specific = msg.match(/quota_exceeded|PROHIBITED_CONTENT|MAX_TOKENS|RESOURCE_EXHAUSTED|SAFETY|non-Myanmar/);
  if (specific) return specific[0];
  const http = msg.match(/error (\d{3})/);
  if (http) return `http_${http[1]}`;
  return msg.slice(0, 60);
}

export function recordUsage(evt: UsageEvent): void {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return;
  const row = {
    provider: evt.provider,
    op: evt.op ?? null,
    audio_seconds: evt.audio_seconds != null ? Math.round(evt.audio_seconds * 100) / 100 : null,
    ok: evt.ok,
    error_code: evt.error_code ?? null,
    detail: evt.detail ?? null,
    user_id: evt.user_id ?? getCurrentUsageUserId(),
  };
  fetch(`${url}/rest/v1/usage_events`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
  })
    .then((r) => {
      if (!r.ok) console.warn('[usage] insert failed', r.status);
      else if (evt.provider === 'elevenlabs' && evt.ok) {
        void checkElevenLabsCreditAlert(url, key);
      }
    })
    .catch((e) => console.warn('[usage] insert error', e));
}

async function checkElevenLabsCreditAlert(supabaseUrl: string, serviceRoleKey: string): Promise<void> {
  const nowMs = Date.now();
  if (nowMs - lastAlertCheckMs < ALERT_CHECK_INTERVAL_MS) return;
  lastAlertCheckMs = nowMs;

  try {
    const base = supabaseUrl.replace(/\/+$/, '');
    const res = await fetch(`${base}/rest/v1/owner_stats_cost_monthly?select=elevenlabs_credits&limit=1`, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    });
    if (!res.ok) return;
    const rows = (await res.json()) as Array<{ elevenlabs_credits?: number }>;
    const creditsUsed = Number(rows?.[0]?.elevenlabs_credits ?? 0);
    const planCredits = Number(Deno.env.get('ELEVENLABS_PLAN_CREDITS') ?? 30000);
    await maybeSendElevenLabsLowCreditAlert({
      creditsUsed,
      planCredits,
      supabaseUrl: base,
      serviceRoleKey,
    });
  } catch (e) {
    console.warn('[usage] low-credit alert check error', e);
  }
}
