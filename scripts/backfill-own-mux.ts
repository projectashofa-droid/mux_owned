import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { reprocessOwnBatchFromStorage } from '../src/lib/ownMuxIngestService.ts';
import { isExcludedOwnMuxSite } from '../src/lib/ownMuxLogsheetParser.ts';

function loadEnv(envPath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return out;
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

/**
 * Utilitas backfill / re-parse idempotent dari bucket `own-mux-logsheets` ke tabel `own_*`.
 * Pemakaian:
 *   - Semua site:        node .backfill-own-mux.mjs
 *   - Filter site-kode:  node .backfill-own-mux.mjs TX-SBY-001 TX-BTM-001
 */
async function main() {
  const env = loadEnv(path.resolve(process.cwd(), '.env'));
  const url = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    console.error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY tidak ditemukan.');
    process.exit(1);
  }

  const filterSites = new Set(process.argv.slice(2).map((s) => s.trim().toUpperCase()).filter(Boolean));
  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: batches, error } = await supabase
    .from('own_upload_batches')
    .select('id, site_code, period_month, file_name, storage_path, status')
    .order('site_code', { ascending: true })
    .order('period_month', { ascending: false });

  if (error) {
    console.error('Gagal mengambil own_upload_batches:', error.message);
    process.exit(1);
  }

  // Deduplikasi per (site_code, period_month) — prioritaskan file non-Converted agar tidak memproses duplikat
  const pickedBySiteMonth = new Map<string, (typeof batches)[number]>();
  for (const b of batches ?? []) {
    if (isExcludedOwnMuxSite(b.site_code)) continue;
    if (filterSites.size > 0 && !filterSites.has(b.site_code.toUpperCase())) continue;

    const key = `${b.site_code}::${b.period_month}`;
    const existing = pickedBySiteMonth.get(key);
    const isConverted = /\(Converted/i.test(b.file_name);
    if (!existing || (/\(Converted/i.test(existing.file_name) && !isConverted)) {
      pickedBySiteMonth.set(key, b);
    }
  }

  const targets = Array.from(pickedBySiteMonth.values());
  console.log(`Target backfill/re-parse idempotent: ${targets.length} batch.`);

  const succeeded: { siteCode: string; periodMonth: string; fileName: string; rows: number; readings: number }[] = [];
  const failed: { siteCode: string; periodMonth: string; fileName: string; storagePath: string; error: string }[] = [];

  for (let i = 0; i < targets.length; i++) {
    const b = targets[i];
    console.log(`[${i + 1}/${targets.length}] Re-parse ${b.site_code} (${b.period_month}) -> ${b.storage_path}`);
    try {
      const res = await reprocessOwnBatchFromStorage(supabase, b.id);
      if (res.status === 'failed') {
        failed.push({
          siteCode: b.site_code,
          periodMonth: b.period_month,
          fileName: b.file_name,
          storagePath: b.storage_path,
          error: res.errorMessage ?? 'Unknown error',
        });
        console.error(`  FAILED: ${res.errorMessage}`);
      } else {
        succeeded.push({
          siteCode: res.siteCode,
          periodMonth: res.periodMonth,
          fileName: res.fileName,
          rows: res.totalRows,
          readings: res.totalReadings,
        });
        console.log(`  OK (${res.status}): rows=${res.totalRows}, readings=${res.totalReadings}, eq=${res.equipmentBlocks.length}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failed.push({
        siteCode: b.site_code,
        periodMonth: b.period_month,
        fileName: b.file_name,
        storagePath: b.storage_path,
        error: msg,
      });
      console.error(`  FAILED: ${msg}`);
    }
  }

  const report = {
    executedAt: new Date().toISOString(),
    totalProcessed: targets.length,
    succeededCount: succeeded.length,
    failedCount: failed.length,
    succeeded,
    failed,
  };
  const reportPath = path.resolve(process.cwd(), 'backfill-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\nSelesai! Sukses: ${succeeded.length}, Gagal: ${failed.length}. Laporan: ${reportPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
