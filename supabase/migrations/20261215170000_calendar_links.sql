-- Task 12: Calendar OAuth links (read-only Outlook / Google Calendar)
-- Stores encrypted OAuth tokens; client can only view non-token metadata for own links.

create table if not exists public.calendar_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  account_email text not null default '',
  enc_tokens text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists calendar_links_user_idx
  on public.calendar_links (user_id);

alter table public.calendar_links enable row level security;

drop policy if exists "calendar_links_owner_select" on public.calendar_links;
create policy "calendar_links_owner_select"
  on public.calendar_links
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "calendar_links_owner_delete" on public.calendar_links;
create policy "calendar_links_owner_delete"
  on public.calendar_links
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Never expose enc_tokens to client roles
revoke all on public.calendar_links from anon, authenticated;
grant select (id, user_id, provider, account_email, created_at, updated_at)
  on public.calendar_links to authenticated;
grant delete on public.calendar_links to authenticated;

-- Public-safe view without token column
create or replace view public.calendar_links_public
  with (security_invoker = true) as
  select id, user_id, provider, account_email, created_at, updated_at
  from public.calendar_links;

grant select on public.calendar_links_public to authenticated;
