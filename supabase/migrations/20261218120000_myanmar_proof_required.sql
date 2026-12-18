-- Task 15: Myanmar payments require proof of payment, track proof submission & 12h reminder,
-- expand payment-proofs bucket to 10 MB + HEIC/PDF, and delete proofs 90 days after approval.

alter table public.hour_grants
  add column if not exists proof_submitted_at timestamptz,
  add column if not exists reminder_12h_sent_at timestamptz;

create index if not exists hour_grants_mm_reminder_idx
  on public.hour_grants (payment_method, status, reminder_12h_sent_at, proof_submitted_at)
  where payment_method = 'myanmar_qr' and status = 'pending';

-- Expand private payment-proofs bucket to 10 MB and allow HEIC + PDF in addition to standard images.
update storage.buckets
set
  file_size_limit = 10485760,
  allowed_mime_types = array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
where id = 'payment-proofs';

-- Delete payment proofs 90 days after approval (activated_at), or 90 days after rejection/orphan creation.
create or replace function public.cleanup_old_payment_proofs()
returns integer
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_deleted integer := 0;
begin
  delete from storage.objects o
  where o.bucket_id = 'payment-proofs'
    and (
      exists (
        select 1
        from public.hour_grants g
        where g.proof_path = o.name
          and g.status = 'active'
          and g.activated_at is not null
          and g.activated_at < now() - interval '90 days'
      )
      or (
        not exists (
          select 1
          from public.hour_grants g
          where g.proof_path = o.name
            and g.status in ('pending', 'active')
        )
        and o.created_at < now() - interval '90 days'
      )
    );
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke execute on function public.cleanup_old_payment_proofs() from public, anon, authenticated;
grant execute on function public.cleanup_old_payment_proofs() to service_role;
