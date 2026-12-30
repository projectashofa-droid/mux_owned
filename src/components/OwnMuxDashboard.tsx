import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  Download,
  Filter,
  Flame,
  Fuel,
  Gauge,
  Loader2,
  Presentation,
  Radio,
  RefreshCw,
  ShieldAlert,
  ThermometerSnowflake,
  TrendingUp,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { createSupabaseClient } from '../lib/supabase';
import {
  computeOwnMuxAnalytics,
  fetchOwnAnalyticsMetadata,
  fetchOwnBatchFreshness,
  fetchOwnMeterReadingsPaginated,
  fetchOwnWalkaroundCountsPaginated,
  formatWibDateTime,
  getPreviousMonth,
  type OwnCategoryFilter,
  type OwnFreshnessMetadata,
  type OwnTxSiteRecord,
  type RawOwnMeterReading,
} from '../lib/ownMuxAnalyticsService';
import { exportOwnMuxToPdf, exportOwnMuxToPptx } from '../lib/ownMuxReportExporter';

interface Props {
  supabaseUrl: string;
  supabaseAnonKey: string;
  isConfigured: boolean;
}

const CATEGORY_OPTIONS: { value: OwnCategoryFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua Kategori (7)' },
  { value: 'TX', label: 'TX (Transmitter)' },
  { value: 'MUX', label: 'MUX (Multiplexer)' },
  { value: 'ENCODER', label: 'Encoder' },
  { value: 'IRD', label: 'IRD / Receiver' },
  { value: 'UPS', label: 'UPS' },
  { value: 'GENSET', label: 'Genset' },
  { value: 'PLN', label: 'PLN (kWh)' },
];

export default function OwnMuxDashboard({
  supabaseUrl,
  supabaseAnonKey,
  isConfigured,
}: Props) {
  const [sites, setSites] = useState<OwnTxSiteRecord[]>([]);
  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedCity, setSelectedCity] = useState('ALL');
  const [selectedSite, setSelectedSite] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState<OwnCategoryFilter>('ALL');
  const [selectedEquipment, setSelectedEquipment] = useState('ALL');
  const [includeOutliers, setIncludeOutliers] = useState<boolean>(false);
  const [showOutlierTable, setShowOutlierTable] = useState<boolean>(false);
  const [freshness, setFreshness] = useState<OwnFreshnessMetadata | null>(null);

  const [readings, setReadings] = useState<RawOwnMeterReading[]>([]);
  const [walkaroundCounts, setWalkaroundCounts] = useState<Map<string, number>>(new Map());
  const [prevReadings, setPrevReadings] = useState<RawOwnMeterReading[]>([]);
  const [prevWalkaroundCounts, setPrevWalkaroundCounts] = useState<Map<string, number>>(new Map());

  const [isLoading, setIsLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExportingPptx, setIsExportingPptx] = useState(false);
  const [anomalyFilter, setAnomalyFilter] = useState('ALL');
  const [anomalyPage, setAnomalyPage] = useState(1);
  const requestIdRef = useRef(0);
  const PAGE_SIZE = 20;

  const loadMeta = useCallback(async () => {
    if (!isConfigured) return;
    setErrorMsg(null);
    try {
      const client = createSupabaseClient({ url: supabaseUrl, anonKey: supabaseAnonKey });
      const meta = await fetchOwnAnalyticsMetadata(client);
      setSites(meta.sites);
      setMonths(meta.months);
      setSelectedMonth((p) => (p && meta.months.includes(p) ? p : (meta.months[0] ?? '')));
      // Default pilih site pertama agar dashboard langsung cepat & otomatis siap Export PPTX 10-slide
      setSelectedSite((prev) =>
        prev !== 'ALL' && meta.sites.some((s) => s.site_code === prev)
          ? prev
          : (meta.sites[0]?.site_code ?? 'ALL')
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [isConfigured, supabaseUrl, supabaseAnonKey]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const availableCities = useMemo(
    () => Array.from(new Set(sites.map((s) => s.city_name))).sort(),
    [sites]
  );

  const availableSites = useMemo(() => {
    const filtered = selectedCity === 'ALL' ? sites : sites.filter((s) => s.city_name === selectedCity);
    return filtered.sort((a, b) => a.site_code.localeCompare(b.site_code));
  }, [sites, selectedCity]);

  const targetSiteCodes = useMemo(() => {
    if (selectedSite !== 'ALL') return [selectedSite];
    if (selectedCity !== 'ALL') return availableSites.map((s) => s.site_code);
    return sites.map((s) => s.site_code);
  }, [selectedSite, selectedCity, availableSites, sites]);

  const loadData = useCallback(async () => {
    if (!isConfigured || !selectedMonth || targetSiteCodes.length === 0) return;
    const reqId = ++requestIdRef.current;
    setIsLoading(true);
    setErrorMsg(null);
    setLoadingMsg(`Memuat own_meter_readings ${selectedMonth}...`);
    try {
      const client = createSupabaseClient({ url: supabaseUrl, anonKey: supabaseAnonKey });
      const prevMonth = getPreviousMonth(selectedMonth);
      const hasPrev = Boolean(prevMonth && months.includes(prevMonth));

      const [curR, curW, curFresh] = await Promise.all([
        fetchOwnMeterReadingsPaginated(client, {
          periodMonth: selectedMonth,
          siteCodes: targetSiteCodes,
          category: selectedCategory,
          onProgress: (n, siteInfo) => {
            if (reqId !== requestIdRef.current) return;
            setLoadingMsg(
              `Memuat ${selectedMonth}${siteInfo ? ` · ${siteInfo}` : ''}... ${n.toLocaleString('id-ID')} readings`
            );
          },
        }),
        fetchOwnWalkaroundCountsPaginated(client, {
          periodMonth: selectedMonth,
          siteCodes: targetSiteCodes,
        }),
        fetchOwnBatchFreshness(client, {
          periodMonth: selectedMonth,
          siteCodes: targetSiteCodes,
        }),
      ]);
      if (reqId !== requestIdRef.current) return;
      setReadings(curR);
      setWalkaroundCounts(curW);
      setFreshness(curFresh);

      if (hasPrev && prevMonth) {
        setLoadingMsg(`Memuat pembanding ${prevMonth}...`);
        const [pR, pW] = await Promise.all([
          fetchOwnMeterReadingsPaginated(client, {
            periodMonth: prevMonth,
            siteCodes: targetSiteCodes,
            category: selectedCategory,
          }),
          fetchOwnWalkaroundCountsPaginated(client, {
            periodMonth: prevMonth,
            siteCodes: targetSiteCodes,
          }),
        ]);
        if (reqId !== requestIdRef.current) return;
        setPrevReadings(pR);
        setPrevWalkaroundCounts(pW);
      } else {
        setPrevReadings([]);
        setPrevWalkaroundCounts(new Map());
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      if (reqId === requestIdRef.current) {
        setIsLoading(false);
        setLoadingMsg('');
      }
    }
  }, [isConfigured, selectedMonth, supabaseUrl, supabaseAnonKey, targetSiteCodes, selectedCategory, months]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    setAnomalyPage(1);
  }, [selectedMonth, selectedCity, selectedSite, selectedCategory, selectedEquipment, anomalyFilter]);

  const prevMonth = useMemo(() => (selectedMonth ? getPreviousMonth(selectedMonth) : null), [selectedMonth]);

  const analytics = useMemo(
    () =>
      computeOwnMuxAnalytics({
        periodMonth: selectedMonth || '-',
        previousMonth: prevMonth,
        sites,
        readings,
        walkaroundCountBySite: walkaroundCounts,
        previousReadings: prevReadings,
        previousWalkaroundCountBySite: prevWalkaroundCounts,
        categoryFilter: selectedCategory,
        equipmentKeyFilter: selectedEquipment,
        includeOutliers,
      }),
    [
      selectedMonth,
      prevMonth,
      sites,
      readings,
      walkaroundCounts,
      prevReadings,
      prevWalkaroundCounts,
      selectedCategory,
      selectedEquipment,
      includeOutliers,
    ]
  );

  const effectiveFreshness = useMemo<OwnFreshnessMetadata | null>(() => {
    if (!freshness) return null;
    return {
      ...freshness,
      outlierCount: Math.max(freshness.outlierCount, analytics.kpi.outlierCount),
    };
  }, [freshness, analytics.kpi.outlierCount]);

  const filteredAnomalies = useMemo(
    () => (anomalyFilter === 'ALL' ? analytics.anomalies : analytics.anomalies.filter((a) => a.anomalyType === anomalyFilter)),
    [analytics.anomalies, anomalyFilter]
  );
  const totalPages = Math.max(1, Math.ceil(filteredAnomalies.length / PAGE_SIZE));
  const pagedAnomalies = useMemo(
    () => filteredAnomalies.slice((anomalyPage - 1) * PAGE_SIZE, anomalyPage * PAGE_SIZE),
    [filteredAnomalies, anomalyPage]
  );

  const eqLabel =
    selectedEquipment === 'ALL'
      ? 'Semua Perangkat'
      : (analytics.equipmentOptions.find((e) => e.key === selectedEquipment)?.label ?? selectedEquipment);

  if (!isConfigured) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-400" />
        <p className="mt-3 text-sm font-semibold text-white">Konfigurasi Supabase Diperlukan</p>
      </div>
    );
  }

  const { kpi } = analytics;

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <TrendingUp className="h-4 w-4 text-teal-400" />
              Dashboard Analisa Mux Sendiri (Own TX) Multi-Bulan
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              7 Kategori Perangkat (TX, MUX, Encoder, IRD, UPS, Genset, PLN) &bull; Dimuat:{' '}
              <span className="font-semibold text-teal-300">
                {analytics.totalReadingsLoaded.toLocaleString('id-ID')}
              </span>{' '}
              readings
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 transition hover:border-amber-500/40"
              title="Secara default KPI & grafik memakai clean_value (tanpa outlier). Aktifkan untuk audit nilai mentah."
            >
              <input
                type="checkbox"
                checked={includeOutliers}
                onChange={(e) => setIncludeOutliers(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500"
              />
              <span>Include Outlier</span>
              {analytics.outliers.length > 0 && (
                <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  {analytics.outliers.length}
                </span>
              )}
            </label>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              disabled={isLoading || !selectedMonth}
              onClick={() =>
                exportOwnMuxToPdf(analytics, {
                  periodMonth: selectedMonth,
                  cityName: selectedCity === 'ALL' ? 'Semua Kota' : selectedCity,
                  siteCode: selectedSite,
                  category: selectedCategory,
                  equipmentLabel: eqLabel,
                  freshness: effectiveFreshness,
                  includeOutliers,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export PDF
            </button>
            <button
              type="button"
              disabled={isLoading || isExportingPptx || !selectedMonth}
              onClick={async () => {
                setIsExportingPptx(true);
                try {
                  await exportOwnMuxToPptx(analytics, {
                    periodMonth: selectedMonth,
                    cityName: selectedCity === 'ALL' ? 'Semua Kota' : selectedCity,
                    siteCode: selectedSite,
                    category: selectedCategory,
                    equipmentLabel: eqLabel,
                    freshness: effectiveFreshness,
                    includeOutliers,
                  });
                } finally {
                  setIsExportingPptx(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
            >
              {isExportingPptx ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Presentation className="h-3.5 w-3.5" />}
              Export PPTX
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            {months.length === 0 && <option value="">Belum ada bulan</option>}
            {months.map((m) => (
              <option key={m} value={m}>
                Bulan: {m}
              </option>
            ))}
          </select>

          <select
            value={selectedCity}
            onChange={(e) => {
              setSelectedCity(e.target.value);
              setSelectedSite('ALL');
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            <option value="ALL">Semua Kota ({availableCities.length})</option>
            {availableCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={selectedSite}
            onChange={(e) => setSelectedSite(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            <option value="ALL">Semua TX Site ({availableSites.length})</option>
            {availableSites.map((s) => (
              <option key={s.site_code} value={s.site_code}>
                {s.site_code} — {s.city_name}
                {s.is_sfn ? ' (SFN)' : ''}
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value as OwnCategoryFilter);
              setSelectedEquipment('ALL');
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={selectedEquipment}
            onChange={(e) => setSelectedEquipment(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            <option value="ALL">Semua Perangkat ({analytics.equipmentOptions.length})</option>
            {analytics.equipmentOptions.map((eq) => (
              <option key={eq.key} value={eq.key}>
                [{eq.category}] {eq.label}
              </option>
            ))}
          </select>
        </div>

        {isLoading && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-2 text-xs text-teal-200">
            <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
            <span>{loadingMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Freshness & Source Metadata Strip */}
        {effectiveFreshness && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2 text-[11px] text-slate-400">
            <span>
              Last Uploaded:{' '}
              <strong className="text-slate-200">
                {effectiveFreshness.lastUploadedAt
                  ? `${formatWibDateTime(effectiveFreshness.lastUploadedAt)} WIB`
                  : '-'}
              </strong>
            </span>
            <span>&bull;</span>
            <span className="truncate">
              Source:{' '}
              <strong className="font-mono text-slate-200">
                {effectiveFreshness.sourceFilename ?? '-'}
              </strong>
            </span>
            <span>&bull;</span>
            <span>
              Rows:{' '}
              <strong className="text-teal-300">
                {effectiveFreshness.rowCount.toLocaleString('id-ID')}
              </strong>
            </span>
            <span>&bull;</span>
            <span>
              Outliers:{' '}
              <strong
                className={
                  analytics.outliers.length > 0 ? 'text-amber-300' : 'text-emerald-300'
                }
              >
                {analytics.outliers.length.toLocaleString('id-ID')}
              </strong>{' '}
              ({includeOutliers ? 'termasuk di KPI' : 'dikecualikan dari KPI'})
            </span>
          </div>
        )}
      </section>

      {/* Outlier & Sanity Guard Banner */}
      {analytics.outliers.length > 0 && (
        <section className="rounded-2xl border border-amber-500/35 bg-amber-500/5 p-4 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="text-xs">
                <p className="font-semibold text-amber-200">
                  Outlier &amp; Sanity Guard: {analytics.outliers.length.toLocaleString('id-ID')}{' '}
                  pembacaan di luar rentang wajar terdeteksi (mis. C/N di luar 0–45 dB)
                </p>
                <p className="mt-0.5 text-[11px] text-amber-300/80">
                  {includeOutliers
                    ? 'Mode Audit aktif: nilai outlier sedang disertakan dalam rata-rata KPI & grafik tren.'
                    : 'KPI rata-rata, median, min/max, dan grafik tren menggunakan clean_value (outlier dikecualikan otomatis).'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowOutlierTable((v) => !v)}
              className="rounded-lg border border-amber-500/30 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
            >
              {showOutlierTable ? 'Sembunyikan Daftar Outlier' : 'Lihat Daftar Outlier'}
            </button>
          </div>

          {showOutlierTable && (
            <div className="mt-3 overflow-x-auto rounded-xl border border-amber-500/20">
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="bg-slate-950/90 text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Waktu (WIB)</th>
                    <th className="px-3 py-2 font-medium">Site</th>
                    <th className="px-3 py-2 font-medium">Perangkat</th>
                    <th className="px-3 py-2 font-medium">Parameter</th>
                    <th className="px-3 py-2 font-medium">Nilai Asli</th>
                    <th className="px-3 py-2 font-medium">Alasan Sanity Guard</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 bg-slate-950/60">
                  {analytics.outliers.slice(0, 50).map((o) => (
                    <tr key={o.id} className="hover:bg-slate-900/60">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-300">
                        {o.wibTime}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className="font-mono font-semibold text-teal-300">{o.siteCode}</span>
                        <span className="ml-1.5 text-slate-400">{o.cityName}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-300">
                        <span className="font-mono text-slate-200">{o.eqCode}</span>
                        {o.deviceModel && (
                          <span className="ml-1 text-[11px] text-slate-400">· {o.deviceModel}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-300">
                        {o.parameterName}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-amber-300">
                        {o.rawValue}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-400">{o.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {analytics.outliers.length > 50 && (
                <p className="bg-slate-950/80 px-3 py-1.5 text-[11px] text-slate-400">
                  Menampilkan 50 outlier terbaru dari {analytics.outliers.length.toLocaleString('id-ID')} total outlier.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* KPI Cards */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <p className="text-[11px] text-slate-400">Walkaround</p>
          <p className="mt-1 text-xl font-bold text-white">{kpi.walkaroundLogs.toLocaleString('id-ID')}</p>
        </div>
        <div className="rounded-xl border border-teal-500/25 bg-teal-500/5 p-3.5">
          <p className="text-[11px] text-teal-300">TX Fwd Avg</p>
          <p className="mt-1 text-xl font-bold text-teal-200">
            {kpi.txForwardPowerAvg !== null
              ? kpi.txForwardPowerAvg >= 1000
                ? `${(kpi.txForwardPowerAvg / 1000).toFixed(2)} kW`
                : `${kpi.txForwardPowerAvg} W`
              : '-'}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-400">
            Med: {kpi.txForwardPowerMedian !== null ? kpi.txForwardPowerMedian : '-'} &bull;{' '}
            {kpi.txForwardPowerMin !== null ? kpi.txForwardPowerMin : '-'}–
            {kpi.txForwardPowerMax !== null ? kpi.txForwardPowerMax : '-'}
          </p>
        </div>
        <div className="rounded-xl border border-orange-500/25 bg-orange-500/5 p-3.5">
          <p className="text-[11px] text-orange-300">TX Max Temp</p>
          <p className="mt-1 text-xl font-bold text-orange-200">
            {kpi.txMaxTemp !== null ? `${kpi.txMaxTemp}°C` : '-'}
          </p>
        </div>
        <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3.5">
          <p className="text-[11px] text-sky-300">IRD C/N Avg</p>
          <p className="mt-1 text-xl font-bold text-sky-200">
            {kpi.cnAvg !== null ? `${kpi.cnAvg} dB` : '-'}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-400">
            Med: {kpi.cnMedian !== null ? kpi.cnMedian : '-'} &bull;{' '}
            {kpi.cnMin !== null ? kpi.cnMin : '-'}–{kpi.cnMax !== null ? kpi.cnMax : '-'}
          </p>
        </div>
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3.5">
          <p className="text-[11px] text-indigo-300">IRD SQ Avg</p>
          <p className="mt-1 text-xl font-bold text-indigo-200">
            {kpi.signalQualityAvg !== null ? `${kpi.signalQualityAvg}%` : '-'}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-400">
            Med: {kpi.signalQualityMedian !== null ? `${kpi.signalQualityMedian}%` : '-'} &bull;{' '}
            {kpi.signalQualityMin !== null ? `${kpi.signalQualityMin}` : '-'}–
            {kpi.signalQualityMax !== null ? `${kpi.signalQualityMax}%` : '-'}
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5">
          <p className="text-[11px] text-amber-300">Unlock (=1)</p>
          <p className="mt-1 text-xl font-bold text-amber-300">{kpi.totalUnlock}</p>
        </div>
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5">
          <p className="text-[11px] text-rose-300">Enc Alarm / NOK</p>
          <p className="mt-1 text-xl font-bold text-rose-300">
            {kpi.totalEncoderAlarm} / {kpi.totalVideoAudioNok}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
          <p className="text-[11px] text-emerald-300">Genset Min BBM</p>
          <p className="mt-1 text-xl font-bold text-emerald-200">
            {kpi.gensetMinBbm !== null ? `${kpi.gensetMinBbm} L` : '-'}
          </p>
        </div>
      </section>

      {/* Charts */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Flame className="h-4 w-4 text-teal-400" />
            Tren Transmitter (Forward Power W &amp; Max Temp °C)
          </h3>
          {analytics.txTrend.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-slate-500">
              Tidak ada data Transmitter pada filter ini.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={analytics.txTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="tsLabel" stroke="#64748b" tick={{ fontSize: 10 }} />
                  <YAxis yAxisId="left" stroke="#14b8a6" tick={{ fontSize: 10 }} />
                  <YAxis yAxisId="right" orientation="right" stroke="#fb923c" tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line yAxisId="left" type="monotone" dataKey="forwardPower" name="Forward Power (W)" stroke="#14b8a6" strokeWidth={2} dot={false} connectNulls />
                  <Line yAxisId="right" type="monotone" dataKey="maxTemp" name="Max Temp (°C)" stroke="#fb923c" strokeWidth={2} dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Radio className="h-4 w-4 text-sky-400" />
            Tren IRD (C/N dB, Signal Quality %, Signal Strength %)
          </h3>
          {analytics.irdTrend.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-slate-500">
              Tidak ada data IRD pada filter ini.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={analytics.irdTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="tsLabel" stroke="#64748b" tick={{ fontSize: 10 }} />
                  <YAxis stroke="#64748b" tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line type="monotone" dataKey="cn" name="C/N (dB)" stroke="#818cf8" strokeWidth={2} dot={false} connectNulls />
                  <Line type="monotone" dataKey="signalQuality" name="Signal Quality (%)" stroke="#38bdf8" strokeWidth={2} dot={false} connectNulls />
                  <Line type="monotone" dataKey="signalStrength" name="Signal Strength (%)" stroke="#34d399" strokeWidth={1.5} dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Analisa Infrastruktur: Pendingin (Cooling), UPS, Genset & PLN */}
      <section className="space-y-4 rounded-2xl border border-teal-500/25 bg-slate-900/70 p-5 shadow-xl">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-white">
            <Gauge className="h-4 w-4 text-teal-400" />
            Analisa Infrastruktur: Pendingin (Cooling), UPS, Genset &amp; PLN
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Ringkasan metrik dan grafik tren catu daya utama (UPS), daya cadangan (Genset), audit
            KWH Meter PLN, serta sistem pendingin TX (Inlet/Outlet/Room Temp &amp; Cooling Pressure).
          </p>
        </div>

        {/* 4 Kartu Ringkasan Infrastruktur */}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {/* Pendingin / Cooling */}
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                <ThermometerSnowflake className="h-4 w-4" />
                Pendingin (Cooling TX)
              </span>
              <span className="text-[10px] text-slate-400">
                {analytics.infraSummary.cooling.samples} data
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-[10px] text-slate-400">Inlet / Outlet Avg</p>
                <p className="font-semibold text-white">
                  {analytics.infraSummary.cooling.inletTempAvg ?? '-'}° /{' '}
                  {analytics.infraSummary.cooling.outletTempAvg ?? '-'}°C
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">ΔT Cooling</p>
                <p className="font-semibold text-cyan-300">
                  {analytics.infraSummary.cooling.deltaTAvg !== null
                    ? `${analytics.infraSummary.cooling.deltaTAvg}°C`
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Room Temp Avg / Max</p>
                <p className="font-semibold text-slate-200">
                  {analytics.infraSummary.cooling.roomTempAvg ?? '-'}° /{' '}
                  {analytics.infraSummary.cooling.roomTempMax ?? '-'}°C
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Pressure Avg / Min</p>
                <p className="font-semibold text-slate-200">
                  {analytics.infraSummary.cooling.pressureAvg ?? '-'} /{' '}
                  {analytics.infraSummary.cooling.pressureMin ?? '-'} bar
                </p>
              </div>
            </div>
          </div>

          {/* UPS */}
          <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                <BatteryCharging className="h-4 w-4" />
                UPS (Catu Daya Utama)
              </span>
              <span className="text-[10px] text-slate-400">
                {analytics.infraSummary.ups.samples} data
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-[10px] text-slate-400">Output Volt Avg</p>
                <p className="font-semibold text-white">
                  {analytics.infraSummary.ups.outputVoltAvg !== null
                    ? `${analytics.infraSummary.ups.outputVoltAvg} V`
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Battery Bus Avg</p>
                <p className="font-semibold text-indigo-300">
                  {analytics.infraSummary.ups.batteryVoltAvg !== null
                    ? `${analytics.infraSummary.ups.batteryVoltAvg} V`
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Freq Min / Max</p>
                <p className="font-semibold text-slate-200">
                  {analytics.infraSummary.ups.freqMin ?? '-'} /{' '}
                  {analytics.infraSummary.ups.freqMax ?? '-'} Hz
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Load / Backup Avg</p>
                <p className="font-semibold text-slate-200">
                  {analytics.infraSummary.ups.loadAvg ?? '-'} kVA ·{' '}
                  {analytics.infraSummary.ups.backupMinAvg ?? '-'} m
                </p>
              </div>
            </div>
          </div>

          {/* Genset */}
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <Fuel className="h-4 w-4" />
                Genset (Daya Cadangan)
              </span>
              <span className="text-[10px] text-slate-400">
                {analytics.infraSummary.genset.samples} data
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-[10px] text-slate-400">Stock BBM Min / Akhir</p>
                <p className="font-semibold text-white">
                  {analytics.infraSummary.genset.bbmMin ?? '-'} /{' '}
                  {analytics.infraSummary.genset.bbmLatest ?? '-'} L
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Running Hours Max</p>
                <p className="font-semibold text-emerald-300">
                  {analytics.infraSummary.genset.runningHoursMax !== null
                    ? `${analytics.infraSummary.genset.runningHoursMax} Jam`
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Engine Temp Max</p>
                <p className="font-semibold text-slate-200">
                  {analytics.infraSummary.genset.engineTempMax !== null
                    ? `${analytics.infraSummary.genset.engineTempMax}°C`
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Oil Press / Batt Min</p>
                <p className="font-semibold text-slate-200">
                  {analytics.infraSummary.genset.oilPressureAvg ?? '-'} bar ·{' '}
                  {analytics.infraSummary.genset.batteryVoltMin ?? '-'} V
                </p>
              </div>
            </div>
          </div>

          {/* PLN */}
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Zap className="h-4 w-4" />
                PLN (Audit KWH Meter)
              </span>
              <span className="text-[10px] text-slate-400">
                {analytics.infraSummary.pln.samples} data
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-[10px] text-slate-400">Pemakaian LWBP (Δ)</p>
                <p className="font-semibold text-white">
                  {analytics.infraSummary.pln.lwbpDelta !== null
                    ? `${analytics.infraSummary.pln.lwbpDelta.toLocaleString('id-ID')} kWh`
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Pemakaian WBP (Δ)</p>
                <p className="font-semibold text-amber-300">
                  {analytics.infraSummary.pln.wbpDelta !== null
                    ? `${analytics.infraSummary.pln.wbpDelta.toLocaleString('id-ID')} kWh`
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">LWBP Max Tercatat</p>
                <p className="font-semibold text-slate-200">
                  {analytics.infraSummary.pln.lwbpMax !== null
                    ? analytics.infraSummary.pln.lwbpMax.toLocaleString('id-ID')
                    : '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Pembacaan Statis</p>
                <p
                  className={`font-semibold ${
                    analytics.infraSummary.pln.staticRepeatCount > 5
                      ? 'text-rose-400'
                      : 'text-emerald-300'
                  }`}
                >
                  {analytics.infraSummary.pln.staticRepeatCount}x berulang
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 4 Grafik Tren Infrastruktur (2x2) */}
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Chart 1: Pendingin / Cooling */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <ThermometerSnowflake className="h-3.5 w-3.5" />
              Tren Pendingin (Inlet, Outlet, Room Temp °C &amp; Pressure bar)
            </h4>
            {analytics.coolingTrend.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                Tidak ada data sensor pendingin/cooling pada site &amp; filter ini.
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analytics.coolingTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="tsLabel" stroke="#64748b" tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="temp" stroke="#22d3ee" tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="press" orientation="right" stroke="#a78bfa" tick={{ fontSize: 10 }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Line yAxisId="temp" type="monotone" dataKey="inletTemp" name="Inlet (°C)" stroke="#38bdf8" strokeWidth={2} dot={false} connectNulls />
                    <Line yAxisId="temp" type="monotone" dataKey="outletTemp" name="Outlet (°C)" stroke="#fb923c" strokeWidth={2} dot={false} connectNulls />
                    <Line yAxisId="temp" type="monotone" dataKey="roomTemp" name="Room (°C)" stroke="#34d399" strokeWidth={1.8} dot={false} connectNulls />
                    <Line yAxisId="press" type="monotone" dataKey="coolingPressure" name="Pressure (bar)" stroke="#a78bfa" strokeWidth={1.5} dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Chart 2: UPS */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-indigo-300">
              <BatteryCharging className="h-3.5 w-3.5" />
              Tren UPS (Output Voltage V, Battery Bus V &amp; System Load)
            </h4>
            {analytics.upsTrend.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                Tidak ada data UPS pada site &amp; filter ini.
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analytics.upsTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="tsLabel" stroke="#64748b" tick={{ fontSize: 10 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 10 }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Line type="monotone" dataKey="outputVoltage" name="Output Volt (V)" stroke="#818cf8" strokeWidth={2} dot={false} connectNulls />
                    <Line type="monotone" dataKey="batteryVoltage" name="Battery Volt (V)" stroke="#34d399" strokeWidth={2} dot={false} connectNulls />
                    <Line type="monotone" dataKey="systemLoad" name="System Load (kVA)" stroke="#fbbf24" strokeWidth={1.8} dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Chart 3: Genset */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <Fuel className="h-3.5 w-3.5" />
              Tren Genset (Stock BBM Liter, Running Hours &amp; Engine Temp °C)
            </h4>
            {analytics.gensetTrend.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                Tidak ada data Genset pada site &amp; filter ini.
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analytics.gensetTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="tsLabel" stroke="#64748b" tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="left" stroke="#34d399" tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="right" orientation="right" stroke="#fb923c" tick={{ fontSize: 10 }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Line yAxisId="left" type="monotone" dataKey="stockBbm" name="Stock BBM (L)" stroke="#34d399" strokeWidth={2} dot={false} connectNulls />
                    <Line yAxisId="left" type="monotone" dataKey="runningHours" name="Running Hours" stroke="#38bdf8" strokeWidth={1.8} dot={false} connectNulls />
                    <Line yAxisId="right" type="monotone" dataKey="engineTemp" name="Engine Temp (°C)" stroke="#fb923c" strokeWidth={1.8} dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Chart 4: PLN */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-amber-300">
              <Zap className="h-3.5 w-3.5" />
              Tren KWH Meter PLN (LWBP &amp; WBP)
            </h4>
            {analytics.plnTrend.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                Tidak ada data KWH Meter PLN pada site &amp; filter ini.
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analytics.plnTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="tsLabel" stroke="#64748b" tick={{ fontSize: 10 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 10 }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Line type="monotone" dataKey="lwbp" name="KWH LWBP" stroke="#fbbf24" strokeWidth={2} dot={false} connectNulls />
                    <Line type="monotone" dataKey="wbp" name="KWH WBP" stroke="#f472b6" strokeWidth={2} dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Daily Events Chart */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
          <AlertOctagon className="h-4 w-4 text-rose-400" />
          Distribusi Harian Gangguan (Unlock, Alarm, V/A NOK, TX/MUX/UPS, Bitrate)
        </h3>
        {analytics.dailyEvents.length === 0 ? (
          <div className="flex h-44 items-center justify-center text-xs text-emerald-400">
            <CheckCircle2 className="mr-2 h-4 w-4" />
            Tidak ada gangguan harian pada periode ini.
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.dailyEvents}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="dateLabel" stroke="#64748b" tick={{ fontSize: 10 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 10 }} allowDecimals={false} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="unlock" name="Unlock" stackId="a" fill="#fbbf24" />
                <Bar dataKey="encoderAlarm" name="Enc Alarm" stackId="a" fill="#f43f5e" />
                <Bar dataKey="videoAudioNok" name="V/A NOK" stackId="a" fill="#fb7185" />
                <Bar dataKey="txMuxPowerIssue" name="TX/MUX/UPS" stackId="a" fill="#fb923c" />
                <Bar dataKey="bitrateAnomaly" name="Bitrate" stackId="a" fill="#a78bfa" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Per-Site Recommendations */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
          <Wrench className="h-4 w-4 text-amber-400" />
          Rekomendasi Teknis Otomatis per Site ({analytics.siteRecommendations.length} Site)
        </h3>
        <div className="grid gap-3 md:grid-cols-2">
          {analytics.siteRecommendations.map((s) => (
            <div
              key={s.siteCode}
              className={`rounded-xl border p-4 ${
                s.healthStatus === 'critical'
                  ? 'border-rose-500/30 bg-rose-500/5'
                  : s.healthStatus === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : 'border-emerald-500/20 bg-slate-950/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-teal-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-teal-300">
                    {s.siteCode}
                  </span>
                  <span className="text-sm font-semibold text-white">{s.cityName}</span>
                  {s.isSfn && (
                    <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                      SFN
                    </span>
                  )}
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    s.healthStatus === 'critical'
                      ? 'bg-rose-500/20 text-rose-300'
                      : s.healthStatus === 'warning'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {s.healthStatus}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-400">
                <span>Logs: {s.walkaroundCount}</span>
                <span>TX: {s.txForwardAvg !== null ? `${s.txForwardAvg}W` : '-'}</span>
                <span>Temp: {s.txMaxTemp !== null ? `${s.txMaxTemp}°C` : '-'}</span>
                <span>C/N: {s.cnAvg !== null ? `${s.cnAvg}dB` : '-'}</span>
                <span>Unlock: {s.unlockCount}</span>
                <span>Alarm: {s.alarmCount}</span>
                {s.gensetMinBbm !== null && (
                  <span className="inline-flex items-center gap-0.5">
                    <Zap className="h-3 w-3 text-emerald-400" />
                    BBM: {s.gensetMinBbm}L
                  </span>
                )}
              </div>
              <ul className="mt-2.5 list-disc space-y-1 pl-4 text-xs text-slate-200">
                {s.recommendations.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Anomalies Table */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <AlertTriangle className="h-4 w-4 text-rose-400" />
            Daftar Anomali ({filteredAnomalies.length.toLocaleString('id-ID')})
          </h3>
          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={anomalyFilter}
              onChange={(e) => setAnomalyFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="ALL">Semua Tipe</option>
              <option value="Unlock">Unlock</option>
              <option value="Encoder Alarm">Encoder Alarm</option>
              <option value="Video/Audio Nok">Video/Audio NOK</option>
              <option value="MUX Fault/Warning">MUX Fault/Warning</option>
              <option value="TX Overtemp">TX Overtemp</option>
              <option value="TX Reflected Tinggi">TX Reflected Tinggi</option>
              <option value="C/N Rendah">C/N Rendah</option>
              <option value="Signal Quality Rendah">Signal Quality Rendah</option>
              <option value="Bitrate Drop/Lonjakan">Bitrate Drop/Lonjakan</option>
              <option value="UPS/Genset Warning">UPS/Genset Warning</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
            <thead className="bg-slate-950/80 text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Waktu WIB</th>
                <th className="px-3 py-2.5">Site</th>
                <th className="px-3 py-2.5">Kategori</th>
                <th className="px-3 py-2.5">Perangkat</th>
                <th className="px-3 py-2.5">Tipe</th>
                <th className="px-3 py-2.5">Nilai</th>
                <th className="px-3 py-2.5">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 bg-slate-950/40">
              {pagedAnomalies.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada anomali pada filter ini.
                  </td>
                </tr>
              ) : (
                pagedAnomalies.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-900/60">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-300">{a.wibTime}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className="font-mono font-semibold text-teal-300">{a.siteCode}</span>{' '}
                      <span className="text-slate-400">{a.cityName}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-300">{a.category}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-300">{a.eqCode}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${a.severity === 'critical' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}`}>
                        {a.anomalyType}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-white">{a.valueDisplay}</td>
                    <td className="px-3 py-2 text-[11px] text-slate-400">{a.note}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
            <span>Halaman {anomalyPage} / {totalPages}</span>
            <div className="flex gap-2">
              <button type="button" disabled={anomalyPage <= 1} onClick={() => setAnomalyPage((p) => p - 1)} className="rounded border border-slate-700 bg-slate-800 px-3 py-1 disabled:opacity-40">Prev</button>
              <button type="button" disabled={anomalyPage >= totalPages} onClick={() => setAnomalyPage((p) => p + 1)} className="rounded border border-slate-700 bg-slate-800 px-3 py-1 disabled:opacity-40">Next</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
