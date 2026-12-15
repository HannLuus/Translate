-- Local/staging seed script for testing OwnerDashboard (NEVER run against live!).
-- Seeds sample profiles, hour_grants (trial, paypal, payfast, myanmar_qr pending+active),
-- usage_charges, and usage_events (including >80% ElevenLabs usage to verify red warning).

do $$
declare
  u1 uuid := '11111111-1111-1111-1111-111111111101';
  u2 uuid := '11111111-1111-1111-1111-111111111102';
  u3 uuid := '11111111-1111-1111-1111-111111111103';
begin
  insert into auth.users (id, email)
  values
    (u1, 'aung@yangon-logistics.mm'),
    (u2, 'sarah@cape-imports.co.za'),
    (u3, 'min@mandalay-trade.mm')
  on conflict (id) do nothing;

  insert into public.profiles (id, payer_region, is_owner, agreement_accepted_at)
  values
    (u1, 'myanmar', false, now() - interval '10 days'),
    (u2, 'international', false, now() - interval '3 days'),
    (u3, 'myanmar', false, now() - interval '1 day')
  on conflict (id) do nothing;

  insert into public.hour_grants (user_id, hours_purchased, seconds_remaining, status, payment_method, amount_currency, amount_value, activated_at, expires_at, user_email)
  values
    (u1, 10, 21600, 'active', 'myanmar_qr', 'MMK', 90000, now() - interval '5 days', now() + interval '360 days', 'aung@yangon-logistics.mm'),
    (u2, 5, 14400, 'active', 'payfast', 'ZAR', 240, now() - interval '2 days', now() + interval '363 days', 'sarah@cape-imports.co.za'),
    (u2, 1, 3600, 'active', 'paypal', 'USD', 3, now() - interval '1 day', now() + interval '364 days', 'sarah@cape-imports.co.za'),
    (u3, 0.5, 1800, 'active', 'trial', 'USD', 0, now() - interval '1 day', now() + interval '30 days', 'min@mandalay-trade.mm'),
    (u3, 5, 0, 'pending', 'myanmar_qr', 'MMK', 50037, null, null, 'min@mandalay-trade.mm');

  insert into public.usage_charges (user_id, seconds, reason, created_at)
  values
    (u1, 14400, 'interpret', now() - interval '4 days'),
    (u2, 3600, 'interpret', now() - interval '2 days');

  -- ~22.6 hours of ElevenLabs STT this month (~24,600 credits = 82% of 30,000 plan)
  insert into public.usage_events (ts, provider, op, audio_seconds, ok, user_id, detail)
  values
    (now() - interval '6 days', 'elevenlabs', 'stt', 22000, true, u1, '{"empty":false}'::jsonb),
    (now() - interval '3 days', 'elevenlabs', 'stt', 22000, true, u1, '{"empty":false}'::jsonb),
    (now() - interval '1 day', 'elevenlabs', 'stt', 22000, true, u2, '{"empty":false}'::jsonb),
    (now() - interval '12 hours', 'elevenlabs', 'stt', 15385, true, u2, '{"empty":false}'::jsonb),
    (now() - interval '1 day', 'gemini', 'generate', null, true, u2, '{"in_tokens":146000,"out_tokens":14000,"thinking_tokens":97000}'::jsonb);
end $$;
