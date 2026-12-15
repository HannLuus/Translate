-- Task 11: Email minutes rate-limit log + full-text/trigram search across saved meetings (incl. Burmese).

-- 1. Minutes email send log (rate limiting: max 10 sends / user / hour)
create table if not exists public.minutes_emails (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  meeting_id uuid not null references public.saved_meetings (id) on delete cascade,
  recipients integer not null check (recipients > 0 and recipients <= 20),
  created_at timestamptz not null default now()
);

create index if not exists minutes_emails_user_created_idx
  on public.minutes_emails (user_id, created_at desc);

alter table public.minutes_emails enable row level security;

create policy "minutes_emails_select_own"
  on public.minutes_emails for select
  using (auth.uid() = user_id);

-- 2. Search across past meetings (title, minutes, English + Burmese transcript)
create extension if not exists pg_trgm;

create or replace function public.build_meeting_search_text(
  p_title text,
  p_minutes jsonb,
  p_segments jsonb
)
returns text
language plpgsql
immutable
as $$
declare
  v_parts text[] := array[]::text[];
  v_item jsonb;
  v_seg jsonb;
begin
  if p_title is not null and length(trim(p_title)) > 0 then
    v_parts := array_append(v_parts, p_title);
  end if;

  if p_minutes is not null and jsonb_typeof(p_minutes) = 'object' then
    if coalesce(p_minutes->>'executiveSummary', '') <> '' then
      v_parts := array_append(v_parts, p_minutes->>'executiveSummary');
    elsif coalesce(p_minutes->>'summary', '') <> '' then
      v_parts := array_append(v_parts, p_minutes->>'summary');
    end if;

    if jsonb_typeof(p_minutes->'decisions') = 'array' then
      for v_item in select value from jsonb_array_elements(p_minutes->'decisions') loop
        if jsonb_typeof(v_item) = 'string' then
          v_parts := array_append(v_parts, v_item #>> '{}');
        end if;
      end loop;
    end if;

    if jsonb_typeof(p_minutes->'actionItems') = 'array' then
      for v_item in select value from jsonb_array_elements(p_minutes->'actionItems') loop
        if jsonb_typeof(v_item) = 'string' then
          v_parts := array_append(v_parts, v_item #>> '{}');
        elsif jsonb_typeof(v_item) = 'object' then
          v_parts := array_append(v_parts, concat_ws(' ', v_item->>'owner', v_item->>'task', v_item->>'due'));
        end if;
      end loop;
    end if;

    if jsonb_typeof(p_minutes->'actionItemsDetailed') = 'array' then
      for v_item in select value from jsonb_array_elements(p_minutes->'actionItemsDetailed') loop
        if jsonb_typeof(v_item) = 'object' then
          v_parts := array_append(v_parts, concat_ws(' ', v_item->>'owner', v_item->>'task', v_item->>'due'));
        end if;
      end loop;
    end if;

    if jsonb_typeof(p_minutes->'openQuestions') = 'array' then
      for v_item in select value from jsonb_array_elements(p_minutes->'openQuestions') loop
        if jsonb_typeof(v_item) = 'string' then
          v_parts := array_append(v_parts, v_item #>> '{}');
        end if;
      end loop;
    end if;
  end if;

  if p_segments is not null and jsonb_typeof(p_segments) = 'array' then
    for v_seg in select value from jsonb_array_elements(p_segments) loop
      if jsonb_typeof(v_seg) = 'object' then
        if coalesce(v_seg->>'english', '') <> '' then
          v_parts := array_append(v_parts, v_seg->>'english');
        end if;
        if coalesce(v_seg->>'burmese', '') <> '' then
          v_parts := array_append(v_parts, v_seg->>'burmese');
        end if;
      end if;
    end loop;
  end if;

  return array_to_string(v_parts, E'\n');
end;
$$;

alter table public.saved_meetings
  add column if not exists search_text text
  generated always as (public.build_meeting_search_text(title, minutes, segments)) stored;

create index if not exists saved_meetings_search_trgm_idx
  on public.saved_meetings using gin (search_text gin_trgm_ops);

create or replace function public.search_saved_meetings(q text)
returns table (
  id uuid,
  title text,
  capture_mode text,
  segments jsonb,
  minutes jsonb,
  recording_seconds_used numeric,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  with clean as (
    select replace(replace(replace(trim(coalesce(q, '')), '\', '\\'), '%', '\%'), '_', '\_') as pattern
  )
  select
    m.id,
    m.title,
    m.capture_mode,
    m.segments,
    m.minutes,
    m.recording_seconds_used,
    m.created_at,
    m.updated_at
  from public.saved_meetings m, clean c
  where c.pattern <> ''
    and m.search_text ilike '%' || c.pattern || '%' escape '\'
  order by m.created_at desc
  limit 50;
$$;

grant execute on function public.search_saved_meetings(text) to authenticated;
