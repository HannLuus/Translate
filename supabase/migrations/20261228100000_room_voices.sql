-- Room voices: several people on one computer are separated by voice after the meeting. Additive only.
create table if not exists public.room_voices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  saved_meeting_id uuid not null references public.saved_meetings(id) on delete cascade,
  bot_meeting_id uuid not null references public.bot_meetings(id) on delete cascade,
  participant_id int not null,
  device_name text not null default '',
  status text not null default 'queued' check (status in ('queued', 'working', 'done', 'failed')),
  detail text,
  attempts int not null default 0,
  result jsonb,
  names jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bot_meeting_id, participant_id)
);
create index if not exists room_voices_meeting_idx on public.room_voices (saved_meeting_id);
create index if not exists room_voices_open_idx on public.room_voices (created_at) where status in ('queued', 'working');

alter table public.room_voices enable row level security;
revoke all on public.room_voices from anon, authenticated;
grant select on public.room_voices to authenticated;
grant update (names) on public.room_voices to authenticated;
grant all on public.room_voices to service_role;

drop policy if exists "room_voices_select_own" on public.room_voices;
create policy "room_voices_select_own" on public.room_voices for select to authenticated using (auth.uid() = user_id);
drop policy if exists "room_voices_name_own" on public.room_voices;
create policy "room_voices_name_own" on public.room_voices for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- The computers of a finished bot meeting, with how much each one said (own meetings only, through RLS).
create or replace function public.room_voice_devices(p_saved_meeting uuid)
returns table (bot_meeting_id uuid, participant_id int, name text, lines bigint)
language sql stable security invoker set search_path = public as $$
  select s.bot_meeting_id, s.participant_id, max(s.speaker), count(*)
  from bot_segments s join bot_meetings m on m.id = s.bot_meeting_id
  where m.saved_meeting_id = p_saved_meeting and m.user_id = auth.uid() and m.status in ('ended', 'failed')
  group by 1, 2 order by 4 desc
$$;

-- Ask for a computer to be separated. Only the meeting's owner; a failed one may be asked again.
create or replace function public.request_room_voices(p_bot_meeting uuid, p_participant int)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_m bot_meetings; v_name text; v_id uuid;
begin
  select * into v_m from bot_meetings where id = p_bot_meeting and user_id = auth.uid() and status in ('ended', 'failed');
  if v_m.id is null or v_m.saved_meeting_id is null or v_m.recall_bot_id is null
     or not exists (select 1 from saved_meetings where id = v_m.saved_meeting_id and user_id = auth.uid()) then
    raise exception 'Meeting not found';
  end if;
  select max(speaker) into v_name from bot_segments where bot_meeting_id = p_bot_meeting and participant_id = p_participant;
  if v_name is null then raise exception 'This computer has no lines'; end if;
  insert into room_voices (user_id, saved_meeting_id, bot_meeting_id, participant_id, device_name)
  values (auth.uid(), v_m.saved_meeting_id, p_bot_meeting, p_participant, v_name)
  on conflict (bot_meeting_id, participant_id) do update
    set status = 'queued', detail = null, attempts = 0, updated_at = now()
    where room_voices.status = 'failed'
  returning id into v_id;
  if v_id is null then
    select id into v_id from room_voices where bot_meeting_id = p_bot_meeting and participant_id = p_participant;
  end if;
  return v_id;
end $$;
revoke all on function public.request_room_voices(uuid, int) from public, anon;
revoke all on function public.room_voice_devices(uuid) from public, anon;
grant execute on function public.request_room_voices(uuid, int), public.room_voice_devices(uuid) to authenticated;
notify pgrst, 'reload schema';
