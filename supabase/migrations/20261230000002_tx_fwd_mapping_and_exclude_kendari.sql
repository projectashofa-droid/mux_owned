-- ============================================================================
-- Migration 002: TX Fwd Avg Priority View & Exclude/Cleanup Kendari from Own Mux
-- Target Supabase Project: dqdffbgxusdmsuhjcqxr
-- Aman dijalankan ulang (idempotent) di Supabase SQL Editor.
-- ============================================================================

-- 1. Hapus seluruh record Kendari (TX-KND / TX-KDI) dari tabel own_* (Mux Sendiri)
delete from public.own_meter_readings
where site_code ilike 'TX-KND%'
   or site_code ilike 'TX-KDI%'
   or site_code in (
     select site_code from public.own_tx_sites where city_name ilike '%kendari%'
   );

delete from public.own_walkaround_logs
where site_code ilike 'TX-KND%'
   or site_code ilike 'TX-KDI%'
   or site_code in (
     select site_code from public.own_tx_sites where city_name ilike '%kendari%'
   );

delete from public.own_upload_batches
where site_code ilike 'TX-KND%'
   or site_code ilike 'TX-KDI%'
   or site_code in (
     select site_code from public.own_tx_sites where city_name ilike '%kendari%'
   );

delete from public.own_tx_sites
where site_code ilike 'TX-KND%'
   or site_code ilike 'TX-KDI%'
   or city_name ilike '%kendari%';

-- 2. Perbarui view v_own_upload_batch_summaries agar mengecualikan Kendari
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
  ub.processed_at
from public.own_upload_batches ub
join public.own_tx_sites ts on ts.site_code = ub.site_code
where ts.site_code not ilike 'TX-KND%'
  and ts.site_code not ilike 'TX-KDI%'
  and ts.city_name not ilike '%kendari%';

grant select on public.v_own_upload_batch_summaries to anon, authenticated;

-- 3. View v_own_tx_fwd_summary:
--    Menghitung TX Fwd Avg per site & bulan dengan prioritas:
--      1. Combine Output Power / Combined Output Power
--      2. Forward Power
--      3. Output Power
--    (case-insensitive, trim, toleransi spasi ganda; konversi kW -> Watt;
--     tidak memetakan label Output generik non-power).
create or replace view public.v_own_tx_fwd_summary
with (security_invoker = true) as
with classified as (
  select
    mr.site_code,
    ts.city_name,
    mr.period_month,
    mr.parameter_name,
    mr.unit,
    case
      when lower(regexp_replace(trim(regexp_replace(mr.parameter_name, '\s*\([^)]*\)\s*$', '')), '\s+', ' ', 'g'))
           in ('combine output power', 'combined output power') then 1
      when lower(regexp_replace(trim(regexp_replace(mr.parameter_name, '\s*\([^)]*\)\s*$', '')), '\s+', ' ', 'g'))
           = 'forward power' then 2
      when lower(regexp_replace(trim(regexp_replace(mr.parameter_name, '\s*\([^)]*\)\s*$', '')), '\s+', ' ', 'g'))
           = 'output power' then 3
      else null
    end as prio,
    case
      when coalesce(mr.unit, '') ~* '\bkw\b' or mr.parameter_name ~* '\(\s*kw\s*\)'
        then mr.numeric_value * 1000.0
      else mr.numeric_value
    end as watts_value
  from public.own_meter_readings mr
  join public.own_tx_sites ts on ts.site_code = mr.site_code
  where mr.equipment_category = 'TX'
    and mr.numeric_value is not null
    and ts.site_code not ilike 'TX-KND%'
    and ts.site_code not ilike 'TX-KDI%'
    and ts.city_name not ilike '%kendari%'
),
best_prio as (
  select site_code, period_month, min(prio) as min_prio
  from classified
  where prio is not null
  group by site_code, period_month
)
select
  c.site_code,
  c.city_name,
  c.period_month,
  min(c.parameter_name) as matched_parameter,
  c.prio as matched_priority,
  round(avg(c.watts_value)::numeric, 2) as tx_fwd_avg_watts,
  round(min(c.watts_value)::numeric, 2) as tx_fwd_min_watts,
  round(max(c.watts_value)::numeric, 2) as tx_fwd_max_watts,
  count(*) as sample_count
from classified c
join best_prio bp
  on bp.site_code = c.site_code
 and bp.period_month = c.period_month
 and bp.min_prio = c.prio
group by c.site_code, c.city_name, c.period_month, c.prio;

grant select on public.v_own_tx_fwd_summary to anon, authenticated;
