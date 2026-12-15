-- Server-side billing: per-user balance check, FIFO charge with usage audit log,
-- and revoking client-side consume_recording_seconds execution.

create table if not exists public.usage_charges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  seconds numeric(14, 3) not null check (seconds >= 0),
  reason text not null,
  created_at timestamptz not null default now()
);

create index if not exists usage_charges_user_created_idx
  on public.usage_charges (user_id, created_at desc);

alter table public.usage_charges enable row level security;

create policy "usage_charges_select_own"
  on public.usage_charges for select
  using (auth.uid() = user_id);

create or replace function public.balance_seconds_for(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(seconds_remaining), 0)::numeric
  from hour_grants
  where user_id = p_user
    and status = 'active'
    and expires_at > now()
    and seconds_remaining > 0;
$$;

revoke execute on function public.balance_seconds_for(uuid) from public, anon, authenticated;
grant execute on function public.balance_seconds_for(uuid) to service_role;

create or replace function public.charge_seconds_for(
  p_user uuid,
  p_seconds numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_left numeric := greatest(coalesce(p_seconds, 0), 0);
  v_deducted numeric := 0;
  v_row record;
  v_total numeric;
begin
  if p_user is null then
    raise exception 'p_user is required';
  end if;

  if exists (select 1 from profiles where id = p_user and is_owner = true) then
    return jsonb_build_object(
      'ok', true,
      'owner', true,
      'seconds_remaining', null,
      'insufficient', false
    );
  end if;

  if v_left <= 0 then
    select balance_seconds_for(p_user) into v_total;
    return jsonb_build_object(
      'ok', true,
      'seconds_remaining', v_total,
      'insufficient', false
    );
  end if;

  for v_row in
    select id, seconds_remaining
    from hour_grants
    where user_id = p_user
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
      v_deducted := v_deducted + v_left;
      v_left := 0;
    else
      v_deducted := v_deducted + v_row.seconds_remaining;
      v_left := v_left - v_row.seconds_remaining;
      update hour_grants set seconds_remaining = 0 where id = v_row.id;
    end if;
  end loop;

  if v_deducted > 0 then
    insert into public.usage_charges (user_id, seconds, reason)
    values (p_user, v_deducted, coalesce(nullif(trim(p_reason), ''), 'unknown'));
  end if;

  select balance_seconds_for(p_user) into v_total;
  return jsonb_build_object(
    'ok', v_left <= 0,
    'seconds_remaining', v_total,
    'insufficient', v_left > 0
  );
end;
$$;

revoke execute on function public.charge_seconds_for(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.charge_seconds_for(uuid, numeric, text) to service_role;

revoke execute on function public.consume_recording_seconds(numeric) from public, anon, authenticated;
