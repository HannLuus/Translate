-- Free trial (30 minutes) for confirmed new sign-ups, one trial per normalized email ever.

alter table public.hour_grants
  drop constraint if exists hour_grants_payment_method_check;

alter table public.hour_grants
  add constraint hour_grants_payment_method_check
  check (payment_method in ('myanmar_qr', 'payfast', 'paypal', 'trial'));

create table if not exists public.trial_claims (
  email_normalized text primary key,
  user_id uuid,
  created_at timestamptz not null default now()
);

alter table public.trial_claims enable row level security;
