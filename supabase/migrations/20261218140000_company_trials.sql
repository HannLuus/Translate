-- Task 16: Company-only free trial (certificate verification, one trial per registration number ever).

create table if not exists public.company_trials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  user_email text,
  company_name text not null,
  reg_no_raw text not null,
  reg_no_norm text not null unique,
  phone_raw text not null,
  phone_norm text not null,
  user_role text not null,
  cert_path text not null,
  cert_sha256 text not null,
  ai_result jsonb,
  status text not null check (status in ('pending', 'approved', 'rejected')),
  decided_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create index if not exists company_trials_user_id_idx on public.company_trials (user_id, created_at desc);
create index if not exists company_trials_phone_norm_idx on public.company_trials (phone_norm);
create index if not exists company_trials_cert_sha256_idx on public.company_trials (cert_sha256);
create index if not exists company_trials_status_idx on public.company_trials (status, created_at desc);

alter table public.company_trials enable row level security;

drop policy if exists "company_trials_select_own" on public.company_trials;
create policy "company_trials_select_own"
  on public.company_trials for select
  to authenticated
  using (auth.uid() = user_id);

-- Private bucket for DICA company certificates (service_role + owner dashboard read only, 180-day retention).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'company-certificates',
  'company-certificates',
  false,
  10485760,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "company_certs_insert_own" on storage.objects;
create policy "company_certs_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'company-certificates'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "company_certs_select_owner" on storage.objects;
create policy "company_certs_select_owner"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'company-certificates'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_owner = true
    )
  );

-- Delete certificate files 180 days after decision (keep company_trials rows + cert_sha256 + reg_no_norm forever).
create or replace function public.cleanup_old_company_certificates()
returns integer
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_deleted integer := 0;
begin
  delete from storage.objects o
  where o.bucket_id = 'company-certificates'
    and (
      exists (
        select 1
        from public.company_trials ct
        where ct.cert_path = o.name
          and ct.decided_at is not null
          and ct.decided_at < now() - interval '180 days'
      )
      or (
        not exists (
          select 1
          from public.company_trials ct
          where ct.cert_path = o.name
            and ct.status = 'pending'
        )
        and o.created_at < now() - interval '180 days'
      )
    );
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke execute on function public.cleanup_old_company_certificates() from public, anon, authenticated;
grant execute on function public.cleanup_old_company_certificates() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'cleanup-company-certificates-180d',
      '30 3 * * *',
      $cron$select public.cleanup_old_company_certificates();$cron$
    );
  end if;
exception when others then
  null;
end $$;

-- Owner dashboard view for company trials.
create or replace view public.owner_stats_company_trials as
select
  ct.id,
  ct.company_name,
  ct.reg_no_raw,
  ct.reg_no_norm,
  ct.status,
  ct.created_at,
  ct.decided_at,
  coalesce(round((sum(uc.seconds) / 60.0)::numeric, 1), 0)::numeric(10, 1) as minutes_used
from public.company_trials ct
left join public.usage_charges uc on uc.user_id = ct.user_id
group by ct.id, ct.company_name, ct.reg_no_raw, ct.reg_no_norm, ct.status, ct.created_at, ct.decided_at
order by ct.created_at desc
limit 100;

revoke all on public.owner_stats_company_trials from public, anon, authenticated;
grant select on public.owner_stats_company_trials to service_role;
