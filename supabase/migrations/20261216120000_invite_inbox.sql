-- Task 14: "Send us your invitation" (meetings@vetrojunction.com)
-- Tables for inbound meeting invitations, linked sender addresses, pending unknown-sender invites,
-- and daily reply throttling.

create table if not exists public.inbox_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null unique,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists inbox_addresses_user_idx
  on public.inbox_addresses (user_id);

alter table public.inbox_addresses enable row level security;

drop policy if exists "inbox_addresses_owner_select" on public.inbox_addresses;
create policy "inbox_addresses_owner_select"
  on public.inbox_addresses
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "inbox_addresses_owner_delete" on public.inbox_addresses;
create policy "inbox_addresses_owner_delete"
  on public.inbox_addresses
  for delete
  to authenticated
  using (auth.uid() = user_id);

revoke all on public.inbox_addresses from anon, authenticated;
grant select, delete on public.inbox_addresses to authenticated;

-- Forwarded / invited meetings ready for the user
create table if not exists public.inbox_meetings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email_id text not null unique,
  ical_uid text,
  received_at timestamptz not null default now(),
  title text not null default '',
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean not null default false,
  organizer jsonb,
  people jsonb not null default '[]'::jsonb,
  agenda text not null default '',
  join_url text,
  status text not null default 'new' check (status in ('new', 'used', 'cancelled')),
  from_email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inbox_meetings_user_received_idx
  on public.inbox_meetings (user_id, received_at desc);

create unique index if not exists inbox_meetings_user_uid_uniq
  on public.inbox_meetings (user_id, ical_uid)
  where ical_uid is not null;

alter table public.inbox_meetings enable row level security;

drop policy if exists "inbox_meetings_owner_select" on public.inbox_meetings;
create policy "inbox_meetings_owner_select"
  on public.inbox_meetings
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "inbox_meetings_owner_update" on public.inbox_meetings;
create policy "inbox_meetings_owner_update"
  on public.inbox_meetings
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "inbox_meetings_owner_delete" on public.inbox_meetings;
create policy "inbox_meetings_owner_delete"
  on public.inbox_meetings
  for delete
  to authenticated
  using (auth.uid() = user_id);

revoke all on public.inbox_meetings from anon, authenticated;
grant select, delete on public.inbox_meetings to authenticated;
grant update (status, updated_at) on public.inbox_meetings to authenticated;

-- Pending invites from unknown senders + address-link verification tokens (server-only)
create table if not exists public.inbox_pending (
  id uuid primary key default gen_random_uuid(),
  email_id text not null unique,
  user_id uuid references auth.users(id) on delete cascade,
  from_email text not null,
  parsed jsonb,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists inbox_pending_from_idx
  on public.inbox_pending (from_email);

alter table public.inbox_pending enable row level security;
revoke all on public.inbox_pending from anon, authenticated;

-- Throttle unknown-sender replies to once per address per day (server-only)
create table if not exists public.inbox_reply_throttle (
  email text primary key,
  last_replied_at timestamptz not null default now()
);

alter table public.inbox_reply_throttle enable row level security;
revoke all on public.inbox_reply_throttle from anon, authenticated;

-- Case-insensitive user lookup by email for service_role only
create or replace function public.find_user_id_by_email(p_email text)
returns uuid
language sql
security definer
set search_path = public, auth
as $$
  select id
  from auth.users
  where lower(email) = lower(trim(p_email))
  limit 1;
$$;

revoke all on function public.find_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.find_user_id_by_email(text) to service_role;

-- 60-day cleanup for unused invitations + expired pending tokens
create or replace function public.cleanup_old_inbox_invites()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.inbox_meetings
  where status = 'new'
    and received_at < now() - interval '60 days';

  delete from public.inbox_pending
  where expires_at < now();
end;
$$;

revoke all on function public.cleanup_old_inbox_invites() from public, anon, authenticated;
grant execute on function public.cleanup_old_inbox_invites() to service_role;
