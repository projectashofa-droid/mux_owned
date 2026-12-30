import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Cpu,
  Database,
  Eye,
  FileSpreadsheet,
  Filter,
  FolderOpen,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  createSupabaseClient,
  DEFAULT_SUPABASE_URL,
  getSupabaseConfig,
  OWN_MUX_STORAGE_BUCKET,
} from './lib/supabase';
import {
  fetchStoredOwnBatchSummaries,
  reprocessOwnBatchFromStorage,
  uploadAndProcessOwnMuxFile,
  type OwnFileProcessResult,
  type StoredOwnBatchSummary,
  type UploadProgressEvent,
} from './lib/ownMuxIngestService';
import {
  extractMetadataFromFileName,
  parseOwnMuxLogsheetBuffer,
  type OwnEquipmentBlock,
} from './lib/ownMuxLogsheetParser';
import OwnMuxDashboard from './components/OwnMuxDashboard';

type ActiveTab = 'upload' | 'dashboard';

function StatusBadge({ status }: { status: 'completed' | 'empty' | 'failed' | 'processing' }) {
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Completed
      </span>
    );
  }
  if (status === 'empty') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300 ring-1 ring-amber-500/30">
        <AlertTriangle className="h-3.5 w-3.5" />
        Empty
      </span>
    );
  }
  if (status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-300 ring-1 ring-sky-500/30">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Processing
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300 ring-1 ring-rose-500/30">
      <XCircle className="h-3.5 w-3.5" />
      Failed
    </span>
  );
}

export default function App() {
  const initialConfig = useMemo(() => getSupabaseConfig(), []);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const supabaseUrl = initialConfig.url || DEFAULT_SUPABASE_URL;
  const supabaseAnonKey = initialConfig.anonKey;

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [overrideMonth, setOverrideMonth] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [activeProgress, setActiveProgress] = useState<UploadProgressEvent | null>(null);
  const [sessionResults, setSessionResults] = useState<OwnFileProcessResult[]>([]);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [lastRunMode, setLastRunMode] = useState<'supabase' | 'preview' | 'resync' | null>(null);

  const [storedBatches, setStoredBatches] = useState<StoredOwnBatchSummary[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [resyncingBatchId, setResyncingBatchId] = useState<string | null>(null);
  const [isBulkResyncing, setIsBulkResyncing] = useState(false);
  const [filterMonth, setFilterMonth] = useState('ALL');
  const [filterCity, setFilterCity] = useState('ALL');

  const isConfigured = Boolean(supabaseUrl.trim() && supabaseAnonKey.trim());

  const loadHistory = useCallback(async () => {
    if (!supabaseUrl.trim() || !supabaseAnonKey.trim()) return;
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const client = createSupabaseClient({ url: supabaseUrl, anonKey: supabaseAnonKey });
      setStoredBatches(await fetchStoredOwnBatchSummaries(client));
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoadingHistory(false);
    }
  }, [supabaseUrl, supabaseAnonKey]);

  useEffect(() => {
    if (isConfigured) void loadHistory();
  }, [isConfigured, loadHistory]);

  const addFiles = (incoming: FileList | File[]) => {
    // Abaikan otomatis file duplikat "(Converted - ...)" atau "(Copy)" jika dipilih massal
    const valid = Array.from(incoming).filter((f) => /\.(xlsx|xls)$/i.test(f.name));
    if (!valid.length) return;
    setSelectedFiles((prev) => {
      const existing = new Set(prev.map((p) => p.name));
      return [...prev, ...valid.filter((f) => !existing.has(f.name))];
    });
  };

  const handleUploadAndProcess = async () => {
    if (!selectedFiles.length || !isConfigured) return;
    setIsProcessing(true);
    setLastRunMode('supabase');
    setSessionResults([]);
    const client = createSupabaseClient({ url: supabaseUrl, anonKey: supabaseAnonKey });
    const results: OwnFileProcessResult[] = [];
    for (const file of selectedFiles) {
      const res = await uploadAndProcessOwnMuxFile(client, file, {
        overridePeriodMonth: overrideMonth || undefined,
        onProgress: setActiveProgress,
      });
      results.push(res);
      setSessionResults([...results]);
    }
    setActiveProgress(null);
    setIsProcessing(false);
    void loadHistory();
  };

  const handleLocalPreview = async () => {
    if (!selectedFiles.length) return;
    setIsProcessing(true);
    setLastRunMode('preview');
    setSessionResults([]);
    const results: OwnFileProcessResult[] = [];
    for (const file of selectedFiles) {
      const t0 = performance.now();
      setActiveProgress({ fileName: file.name, stage: 'parsing', detail: 'Preview parse lokal...' });
      try {
        const parsed = parseOwnMuxLogsheetBuffer(await file.arrayBuffer(), file.name);
        results.push({
          fileName: file.name,
          storagePath: `${overrideMonth || parsed.periodMonth}/${file.name}`,
          batchId: null,
          siteCode: parsed.siteCode,
          cityName: parsed.cityName,
          isSfn: parsed.isSfn,
          periodMonth: parsed.periodMonth,
          periodStart: parsed.periodStart,
          periodEnd: parsed.periodEnd,
          status: parsed.status,
          totalRows: parsed.totalRows,
          totalReadings: parsed.totalReadings,
          outlierCount: parsed.outlierCount,
          sourceFileHash: null,
          equipmentBlocks: parsed.equipmentBlocks,
          warnings: parsed.warnings,
          errorMessage: null,
          durationMs: Math.round(performance.now() - t0),
        });
      } catch (err) {
        results.push({
          fileName: file.name,
          storagePath: '-',
          batchId: null,
          siteCode: extractMetadataFromFileName(file.name).siteCode ?? 'UNKNOWN',
          cityName: '-',
          isSfn: false,
          periodMonth: '-',
          periodStart: null,
          periodEnd: null,
          status: 'failed',
          totalRows: 0,
          totalReadings: 0,
          outlierCount: 0,
          sourceFileHash: null,
          equipmentBlocks: [],
          warnings: [],
          errorMessage: err instanceof Error ? err.message : String(err),
          durationMs: Math.round(performance.now() - t0),
        });
      }
      setSessionResults([...results]);
    }
    setActiveProgress(null);
    setIsProcessing(false);
  };

  const handleResyncSingle = async (batchId: string) => {
    if (!isConfigured || isProcessing || isBulkResyncing) return;
    setResyncingBatchId(batchId);
    setLastRunMode('resync');
    try {
      const client = createSupabaseClient({ url: supabaseUrl, anonKey: supabaseAnonKey });
      const res = await reprocessOwnBatchFromStorage(client, batchId, { onProgress: setActiveProgress });
      setSessionResults((p) => [res, ...p.filter((x) => x.batchId !== batchId)]);
      await loadHistory();
    } finally {
      setResyncingBatchId(null);
      setActiveProgress(null);
    }
  };

  const failedBatches = useMemo(
    () => storedBatches.filter((b) => b.status === 'failed' || b.status === 'processing'),
    [storedBatches]
  );

  const handleResyncAllFailed = async () => {
    if (!isConfigured || !failedBatches.length) return;
    setIsBulkResyncing(true);
    setLastRunMode('resync');
    setSessionResults([]);
    const client = createSupabaseClient({ url: supabaseUrl, anonKey: supabaseAnonKey });
    const out: OwnFileProcessResult[] = [];
    for (const b of failedBatches) {
      setResyncingBatchId(b.id);
      const res = await reprocessOwnBatchFromStorage(client, b.id, { onProgress: setActiveProgress });
      out.push(res);
      setSessionResults([...out]);
    }
    setResyncingBatchId(null);
    setActiveProgress(null);
    setIsBulkResyncing(false);
    await loadHistory();
  };

  const availableMonths = useMemo(
    () => Array.from(new Set(storedBatches.map((b) => b.period_month))).sort().reverse(),
    [storedBatches]
  );
  const availableCities = useMemo(
    () => Array.from(new Set(storedBatches.map((b) => b.city_name))).sort(),
    [storedBatches]
  );
  const filteredBatches = useMemo(
    () =>
      storedBatches.filter(
        (b) =>
          (filterMonth === 'ALL' || b.period_month === filterMonth) &&
          (filterCity === 'ALL' || b.city_name === filterCity)
      ),
    [storedBatches, filterMonth, filterCity]
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/20 text-teal-400 ring-1 ring-teal-500/30">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">
                Analisa Mux Sendiri (Own TX)
              </h1>
              <p className="text-xs text-slate-400">
                TX, MUX, Encoder, IRD, UPS, Genset &amp; PLN &bull; Bucket{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 text-teal-300">
                  {OWN_MUX_STORAGE_BUCKET}
                </code>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <nav className="flex items-center rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === 'dashboard' ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Dashboard Analisa Own TX
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('upload')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === 'upload' ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <CloudUpload className="h-3.5 w-3.5" />
                Upload &amp; Riwayat Batch
              </button>
            </nav>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {activeTab === 'dashboard' ? (
          <OwnMuxDashboard
            supabaseUrl={supabaseUrl}
            supabaseAnonKey={supabaseAnonKey}
            isConfigured={isConfigured}
          />
        ) : (
          <>
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Upload Manual Logsheet Mux Sendiri (.xlsx)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Mendukung seluruh 7 kategori perangkat: <strong>TX</strong>, <strong>MUX</strong>,{' '}
                    <strong>Encoder</strong>, <strong>IRD</strong>, <strong>UPS</strong>,{' '}
                    <strong>Genset</strong>, dan <strong>PLN</strong>.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400">Override Bulan:</span>
                  <input
                    type="month"
                    value={overrideMonth}
                    onChange={(e) => setOverrideMonth(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  addFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition ${
                  isDragging
                    ? 'border-teal-400 bg-teal-500/10'
                    : 'border-slate-700 bg-slate-950/60 hover:border-teal-500/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <CloudUpload className="mx-auto h-10 w-10 text-teal-400" />
                <p className="mt-3 text-sm font-medium text-slate-200">
                  Seret &amp; lepas file Excel Mux Sendiri di sini, atau klik untuk memilih
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Contoh: <code>logsheet_TX-JKT-001_2026-11-01_2026-11-16.xlsx</code>,{' '}
                  <code>TX-AMB-001</code>, <code>TX-BDG-001</code>, <code>TX-BJM-001</code>
                </p>
              </div>

              {selectedFiles.length > 0 && (
                <div className="mt-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">Antrean ({selectedFiles.length} file)</span>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setSelectedFiles([])}
                      className="text-rose-400 hover:text-rose-300"
                    >
                      Kosongkan
                    </button>
                  </div>
                  <div className="max-h-48 divide-y divide-slate-800 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/70">
                    {selectedFiles.map((f) => (
                      <div key={f.name} className="flex items-center justify-between px-4 py-2 text-xs">
                        <div className="flex items-center gap-2 truncate">
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-teal-400" />
                          <span className="truncate text-slate-200">{f.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedFiles((p) => p.filter((x) => x.name !== f.name))}
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap justify-end gap-3">
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={handleLocalPreview}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      <Eye className="h-4 w-4" />
                      Preview Parse Lokal
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={handleUploadAndProcess}
                      className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                    >
                      {isProcessing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
                      Upload &amp; Upsert ({selectedFiles.length})
                    </button>
                  </div>
                </div>
              )}

              {activeProgress && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-2.5 text-xs text-teal-200">
                  <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
                  <strong>{activeProgress.fileName}</strong> — {activeProgress.detail}
                </div>
              )}
            </section>

            {sessionResults.length > 0 && (
              <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
                <h2 className="text-base font-semibold text-white">
                  Ringkasan Hasil ({lastRunMode}) — {sessionResults.length} File
                </h2>
                {sessionResults.map((res, idx) => {
                  const key = `${res.fileName}-${idx}`;
                  const open = Boolean(expandedCards[key]);
                  return (
                    <div key={key} className="rounded-xl border border-slate-800 bg-slate-950/80">
                      <div
                        onClick={() => setExpandedCards((p) => ({ ...p, [key]: !p[key] }))}
                        className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-teal-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-teal-300">
                              {res.siteCode}
                            </span>
                            <span className="text-sm font-semibold text-white">{res.cityName}</span>
                            {res.isSfn && (
                              <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                                SFN
                              </span>
                            )}
                            <StatusBadge status={res.status} />
                          </div>
                          <p className="text-xs text-slate-400">
                            <FolderOpen className="mr-1 inline h-3.5 w-3.5" />
                            <code>{res.storagePath}</code> &bull; {res.durationMs} ms
                          </p>
                        </div>
                        <div className="flex items-center gap-4 text-xs">
                          <span>{res.equipmentBlocks.length} EQ</span>
                          <span className="text-teal-300">{res.totalRows} rows</span>
                          <span className="text-sky-300">{res.totalReadings.toLocaleString('id-ID')} readings</span>
                          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </div>
                      </div>
                      {open && (
                        <div className="space-y-2 border-t border-slate-800 p-4 text-xs">
                          {res.errorMessage && (
                            <div className="rounded bg-rose-500/10 p-2.5 text-rose-200">{res.errorMessage}</div>
                          )}
                          <p className="flex items-center gap-1.5 font-semibold text-slate-300">
                            <Cpu className="h-3.5 w-3.5 text-teal-400" />
                            Blok Perangkat ({res.equipmentBlocks.length})
                          </p>
                          <div className="grid gap-2 md:grid-cols-2">
                            {res.equipmentBlocks.map((eq: OwnEquipmentBlock) => (
                              <div key={eq.eqCode} className="rounded-lg border border-slate-800 bg-slate-900 p-2.5">
                                <div className="flex items-center gap-2">
                                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-teal-300">
                                    {eq.category}
                                  </span>
                                  <span className="font-mono font-semibold text-white">{eq.eqCode}</span>
                                  <span className="text-slate-400">· {eq.deviceModel}</span>
                                </div>
                                <p className="mt-1 text-[11px] text-slate-400">
                                  {eq.parameters.length} parameter: {eq.parameters.slice(0, 6).join(', ')}
                                  {eq.parameters.length > 6 ? '...' : ''}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                  <Database className="h-4 w-4 text-teal-400" />
                  Riwayat Batch Mux Sendiri ({storedBatches.length})
                </h2>
                <div className="flex gap-2">
                  {failedBatches.length > 0 && (
                    <button
                      type="button"
                      disabled={isBulkResyncing}
                      onClick={() => void handleResyncAllFailed()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-500/40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Re-sync Failed ({failedBatches.length})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isLoadingHistory}
                    onClick={() => void loadHistory()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
              </div>

              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                <Filter className="h-3.5 w-3.5 text-slate-400" />
                <select value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200">
                  <option value="ALL">Semua Bulan ({availableMonths.length})</option>
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <select value={filterCity} onChange={(e) => setFilterCity(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200">
                  <option value="ALL">Semua Kota ({availableCities.length})</option>
                  {availableCities.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {historyError && (
                <div className="mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {historyError}
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                  <thead className="bg-slate-950/80 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Site</th>
                      <th className="px-4 py-2.5">Kota</th>
                      <th className="px-4 py-2.5">Bulan</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">EQ</th>
                      <th className="px-4 py-2.5 text-right">Rows</th>
                      <th className="px-4 py-2.5 text-right">Readings</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 bg-slate-950/40">
                    {filteredBatches.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                          Belum ada batch tersimpan di <code>own_upload_batches</code>.
                        </td>
                      </tr>
                    ) : (
                      filteredBatches.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-900/60">
                          <td className="px-4 py-2.5 font-mono font-semibold text-teal-300">
                            {b.site_code}
                            {b.is_sfn && <span className="ml-1 rounded bg-purple-500/20 px-1 text-[10px] text-purple-300">SFN</span>}
                          </td>
                          <td className="px-4 py-2.5 text-slate-200">{b.city_name}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">{b.period_month}</td>
                          <td className="px-4 py-2.5"><StatusBadge status={b.status} /></td>
                          <td className="px-4 py-2.5 text-right">{b.equipment_count}</td>
                          <td className="px-4 py-2.5 text-right text-teal-300">{b.total_rows}</td>
                          <td className="px-4 py-2.5 text-right text-sky-300">{b.total_readings.toLocaleString('id-ID')}</td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              disabled={resyncingBatchId === b.id || isBulkResyncing}
                              onClick={() => void handleResyncSingle(b.id)}
                              className="inline-flex items-center gap-1 rounded border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-[11px] text-teal-200 hover:bg-teal-500/20 disabled:opacity-40"
                            >
                              {resyncingBatchId === b.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                              Re-sync
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
