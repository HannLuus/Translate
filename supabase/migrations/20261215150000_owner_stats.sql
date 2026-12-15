-- Usage metering user attribution, monthly alert deduplication, and owner dashboard SQL views.

create table if not exists public.usage_events (
  id bigserial primary key,
  ts timestamptz not null default now(),
  provider text not null,
  op text,
  audio_seconds numeric(10, 2),
  ok boolean not null default true,
  error_code text,
  detail jsonb
);

alter table public.usage_events
  add column if not exists user_id uuid references auth.users (id) on delete set null;

create index if not exists usage_events_ts_idx
  on public.usage_events (ts desc);

create index if not exists usage_events_user_ts_idx
  on public.usage_events (user_id, ts desc)
  where user_id is not null;

alter table public.usage_events enable row level security;

create table if not exists public.alerts_sent (
  alert_key text primary key,
  sent_at timestamptz not null default now(),
  detail jsonb
);

alter table public.alerts_sent enable row level security;

-- Owner dashboard views (view-owner / security definer semantics, service_role only).
create or replace view public.owner_stats_users as
with paid_users as (
  select distinct user_id
  from public.hour_grants
  where payment_method in ('myanmar_qr', 'payfast', 'paypal')
    and status in ('active', 'expired')
),
trial_users as (
  select distinct user_id
  from public.hour_grants
  where payment_method = 'trial'
    and user_id not in (select user_id from paid_users)
)
select
  (select count(*) from public.profiles)::integer as total_users,
  (select count(*) from public.profiles where created_at >= now() - interval '7 days')::integer as new_this_week,
  (select count(*) from trial_users)::integer as trial_users,
  (select count(*) from paid_users)::integer as paid_users,
  (select count(*) from public.hour_grants where status = 'pending' and payment_method = 'myanmar_qr')::integer as pending_myanmar_count;

revoke all on public.owner_stats_users from public, anon, authenticated;
grant select on public.owner_stats_users to service_role;

create or replace view public.owner_stats_money_monthly as
select
  payment_method,
  amount_currency,
  coalesce(sum(hours_purchased), 0)::numeric(12, 2) as hours_sold,
  coalesce(sum(amount_value), 0)::numeric(14, 2) as revenue,
  count(*)::integer as order_count
from public.hour_grants
where status in ('active', 'expired')
  and payment_method in ('myanmar_qr', 'payfast', 'paypal')
  and coalesce(activated_at, created_at) >= date_trunc('month', now() at time zone 'utc')
group by payment_method, amount_currency
order by payment_method, amount_currency;

revoke all on public.owner_stats_money_monthly from public, anon, authenticated;
grant select on public.owner_stats_money_monthly to service_role;

create or replace view public.owner_stats_daily_usage as
select
  to_char(date_trunc('day', ts at time zone 'utc'), 'YYYY-MM-DD') as day,
  round((coalesce(sum(audio_seconds), 0) / 3600.0)::numeric, 3) as meeting_hours,
  count(*)::integer as segments
from public.usage_events
where op = 'stt'
  and ok = true
  and ts >= now() - interval '30 days'
group by 1
order by 1 asc;

revoke all on public.owner_stats_daily_usage from public, anon, authenticated;
grant select on public.owner_stats_daily_usage to service_role;

create or replace view public.owner_stats_top_users as
select
  uc.user_id,
  coalesce(u.email, uc.user_id::text) as email,
  round((coalesce(sum(uc.seconds), 0) / 60.0)::numeric, 1) as minutes_used
from public.usage_charges uc
left join auth.users u on u.id = uc.user_id
group by uc.user_id, u.email
order by sum(uc.seconds) desc
limit 10;

revoke all on public.owner_stats_top_users from public, anon, authenticated;
grant select on public.owner_stats_top_users to service_role;

create or replace view public.owner_stats_cost_monthly as
select
  coalesce(sum(audio_seconds) filter (where provider = 'elevenlabs' and ok = true), 0)::numeric(14, 2) as elevenlabs_seconds,
  round((coalesce(sum(audio_seconds) filter (where provider = 'elevenlabs' and ok = true), 0) * 3900.0 / 3600.0)::numeric, 0)::integer as elevenlabs_credits,
  coalesce(sum(audio_seconds) filter (where provider = 'google_speech' and ok = true), 0)::numeric(14, 2) as google_speech_seconds,
  coalesce(sum((detail->>'in_tokens')::numeric) filter (where provider = 'gemini' and ok = true), 0)::bigint as gemini_in_tokens,
  coalesce(sum((detail->>'out_tokens')::numeric) filter (where provider = 'gemini' and ok = true), 0)::bigint as gemini_out_tokens,
  coalesce(sum((detail->>'thinking_tokens')::numeric) filter (where provider = 'gemini' and ok = true), 0)::bigint as gemini_thinking_tokens,
  coalesce(sum(audio_seconds) filter (where provider in ('elevenlabs', 'google_speech') and op = 'stt' and ok = true), 0)::numeric(14, 2) as meeting_seconds
from public.usage_events
where ts >= date_trunc('month', now() at time zone 'utc');

revoke all on public.owner_stats_cost_monthly from public, anon, authenticated;
grant select on public.owner_stats_cost_monthly to service_role;
