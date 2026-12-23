-- Task 18: account-level people directory and permanent glossary.
-- Additive only. Claude applies this; do not run it on the live database from a build session.

alter table public.interpreter_workspace
  add column if not exists people_directory jsonb not null default '[]'::jsonb;

alter table public.interpreter_workspace
  add column if not exists permanent_glossary jsonb not null default '[]'::jsonb;

-- Snapshot of the people chosen for a saved meeting (ids + name/position/department).
alter table public.saved_meetings
  add column if not exists people_snapshot jsonb;
