-- Salinan migrasi gabungan Outlier & Sanity Guard + Freshness Metadata
-- Jalankan salah satu file (identik dengan d:\Project\mux\supabase\migrations\20261230000003_outlier_sanity_and_freshness.sql).

alter table public.own_meter_readings
  add column if not exists is_outlier boolean not null default false,
  add column if not exists clean_value double precision,
  add column if not exists outlier_reason text;

alter table public.own_upload_batches
  add column if not exists source_file_hash text,
  add column if not exists outlier_count integer not null default 0;

create index if not exists idx_own_meter_readings_is_outlier
  on public.own_meter_readings (period_month, site_code, is_outlier);
create index if not exists idx_own_upload_batches_file_hash
  on public.own_upload_batches (site_code, source_file_hash);

create or replace view public.v_own_upload_batch_summaries
with (security_invoker = true) as
select
  ub.id,
  ub.site_code,
  ts.city_name,
  ts.is_sfn,
  ub.period_month,
  ub.period_start,
  ub.period_end,
  ub.file_name,
  ub.storage_bucket,
  ub.storage_path,
  ub.status,
  ub.total_rows,
  ub.total_readings,
  ub.equipment_count,
  ub.equipment_catalog,
  ub.warnings,
  ub.error_message,
  ub.uploaded_at,
  ub.processed_at,
  ub.source_file_hash,
  ub.outlier_count
from public.own_upload_batches ub
join public.own_tx_sites ts on ts.site_code = ub.site_code
where ts.site_code not ilike 'TX-KND%'
  and ts.site_code not ilike 'TX-KDI%'
  and ts.city_name not ilike '%kendari%';

grant select on public.v_own_upload_batch_summaries to anon, authenticated;
