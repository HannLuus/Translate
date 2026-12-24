-- Task 22: meeting bot (Recall.ai). Additive only. Claude applies this; do not run it on the live database from a build session.

create table if not exists public.bot_meetings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  meeting_url text,
  recall_bot_id text,
  status text,
  status_detail text,
  saved_meeting_id uuid null,
  subject text,
  meeting_context text,
  glossary jsonb,
  started_at timestamptz,
  ended_at timestamptz,
  billed_seconds int default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.bot_segments (
  id bigserial primary key,
  bot_meeting_id uuid,
  idx int,
  speaker text,
  participant_id int,
  started_at_rel real,
  burmese text,
  english text,
  created_at timestamptz not null default now(),
  unique (bot_meeting_id, idx)
);

create index if not exists bot_segments_meeting_idx_idx
  on public.bot_segments (bot_meeting_id, idx);

create index if not exists bot_meetings_user_id_idx
  on public.bot_meetings (user_id, created_at desc);

alter table public.bot_meetings enable row level security;
alter table public.bot_segments enable row level security;

drop policy if exists "bot_meetings_select_own" on public.bot_meetings;
create policy "bot_meetings_select_own"
  on public.bot_meetings for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "bot_segments_select_own" on public.bot_segments;
create policy "bot_segments_select_own"
  on public.bot_segments for select
  to authenticated
  using (
    exists (
      select 1 from public.bot_meetings m
      where m.id = bot_segments.bot_meeting_id
        and m.user_id = auth.uid()
    )
  );
