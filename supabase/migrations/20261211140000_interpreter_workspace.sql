-- Per-user scenario profiles, glossary, and briefing (not shared between accounts).

create table if not exists public.interpreter_workspace (
  user_id uuid primary key references auth.users (id) on delete cascade,
  scenario_profiles jsonb not null default '[]'::jsonb,
  active_scenario_id text,
  use_glossary_briefing boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.interpreter_workspace enable row level security;

create policy "interpreter_workspace_select_own"
  on public.interpreter_workspace for select
  using (auth.uid() = user_id);

create policy "interpreter_workspace_insert_own"
  on public.interpreter_workspace for insert
  with check (auth.uid() = user_id);

create policy "interpreter_workspace_update_own"
  on public.interpreter_workspace for update
  using (auth.uid() = user_id);

create or replace function public.touch_interpreter_workspace_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists interpreter_workspace_updated_at on public.interpreter_workspace;
create trigger interpreter_workspace_updated_at
  before update on public.interpreter_workspace
  for each row execute function public.touch_interpreter_workspace_updated_at();