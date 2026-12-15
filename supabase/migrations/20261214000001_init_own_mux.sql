-- ============================================================================
-- Migration: Analisa Mux Sendiri (Own TX) - Schema, View, RLS & Storage Bucket
-- Target Supabase Project: dqdffbgxusdmsuhjcqxr
-- Terpisah sepenuhnya dari tabel Rented Mux (prefix `own_` & bucket `own-mux-logsheets`).
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Trigger updated_at (reuse atau buat jika belum ada)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2. Table: own_tx_sites
create table if not exists public.own_tx_sites (
  id uuid primary key default gen_random_uuid(),
  site_code text not null unique,
  city_name text not null,
  is_sfn boolean not null default false,
  raw_header_title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint own_tx_sites_site_code_format check (site_code ~ '^TX-[A-Z0-9-]+$')
);

create index if not exists idx_own_tx_sites_city_name on public.own_tx_sites (city_name);
create index if not exists idx_own_tx_sites_is_sfn on public.own_tx_sites (is_sfn);

drop trigger if exists trg_own_tx_sites_updated_at on public.own_tx_sites;
create trigger trg_own_tx_sites_updated_at
before update on public.own_tx_sites
for each row execute function public.set_updated_at();

-- 3. Table: own_upload_batches
create table if not exists public.own_upload_batches (
  id uuid primary key default gen_random_uuid(),
  site_code text not null references public.own_tx_sites(site_code) on update cascade on delete restrict,
  period_month text not null,
  period_start date,
  period_end date,
  file_name text not null,
  storage_bucket text not null default 'own-mux-logsheets',
  storage_path text not null unique,
  status text not null default 'processing',
  total_rows integer not null default 0,
  total_readings integer not null default 0,
  equipment_count integer not null default 0,
  equipment_catalog jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  error_message text,
  uploaded_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint own_upload_batches_period_month_check check (period_month ~ '^\d{4}-\d{2}$'),
  constraint own_upload_batches_status_check check (status in ('processing', 'completed', 'empty', 'failed'))
);

create index if not exists idx_own_upload_batches_site_month on public.own_upload_batches (site_code, period_month);
create index if not exists idx_own_upload_batches_period_month on public.own_upload_batches (period_month);
create index if not exists idx_own_upload_batches_status on public.own_upload_batches (status);

drop trigger if exists trg_own_upload_batches_updated_at on public.own_upload_batches;
create trigger trg_own_upload_batches_updated_at
before update on public.own_upload_batches
for each row execute function public.set_updated_at();

-- 4. Table: own_walkaround_logs
create table if not exists public.own_walkaround_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.own_upload_batches(id) on delete cascade,
  site_code text not null references public.own_tx_sites(site_code) on update cascade on delete restrict,
  period_month text not null,
  logged_at timestamptz not null,
  raw_timestamp text,
  duration_minutes double precision,
  operator_name text,
  shift text,
  notes text,
  row_number integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint own_walkaround_logs_period_month_check check (period_month ~ '^\d{4}-\d{2}$'),
  constraint own_walkaround_logs_site_logged_unique unique (site_code, logged_at)
);

create index if not exists idx_own_walkaround_logs_batch_id on public.own_walkaround_logs (batch_id);
create index if not exists idx_own_walkaround_logs_period_site_time
  on public.own_walkaround_logs (period_month, site_code, logged_at);

drop trigger if exists trg_own_walkaround_logs_updated_at on public.own_walkaround_logs;
create trigger trg_own_walkaround_logs_updated_at
before update on public.own_walkaround_logs
for each row execute function public.set_updated_at();

-- 5. Table: own_meter_readings
create table if not exists public.own_meter_readings (
  id uuid primary key default gen_random_uuid(),
  walkaround_log_id uuid not null references public.own_walkaround_logs(id) on delete cascade,
  batch_id uuid not null references public.own_upload_batches(id) on delete cascade,
  site_code text not null references public.own_tx_sites(site_code) on update cascade on delete restrict,
  period_month text not null,
  logged_at timestamptz not null,
  eq_code text not null,
  device_model text not null default '',
  equipment_category text not null default 'OTHER',
  parameter_name text not null,
  unit text,
  numeric_value double precision,
  text_value text,
  raw_value text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint own_meter_readings_period_month_check check (period_month ~ '^\d{4}-\d{2}$'),
  constraint own_meter_readings_category_check check (
    equipment_category in ('TX', 'MUX', 'ENCODER', 'IRD', 'UPS', 'GENSET', 'PLN', 'OTHER')
  ),
  constraint own_meter_readings_unique_key unique (site_code, logged_at, eq_code, parameter_name)
);

create index if not exists idx_own_meter_readings_walkaround_log_id on public.own_meter_readings (walkaround_log_id);
create index if not exists idx_own_meter_readings_batch_id on public.own_meter_readings (batch_id);
create index if not exists idx_own_meter_readings_period_site_time
  on public.own_meter_readings (period_month, site_code, logged_at);
create index if not exists idx_own_meter_readings_period_cat
  on public.own_meter_readings (period_month, equipment_category, site_code);

drop trigger if exists trg_own_meter_readings_updated_at on public.own_meter_readings;
create trigger trg_own_meter_readings_updated_at
before update on public.own_meter_readings
for each row execute function public.set_updated_at();

-- 6. View: v_own_upload_batch_summaries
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
join public.own_tx_sites ts on ts.site_code = ub.site_code;

-- 7. Grants & RLS Policies
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.own_tx_sites to anon, authenticated;
grant select, insert, update, delete on table public.own_upload_batches to anon, authenticated;
grant select, insert, update, delete on table public.own_walkaround_logs to anon, authenticated;
grant select, insert, update, delete on table public.own_meter_readings to anon, authenticated;
grant select on public.v_own_upload_batch_summaries to anon, authenticated;

alter table public.own_tx_sites enable row level security;
alter table public.own_upload_batches enable row level security;
alter table public.own_walkaround_logs enable row level security;
alter table public.own_meter_readings enable row level security;

drop policy if exists "own_tx_sites_select" on public.own_tx_sites;
drop policy if exists "own_tx_sites_insert" on public.own_tx_sites;
drop policy if exists "own_tx_sites_update" on public.own_tx_sites;
drop policy if exists "own_tx_sites_delete" on public.own_tx_sites;
create policy "own_tx_sites_select" on public.own_tx_sites for select to anon, authenticated using (true);
create policy "own_tx_sites_insert" on public.own_tx_sites for insert to anon, authenticated with check (true);
create policy "own_tx_sites_update" on public.own_tx_sites for update to anon, authenticated using (true) with check (true);
create policy "own_tx_sites_delete" on public.own_tx_sites for delete to anon, authenticated using (true);

drop policy if exists "own_upload_batches_select" on public.own_upload_batches;
drop policy if exists "own_upload_batches_insert" on public.own_upload_batches;
drop policy if exists "own_upload_batches_update" on public.own_upload_batches;
drop policy if exists "own_upload_batches_delete" on public.own_upload_batches;
create policy "own_upload_batches_select" on public.own_upload_batches for select to anon, authenticated using (true);
create policy "own_upload_batches_insert" on public.own_upload_batches for insert to anon, authenticated with check (true);
create policy "own_upload_batches_update" on public.own_upload_batches for update to anon, authenticated using (true) with check (true);
create policy "own_upload_batches_delete" on public.own_upload_batches for delete to anon, authenticated using (true);

drop policy if exists "own_walkaround_logs_select" on public.own_walkaround_logs;
drop policy if exists "own_walkaround_logs_insert" on public.own_walkaround_logs;
drop policy if exists "own_walkaround_logs_update" on public.own_walkaround_logs;
drop policy if exists "own_walkaround_logs_delete" on public.own_walkaround_logs;
create policy "own_walkaround_logs_select" on public.own_walkaround_logs for select to anon, authenticated using (true);
create policy "own_walkaround_logs_insert" on public.own_walkaround_logs for insert to anon, authenticated with check (true);
create policy "own_walkaround_logs_update" on public.own_walkaround_logs for update to anon, authenticated using (true) with check (true);
create policy "own_walkaround_logs_delete" on public.own_walkaround_logs for delete to anon, authenticated using (true);

drop policy if exists "own_meter_readings_select" on public.own_meter_readings;
drop policy if exists "own_meter_readings_insert" on public.own_meter_readings;
drop policy if exists "own_meter_readings_update" on public.own_meter_readings;
drop policy if exists "own_meter_readings_delete" on public.own_meter_readings;
create policy "own_meter_readings_select" on public.own_meter_readings for select to anon, authenticated using (true);
create policy "own_meter_readings_insert" on public.own_meter_readings for insert to anon, authenticated with check (true);
create policy "own_meter_readings_update" on public.own_meter_readings for update to anon, authenticated using (true) with check (true);
create policy "own_meter_readings_delete" on public.own_meter_readings for delete to anon, authenticated using (true);

-- 8. Storage Bucket: own-mux-logsheets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'own-mux-logsheets',
  'own-mux-logsheets',
  false,
  52428800,
  array[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/octet-stream'
  ]
)
on conflict (id) do update
set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "own_mux_logsheets_select" on storage.objects;
create policy "own_mux_logsheets_select"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'own-mux-logsheets');

drop policy if exists "own_mux_logsheets_insert" on storage.objects;
create policy "own_mux_logsheets_insert"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'own-mux-logsheets');

drop policy if exists "own_mux_logsheets_update" on storage.objects;
create policy "own_mux_logsheets_update"
  on storage.objects for update to anon, authenticated
  using (bucket_id = 'own-mux-logsheets')
  with check (bucket_id = 'own-mux-logsheets');

drop policy if exists "own_mux_logsheets_delete" on storage.objects;
create policy "own_mux_logsheets_delete"
  on storage.objects for delete to anon, authenticated
  using (bucket_id = 'own-mux-logsheets');
