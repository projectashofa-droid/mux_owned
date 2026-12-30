import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { OWN_MUX_STORAGE_BUCKET } from './supabase';
import {
  extractMetadataFromFileName,
  isExcludedOwnMuxSite,
  parseOwnMuxLogsheetBuffer,
  type OwnEquipmentBlock,
  type ParsedOwnMuxLogsheet,
} from './ownMuxLogsheetParser';

export interface OwnFileProcessResult {
  fileName: string;
  storagePath: string;
  batchId: string | null;
  siteCode: string;
  cityName: string;
  isSfn: boolean;
  periodMonth: string;
  periodStart: string | null;
  periodEnd: string | null;
  status: 'completed' | 'empty' | 'failed';
  totalRows: number;
  totalReadings: number;
  outlierCount: number;
  sourceFileHash: string | null;
  equipmentBlocks: OwnEquipmentBlock[];
  warnings: string[];
  errorMessage: string | null;
  durationMs: number;
}

export interface StoredOwnBatchSummary {
  id: string;
  site_code: string;
  city_name: string;
  is_sfn: boolean;
  period_month: string;
  period_start: string | null;
  period_end: string | null;
  file_name: string;
  storage_bucket: string;
  storage_path: string;
  status: 'processing' | 'completed' | 'empty' | 'failed';
  total_rows: number;
  total_readings: number;
  outlier_count?: number | null;
  source_file_hash?: string | null;
  equipment_count: number;
  equipment_catalog: OwnEquipmentBlock[];
  warnings: string[];
  error_message: string | null;
  uploaded_at: string;
  processed_at: string | null;
}

export interface UploadProgressEvent {
  fileName: string;
  stage:
    | 'detecting'
    | 'uploading_storage'
    | 'downloading_storage'
    | 'parsing'
    | 'upserting_db'
    | 'done'
    | 'failed';
  detail: string;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback null pada environment tanpa Web Crypto
  }
  return null;
}

function isMissingColumnError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = `${err.message ?? ''} ${err.code ?? ''}`;
  return err.code === '42703' || /column|schema cache/i.test(msg);
}

export function formatSupabaseError(
  error: PostgrestError | { message: string; code?: string; details?: string; hint?: string }
): string {
  const parts = [error.message];
  if (error.code) parts.push(`code=${error.code}`);
  if (error.details) parts.push(`details=${error.details}`);
  if (error.hint) parts.push(`hint=${error.hint}`);
  return parts.join(' | ');
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /timeout|fetch|network|502|503|504|520|429|ECONNRESET/i.test(msg);
      if (!isTransient || attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  throw lastErr;
}

async function resolvePeriodMonthForUpload(file: File, overridePeriodMonth?: string): Promise<string> {
  if (overridePeriodMonth && /^\d{4}-\d{2}$/.test(overridePeriodMonth.trim())) {
    return overridePeriodMonth.trim();
  }
  const fromName = extractMetadataFromFileName(file.name);
  if (fromName.periodMonth) return fromName.periodMonth;
  const buf = await file.arrayBuffer();
  return parseOwnMuxLogsheetBuffer(buf, file.name).periodMonth;
}

async function ingestParsedOwnLogsheetToDb(
  supabase: SupabaseClient,
  parsed: ParsedOwnMuxLogsheet,
  storageBucket: string,
  storagePath: string,
  safeFileName: string,
  sourceFileHash: string | null,
  report: (stage: UploadProgressEvent['stage'], detail: string) => void
): Promise<{
  batchId: string;
  finalStatus: 'completed' | 'empty';
  upsertedRows: number;
  upsertedReadings: number;
}> {
  report('upserting_db', `Upsert master site ${parsed.siteCode} (${parsed.cityName})...`);
  if (isExcludedOwnMuxSite(parsed.siteCode, parsed.cityName)) {
    throw new Error(
      `Site ${parsed.siteCode} (${parsed.cityName}) termasuk kategori MUX Sewa dan dikecualikan dari Mux Sendiri. Upload file ini ke aplikasi MUX Sewa.`
    );
  }
  const { error: siteError } = await supabase.from('own_tx_sites').upsert(
    {
      site_code: parsed.siteCode,
      city_name: parsed.cityName,
      is_sfn: parsed.isSfn,
      raw_header_title: parsed.rawHeaderTitle,
    },
    { onConflict: 'site_code' }
  );
  if (siteError) {
    throw new Error(`[own_tx_sites.upsert] ${formatSupabaseError(siteError)}`);
  }

  const baseBatchPayload = {
    site_code: parsed.siteCode,
    period_month: parsed.periodMonth,
    period_start: parsed.periodStart,
    period_end: parsed.periodEnd,
    file_name: safeFileName,
    storage_bucket: storageBucket,
    storage_path: storagePath,
    status: 'processing',
    total_rows: 0,
    total_readings: 0,
    equipment_count: parsed.equipmentBlocks.length,
    equipment_catalog: parsed.equipmentBlocks,
    warnings: parsed.warnings,
    error_message: null,
    processed_at: null,
  };

  let supportsExtendedBatchCols = true;
  let { data: batchRow, error: batchError } = await supabase
    .from('own_upload_batches')
    .upsert(
      {
        ...baseBatchPayload,
        source_file_hash: sourceFileHash,
        outlier_count: parsed.outlierCount,
      },
      { onConflict: 'storage_path' }
    )
    .select('id')
    .single();

  if (batchError && isMissingColumnError(batchError)) {
    supportsExtendedBatchCols = false;
    const retry = await supabase
      .from('own_upload_batches')
      .upsert(baseBatchPayload, { onConflict: 'storage_path' })
      .select('id')
      .single();
    batchRow = retry.data;
    batchError = retry.error;
  }

  if (batchError || !batchRow) {
    throw new Error(
      `[own_upload_batches.upsert] ${batchError ? formatSupabaseError(batchError) : 'Tidak ada ID batch'}`
    );
  }
  const batchId = batchRow.id as string;

  let upsertedRows = 0;
  let upsertedReadings = 0;

  try {
    // Idempotency: bersihkan data lama pada rentang tanggal/periode yang sama untuk site ini sebelum upsert
    if (parsed.walkaroundLogs.length > 0) {
      const sortedLogged = parsed.walkaroundLogs.map((l) => l.loggedAt).sort();
      const rangeStart = parsed.periodStart
        ? `${parsed.periodStart}T00:00:00+07:00`
        : sortedLogged[0];
      const rangeEnd = parsed.periodEnd
        ? `${parsed.periodEnd}T23:59:59+07:00`
        : sortedLogged[sortedLogged.length - 1];

      report(
        'upserting_db',
        `Sinkronisasi idempoten ${parsed.siteCode} (${parsed.periodStart ?? parsed.periodMonth})...`
      );

      let delReadingsQuery = supabase
        .from('own_meter_readings')
        .delete()
        .eq('site_code', parsed.siteCode);
      if (parsed.periodStart && parsed.periodEnd) {
        delReadingsQuery = delReadingsQuery.gte('logged_at', rangeStart).lte('logged_at', rangeEnd);
      } else {
        delReadingsQuery = delReadingsQuery.eq('period_month', parsed.periodMonth);
      }
      const { error: delReadErr } = await delReadingsQuery;
      if (delReadErr) {
        throw new Error(`[own_meter_readings.delete_stale] ${formatSupabaseError(delReadErr)}`);
      }

      if (parsed.periodStart && parsed.periodEnd) {
        const { error: delLogErr } = await supabase
          .from('own_walkaround_logs')
          .delete()
          .eq('site_code', parsed.siteCode)
          .gte('logged_at', rangeStart)
          .lte('logged_at', rangeEnd);
        if (delLogErr) {
          throw new Error(`[own_walkaround_logs.delete_stale] ${formatSupabaseError(delLogErr)}`);
        }
      }
    }

    if (parsed.walkaroundLogs.length > 0) {
      const uniqueLogsByEpoch = new Map<string, (typeof parsed.walkaroundLogs)[number]>();
      for (const log of parsed.walkaroundLogs) {
        const tsMs = new Date(log.loggedAt).getTime();
        if (!Number.isFinite(tsMs)) continue;
        uniqueLogsByEpoch.set(`${log.siteCode}::${tsMs}`, log);
      }
      const dedupedLogs = Array.from(uniqueLogsByEpoch.values());
      const logIdByKey = new Map<string, string>();
      const walkaroundChunks = chunkArray(dedupedLogs, 250);

      for (let i = 0; i < walkaroundChunks.length; i++) {
        const chunk = walkaroundChunks[i];
        report(
          'upserting_db',
          `Upsert own_walkaround_logs ${parsed.siteCode} (batch ${i + 1}/${walkaroundChunks.length})...`
        );

        const payload = chunk.map((log) => ({
          batch_id: batchId,
          site_code: log.siteCode,
          period_month: log.periodMonth,
          logged_at: log.loggedAt,
          raw_timestamp: log.rawTimestamp,
          duration_minutes: log.durationMinutes,
          operator_name: log.operatorName,
          shift: log.shift,
          notes: log.notes,
          row_number: log.rowNumber,
        }));

        const upsertedLogs = await withRetry(async () => {
          const { data, error } = await supabase
            .from('own_walkaround_logs')
            .upsert(payload, { onConflict: 'site_code,logged_at' })
            .select('id, site_code, logged_at');
          if (error) {
            throw new Error(
              `[own_walkaround_logs.upsert chunk ${i + 1}/${walkaroundChunks.length}] ${formatSupabaseError(error)}`
            );
          }
          return data ?? [];
        });

        for (const row of upsertedLogs) {
          logIdByKey.set(`${row.site_code}::${new Date(row.logged_at).getTime()}`, row.id);
        }
        upsertedRows += upsertedLogs.length;
      }

      if (parsed.meterReadings.length > 0) {
        const dedupedReadings = new Map<
          string,
          {
            walkaround_log_id: string;
            batch_id: string;
            site_code: string;
            period_month: string;
            logged_at: string;
            eq_code: string;
            device_model: string;
            equipment_category: string;
            parameter_name: string;
            unit: string | null;
            numeric_value: number | null;
            clean_value: number | null;
            is_outlier: boolean;
            outlier_reason: string | null;
            text_value: string | null;
            raw_value: string;
          }
        >();

        for (const r of parsed.meterReadings) {
          const tsMs = new Date(r.loggedAt).getTime();
          if (!Number.isFinite(tsMs)) continue;
          const logId = logIdByKey.get(`${r.siteCode}::${tsMs}`);
          if (!logId) continue;

          dedupedReadings.set(`${r.siteCode}::${tsMs}::${r.eqCode}::${r.parameterName}`, {
            walkaround_log_id: logId,
            batch_id: batchId,
            site_code: r.siteCode,
            period_month: r.periodMonth,
            logged_at: r.loggedAt,
            eq_code: r.eqCode,
            device_model: r.deviceModel,
            equipment_category: r.category,
            parameter_name: r.parameterName,
            unit: r.unit,
            numeric_value: r.numericValue,
            clean_value: r.cleanValue,
            is_outlier: r.isOutlier,
            outlier_reason: r.outlierReason,
            text_value: r.textValue,
            raw_value: r.rawValue,
          });
        }

        let supportsExtendedReadingCols = true;
        const chunks = chunkArray(Array.from(dedupedReadings.values()), 350);
        for (let i = 0; i < chunks.length; i++) {
          report(
            'upserting_db',
            `Upsert own_meter_readings ${parsed.siteCode} (batch ${i + 1}/${chunks.length})...`
          );
          await withRetry(async () => {
            const payload = supportsExtendedReadingCols
              ? chunks[i]
              : chunks[i].map(
                  ({ clean_value: _c, is_outlier: _o, outlier_reason: _r, ...rest }) => rest
                );
            let { error } = await supabase
              .from('own_meter_readings')
              .upsert(payload, { onConflict: 'site_code,logged_at,eq_code,parameter_name' });
            if (error && supportsExtendedReadingCols && isMissingColumnError(error)) {
              supportsExtendedReadingCols = false;
              const fallbackPayload = chunks[i].map(
                ({ clean_value: _c, is_outlier: _o, outlier_reason: _r, ...rest }) => rest
              );
              const retry = await supabase
                .from('own_meter_readings')
                .upsert(fallbackPayload, { onConflict: 'site_code,logged_at,eq_code,parameter_name' });
              error = retry.error;
            }
            if (error) {
              throw new Error(
                `[own_meter_readings.upsert chunk ${i + 1}/${chunks.length}] ${formatSupabaseError(error)}`
              );
            }
          });
          upsertedReadings += chunks[i].length;
        }
      }
    }

    const finalStatus: 'completed' | 'empty' = upsertedRows === 0 ? 'empty' : 'completed';
    const finalizeBase = {
      site_code: parsed.siteCode,
      period_month: parsed.periodMonth,
      period_start: parsed.periodStart,
      period_end: parsed.periodEnd,
      status: finalStatus,
      total_rows: upsertedRows,
      total_readings: upsertedReadings,
      equipment_count: parsed.equipmentBlocks.length,
      equipment_catalog: parsed.equipmentBlocks,
      warnings: parsed.warnings,
      error_message: null,
      processed_at: new Date().toISOString(),
    };
    const { error: finalizeErr } = await supabase
      .from('own_upload_batches')
      .update(
        supportsExtendedBatchCols
          ? { ...finalizeBase, source_file_hash: sourceFileHash, outlier_count: parsed.outlierCount }
          : finalizeBase
      )
      .eq('id', batchId);

    if (finalizeErr) {
      throw new Error(`[own_upload_batches.finalize] ${formatSupabaseError(finalizeErr)}`);
    }

    return { batchId, finalStatus, upsertedRows, upsertedReadings };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    await supabase
      .from('own_upload_batches')
      .update({
        status: 'failed',
        total_rows: upsertedRows,
        total_readings: upsertedReadings,
        error_message: errorMessage,
        processed_at: new Date().toISOString(),
      })
      .eq('id', batchId);
    throw err;
  }
}

export async function uploadAndProcessOwnMuxFile(
  supabase: SupabaseClient,
  file: File,
  options?: {
    overridePeriodMonth?: string;
    onProgress?: (event: UploadProgressEvent) => void;
  }
): Promise<OwnFileProcessResult> {
  const startedAt = performance.now();
  const report = (stage: UploadProgressEvent['stage'], detail: string) => {
    options?.onProgress?.({ fileName: file.name, stage, detail });
  };

  let storagePath = '';
  let parsed: ParsedOwnMuxLogsheet | null = null;

  try {
    report('detecting', 'Mendeteksi periode bulan (YYYY-MM)...');
    const folderMonth = await resolvePeriodMonthForUpload(file, options?.overridePeriodMonth);
    const safeFileName = file.name.replace(/[/\\]/g, '_');
    storagePath = `${folderMonth}/${safeFileName}`;

    report('uploading_storage', `Upload ke ${OWN_MUX_STORAGE_BUCKET}/${storagePath}...`);
    const { error: uploadErr } = await supabase.storage
      .from(OWN_MUX_STORAGE_BUCKET)
      .upload(storagePath, file, {
        upsert: true,
        contentType: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    if (uploadErr) {
      throw new Error(`[storage.upload] (${storagePath}) ${uploadErr.message}`);
    }

    report('downloading_storage', `Membaca file dari Storage (${storagePath})...`);
    const { data: blob, error: dlErr } = await supabase.storage
      .from(OWN_MUX_STORAGE_BUCKET)
      .download(storagePath);
    if (dlErr || !blob) {
      throw new Error(`[storage.download] (${storagePath}) ${dlErr?.message ?? 'File kosong'}`);
    }

    report('parsing', 'Mengekstrak blok TX, MUX, Encoder, IRD, UPS, Genset & PLN...');
    const fileBuffer = await blob.arrayBuffer();
    const sourceFileHash = await computeSha256Hex(fileBuffer);
    parsed = parseOwnMuxLogsheetBuffer(fileBuffer, safeFileName);

    const { batchId, finalStatus, upsertedRows, upsertedReadings } =
      await ingestParsedOwnLogsheetToDb(
        supabase,
        parsed,
        OWN_MUX_STORAGE_BUCKET,
        storagePath,
        safeFileName,
        sourceFileHash,
        report
      );

    report('done', finalStatus === 'empty' ? 'Selesai (0 baris -> empty)' : 'Selesai');
    return {
      fileName: safeFileName,
      storagePath,
      batchId,
      siteCode: parsed.siteCode,
      cityName: parsed.cityName,
      isSfn: parsed.isSfn,
      periodMonth: parsed.periodMonth,
      periodStart: parsed.periodStart,
      periodEnd: parsed.periodEnd,
      status: finalStatus,
      totalRows: upsertedRows,
      totalReadings: upsertedReadings,
      outlierCount: parsed.outlierCount,
      sourceFileHash,
      equipmentBlocks: parsed.equipmentBlocks,
      warnings: parsed.warnings,
      errorMessage: null,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    report('failed', errorMessage);
    const meta = extractMetadataFromFileName(file.name);
    return {
      fileName: file.name,
      storagePath,
      batchId: null,
      siteCode: parsed?.siteCode ?? meta.siteCode ?? 'UNKNOWN',
      cityName: parsed?.cityName ?? '-',
      isSfn: parsed?.isSfn ?? false,
      periodMonth: parsed?.periodMonth ?? meta.periodMonth ?? '-',
      periodStart: parsed?.periodStart ?? meta.periodStart,
      periodEnd: parsed?.periodEnd ?? meta.periodEnd,
      status: 'failed',
      totalRows: 0,
      totalReadings: 0,
      outlierCount: parsed?.outlierCount ?? 0,
      sourceFileHash: null,
      equipmentBlocks: parsed?.equipmentBlocks ?? [],
      warnings: parsed?.warnings ?? [],
      errorMessage,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }
}

export async function reprocessOwnBatchFromStorage(
  supabase: SupabaseClient,
  batchId: string,
  options?: { onProgress?: (event: UploadProgressEvent) => void }
): Promise<OwnFileProcessResult> {
  const startedAt = performance.now();
  const { data: batch, error: fetchErr } = await supabase
    .from('own_upload_batches')
    .select('id, file_name, storage_bucket, storage_path, site_code, period_month')
    .eq('id', batchId)
    .single();

  if (fetchErr || !batch) {
    throw new Error(
      `[reprocess.fetch_batch] ${fetchErr ? formatSupabaseError(fetchErr) : `Batch ${batchId} tidak ditemukan`}`
    );
  }

  const bucket = batch.storage_bucket || OWN_MUX_STORAGE_BUCKET;
  const storagePath = batch.storage_path as string;
  const fileName = batch.file_name as string;
  const report = (stage: UploadProgressEvent['stage'], detail: string) => {
    options?.onProgress?.({ fileName, stage, detail });
  };

  let parsed: ParsedOwnMuxLogsheet | null = null;
  try {
    report('downloading_storage', `Mengunduh ulang dari ${bucket}/${storagePath}...`);
    const { data: blob, error: dlErr } = await supabase.storage.from(bucket).download(storagePath);
    if (dlErr || !blob) {
      throw new Error(`[storage.download] ${dlErr?.message ?? 'File tidak ditemukan'}`);
    }

    report('parsing', `Mem-parse ulang ${fileName}...`);
    const fileBuffer = await blob.arrayBuffer();
    const sourceFileHash = await computeSha256Hex(fileBuffer);
    parsed = parseOwnMuxLogsheetBuffer(fileBuffer, fileName);

    const { finalStatus, upsertedRows, upsertedReadings } = await ingestParsedOwnLogsheetToDb(
      supabase,
      parsed,
      bucket,
      storagePath,
      fileName,
      sourceFileHash,
      report
    );

    report('done', `Re-sync selesai (${finalStatus})`);
    return {
      fileName,
      storagePath,
      batchId,
      siteCode: parsed.siteCode,
      cityName: parsed.cityName,
      isSfn: parsed.isSfn,
      periodMonth: parsed.periodMonth,
      periodStart: parsed.periodStart,
      periodEnd: parsed.periodEnd,
      status: finalStatus,
      totalRows: upsertedRows,
      totalReadings: upsertedReadings,
      outlierCount: parsed.outlierCount,
      sourceFileHash,
      equipmentBlocks: parsed.equipmentBlocks,
      warnings: parsed.warnings,
      errorMessage: null,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    report('failed', errorMessage);
    return {
      fileName,
      storagePath,
      batchId,
      siteCode: parsed?.siteCode ?? (batch.site_code as string),
      cityName: parsed?.cityName ?? '-',
      isSfn: parsed?.isSfn ?? false,
      periodMonth: parsed?.periodMonth ?? (batch.period_month as string),
      periodStart: parsed?.periodStart ?? null,
      periodEnd: parsed?.periodEnd ?? null,
      status: 'failed',
      totalRows: 0,
      totalReadings: 0,
      outlierCount: parsed?.outlierCount ?? 0,
      sourceFileHash: null,
      equipmentBlocks: parsed?.equipmentBlocks ?? [],
      warnings: parsed?.warnings ?? [],
      errorMessage,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }
}

export async function fetchStoredOwnBatchSummaries(
  supabase: SupabaseClient
): Promise<StoredOwnBatchSummary[]> {
  const pageSize = 1000;
  const allRows: StoredOwnBatchSummary[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('v_own_upload_batch_summaries')
      .select('*')
      .order('processed_at', { ascending: false, nullsFirst: false })
      .range(from, from + pageSize - 1);

    if (error) {
      throw new Error(`[v_own_upload_batch_summaries.select] ${formatSupabaseError(error)}`);
    }
    const page = (data ?? []) as StoredOwnBatchSummary[];
    allRows.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }

  return allRows.filter((b) => !isExcludedOwnMuxSite(b.site_code, b.city_name));
}
