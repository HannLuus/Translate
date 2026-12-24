-- One assistant per meeting. Additive; Claude applies it.
alter table public.bot_meetings add column if not exists meeting_key text;
create unique index if not exists bot_meetings_one_active_per_meeting
  on public.bot_meetings (meeting_key)
  where meeting_key is not null and status in ('creating','joining','lobby','recording');
