-- Task 21: record each capture session on a saved meeting (start, end, reason).
-- Additive only. Claude applies this; do not run it on the live database from a build session.

alter table public.saved_meetings
  add column if not exists sessions jsonb not null default '[]'::jsonb;
