-- Hour packs, PayPal/PayFast/Myanmar QR payments, payment proofs bucket (90d retention),
-- and Myanmar notification deduplication.

alter table public.hour_grants
  add column if not exists pack_id text,
  add column if not exists list_amount_value numeric(14, 2),
  add column if not exists launch_offer_applied boolean not null default false,
  add column if not exists reference_code text,
  add column if not exists proof_path text,
  add column if not exists rejected_reason text,
  add column if not exists rejected_at timestamptz,
  add column if not exists payment_source text,
  add column if not exists receipt_sent_at timestamptz,
  add column if not exists user_email text;

alter table public.hour_grants
  drop constraint if exists hour_grants_status_check;

alter table public.hour_grants
  add constraint hour_grants_status_check
  check (status in ('pending', 'active', 'expired', 'cancelled', 'rejected'));

create unique index if not exists hour_grants_method_external_ref_uidx
  on public.hour_grants (payment_method, external_ref)
  where external_ref is not null;

create index if not exists hour_grants_mm_unique_amount_idx
  on public.hour_grants (payment_method, status, amount_value, created_at desc);

create table if not exists public.payment_notifications (
  dedupe_key text primary key,
  source text not null,
  amount_mmk integer not null,
  grant_id uuid references public.hour_grants (id) on delete set null,
  matched boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.payment_notifications enable row level security;

-- Private bucket for Myanmar transfer screenshots (owner-only read, 90-day retention).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do nothing;

drop policy if exists "payment_proofs_insert_own" on storage.objects;
create policy "payment_proofs_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'payment-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "payment_proofs_select_owner" on storage.objects;
create policy "payment_proofs_select_owner"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'payment-proofs'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_owner = true
    )
  );

create or replace function public.cleanup_old_payment_proofs()
returns integer
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_deleted integer := 0;
begin
  delete from storage.objects
  where bucket_id = 'payment-proofs'
    and created_at < now() - interval '90 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke execute on function public.cleanup_old_payment_proofs() from public, anon, authenticated;
grant execute on function public.cleanup_old_payment_proofs() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'cleanup-payment-proofs-90d',
      '15 3 * * *',
      $cron$select public.cleanup_old_payment_proofs();$cron$
    );
  end if;
exception when others then
  null;
end $$;
