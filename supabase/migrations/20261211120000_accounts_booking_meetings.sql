-- Accounts, hourly booking grants, and saved meeting text (no audio).

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  payer_region text not null check (payer_region in ('myanmar', 'international')),
  is_owner boolean not null default false,
  agreement_accepted_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id);

create table if not exists public.hour_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  hours_purchased numeric(10, 2) not null check (hours_purchased > 0),
  seconds_remaining numeric(14, 3) not null default 0,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'cancelled')),
  payment_method text not null
    check (payment_method in ('myanmar_qr', 'payfast', 'paypal')),
  amount_currency text not null,
  amount_value numeric(14, 2) not null,
  expires_at timestamptz,
  activated_at timestamptz,
  external_ref text,
  created_at timestamptz not null default now()
);

create index if not exists hour_grants_user_status_idx
  on public.hour_grants (user_id, status, expires_at);

alter table public.hour_grants enable row level security;

create policy "hour_grants_select_own"
  on public.hour_grants for select
  using (auth.uid() = user_id);

create table if not exists public.saved_meetings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Meeting',
  capture_mode text,
  segments jsonb not null default '[]'::jsonb,
  minutes jsonb,
  recording_seconds_used numeric(14, 3) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saved_meetings_user_created_idx
  on public.saved_meetings (user_id, created_at desc);

alter table public.saved_meetings enable row level security;

create policy "saved_meetings_select_own"
  on public.saved_meetings for select
  using (auth.uid() = user_id);

create policy "saved_meetings_insert_own"
  on public.saved_meetings for insert
  with check (auth.uid() = user_id);

create policy "saved_meetings_update_own"
  on public.saved_meetings for update
  using (auth.uid() = user_id);

create policy "saved_meetings_delete_own"
  on public.saved_meetings for delete
  using (auth.uid() = user_id);

-- Owner can list pending Myanmar bookings for confirmation.
create policy "hour_grants_owner_select_pending"
  on public.hour_grants for select
  using (
    status = 'pending'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_owner = true
    )
  );

create or replace function public.get_recording_seconds_balance()
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(seconds_remaining), 0)::numeric
  from hour_grants
  where user_id = auth.uid()
    and status = 'active'
    and expires_at > now()
    and seconds_remaining > 0;
$$;

grant execute on function public.get_recording_seconds_balance() to authenticated;

create or replace function public.consume_recording_seconds(p_seconds numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_left numeric := greatest(p_seconds, 0);
  v_row record;
  v_total numeric;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if exists (select 1 from profiles where id = v_user and is_owner = true) then
    return jsonb_build_object('ok', true, 'owner', true, 'seconds_remaining', null);
  end if;

  if v_left <= 0 then
    select get_recording_seconds_balance() into v_total;
    return jsonb_build_object('ok', true, 'seconds_remaining', v_total);
  end if;

  for v_row in
    select id, seconds_remaining
    from hour_grants
    where user_id = v_user
      and status = 'active'
      and expires_at > now()
      and seconds_remaining > 0
    order by expires_at asc
    for update
  loop
    exit when v_left <= 0;
    if v_row.seconds_remaining >= v_left then
      update hour_grants
      set seconds_remaining = seconds_remaining - v_left
      where id = v_row.id;
      v_left := 0;
    else
      v_left := v_left - v_row.seconds_remaining;
      update hour_grants set seconds_remaining = 0 where id = v_row.id;
    end if;
  end loop;

  select get_recording_seconds_balance() into v_total;
  return jsonb_build_object(
    'ok', v_left <= 0,
    'seconds_remaining', v_total,
    'insufficient', v_left > 0
  );
end;
$$;

grant execute on function public.consume_recording_seconds(numeric) to authenticated;

create or replace function public.touch_saved_meeting_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists saved_meetings_updated_at on public.saved_meetings;
create trigger saved_meetings_updated_at
  before update on public.saved_meetings
  for each row execute function public.touch_saved_meeting_updated_at();