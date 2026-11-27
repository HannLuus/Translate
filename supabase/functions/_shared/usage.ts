/**
 * Usage metering (added 2026-11-27 after the ElevenLabs quota outage).
 * One row per paid API call in public.usage_events, so we can see what each
 * meeting really costs. Fire-and-forget: a metering failure never breaks
 * interpretation.
 */

export const PCM_BYTES_PER_SECOND = 16000 * 2;

export interface UsageEvent {
  provider: 'elevenlabs' | 'google_speech' | 'gemini';
  op?: string;
  audio_seconds?: number | null;
  ok: boolean;
  error_code?: string | null;
  detail?: Record<string, unknown> | null;
}

/** Short machine-readable code from a provider error message. */
export function errorCode(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const known = msg.match(/quota_exceeded|PROHIBITED_CONTENT|MAX_TOKENS|RESOURCE_EXHAUSTED|SAFETY|non-Myanmar|error (\d{3})/);
  if (known) return known[1] ? `http_${known[1]}` : known[0];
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
    })
    .catch((e) => console.warn('[usage] insert error', e));
}
