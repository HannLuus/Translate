-- Task 23: bot attendee list. Additive only. Claude applies this; do not run it on the live database from a build session.

create table if not exists public.bot_attendees (
  bot_meeting_id uuid not null,
  participant_id int not null,
  name text,
  is_host boolean default false,
  joined_at timestamptz,
  left_at timestamptz null,
  visits jsonb not null default '[]'::jsonb,
  primary key (bot_meeting_id, participant_id)
);

create index if not exists bot_attendees_meeting_idx
  on public.bot_attendees (bot_meeting_id);

alter table public.bot_attendees enable row level security;

drop policy if exists "bot_attendees_select_own" on public.bot_attendees;
create policy "bot_attendees_select_own"
  on public.bot_attendees for select
  to authenticated
  using (
    exists (
      select 1 from public.bot_meetings m
      where m.id = bot_attendees.bot_meeting_id
        and m.user_id = auth.uid()
    )
  );
