import type { SupabaseClient } from '@supabase/supabase-js';
import { formatSupabaseError } from './ownMuxIngestService';
import {
  classifyOwnMuxCategory,
  convertTxPowerToWatts,
  evaluateMetricSanity,
  getTxForwardPowerPriority,
  isExcludedOwnMuxSite,
  type OwnMuxCategory,
} from './ownMuxLogsheetParser';

export type OwnCategoryFilter = 'ALL' | OwnMuxCategory;

export interface OwnTxSiteRecord {
  site_code: string;
  city_name: string;
  is_sfn: boolean;
}

export interface RawOwnMeterReading {
  site_code: string;
  period_month: string;
  logged_at: string;
  eq_code: string;
  device_model: string;
  equipment_category: OwnMuxCategory;
  parameter_name: string;
  unit: string | null;
  raw_value?: string | null;
  numeric_value: number | null;
  clean_value?: number | null;
  is_outlier?: boolean | null;
  outlier_reason?: string | null;
  text_value: string | null;
}

export interface OwnOutlierRecord {
  id: string;
  loggedAt: string;
  wibTime: string;
  siteCode: string;
  cityName: string;
  eqCode: string;
  deviceModel: string;
  category: OwnMuxCategory;
  parameterName: string;
  rawValue: string;
  numericValue: number | null;
  reason: string;
}

export interface OwnFreshnessMetadata {
  lastUploadedAt: string | null;
  sourceFilename: string | null;
  rowCount: number;
  outlierCount: number;
  batchCount: number;
}

export interface OwnEquipmentOption {
  key: string;
  label: string;
  eqCode: string;
  deviceModel: string;
  category: OwnMuxCategory;
  siteCodes: string[];
}

export interface OwnKpiSummary {
  walkaroundLogs: number;
  txForwardPowerAvg: number | null;
  txForwardPowerMedian: number | null;
  txForwardPowerMin: number | null;
  txForwardPowerMax: number | null;
  txReflectedPowerMax: number | null;
  txMaxTemp: number | null;
  muxBitrateAvg: number | null;
  muxFaultCount: number;
  cnAvg: number | null;
  cnMedian: number | null;
  cnMin: number | null;
  cnMax: number | null;
  signalQualityAvg: number | null;
  signalQualityMedian: number | null;
  signalQualityMin: number | null;
  signalQualityMax: number | null;
  totalUnlock: number;
  totalEncoderAlarm: number;
  totalVideoAudioNok: number;
  totalBitrateAnomalies: number;
  upsFreqAnomalyCount: number;
  gensetMinBbm: number | null;
  outlierCount: number;
}

export interface TxPowerTrendPoint {
  tsLabel: string;
  loggedAt: string;
  forwardPower: number | null;
  reflectedPower: number | null;
  maxTemp: number | null;
}

export interface IrdTrendPoint {
  tsLabel: string;
  loggedAt: string;
  cn: number | null;
  signalQuality: number | null;
  signalStrength: number | null;
}

export interface DailyEventPoint {
  dateLabel: string;
  unlock: number;
  encoderAlarm: number;
  videoAudioNok: number;
  txMuxPowerIssue: number;
  bitrateAnomaly: number;
}

export interface OwnAnomalyRecord {
  id: string;
  loggedAt: string;
  wibTime: string;
  siteCode: string;
  cityName: string;
  eqCode: string;
  deviceModel: string;
  category: OwnMuxCategory;
  parameterName: string;
  valueDisplay: string;
  anomalyType:
    | 'Unlock'
    | 'Encoder Alarm'
    | 'Video/Audio Nok'
    | 'MUX Fault/Warning'
    | 'TX Overtemp'
    | 'TX Reflected Tinggi'
    | 'C/N Rendah'
    | 'Signal Quality Rendah'
    | 'Bitrate Drop/Lonjakan'
    | 'UPS/Genset Warning';
  severity: 'critical' | 'warning';
  note: string;
}

export interface OwnSiteRecommendation {
  siteCode: string;
  cityName: string;
  isSfn: boolean;
  walkaroundCount: number;
  txForwardAvg: number | null;
  txMaxTemp: number | null;
  cnAvg: number | null;
  signalQualityAvg: number | null;
  unlockCount: number;
  alarmCount: number;
  videoAudioNokCount: number;
  muxFaultCount: number;
  bitrateAnomalyCount: number;
  gensetMinBbm: number | null;
  healthStatus: 'normal' | 'warning' | 'critical';
  recommendations: string[];
}

export interface OwnSiteExecutiveReport {
  siteCode: string;
  cityName: string;
  isSfn: boolean;
  periodMonth: string;
  dateStart: string | null;
  dateEnd: string | null;
  calendarGapDays: number;
  operators: string[];
  walkaroundCount: number;
  overallHealthPct: number;
  ups: {
    present: boolean;
    models: string[];
    voltageRange: string;
    batteryVoltageRange: string;
    freqRange: string;
    backupMinRange: string;
    healthPct: number | null;
    summary: string;
  };
  plnGenset: {
    gensetPresent: boolean;
    gensetModels: string[];
    gensetMinBbm: number | null;
    gensetMaxHours: number | null;
    plnPresent: boolean;
    plnStaticRepeatCount: number;
    healthPct: number | null;
    summary: string;
  };
  ird: {
    present: boolean;
    models: string[];
    cnMin: number | null;
    cnMax: number | null;
    cnAvg: number | null;
    sqAvg: number | null;
    vaNokCount: number;
    healthPct: number | null;
    summary: string;
  };
  encoder: {
    present: boolean;
    models: string[];
    bitrateMin: number | null;
    bitrateMax: number | null;
    unlockCount: number;
    alarmCount: number;
    healthPct: number | null;
    summary: string;
  };
  mux: {
    present: boolean;
    models: string[];
    bitrateAvg: number | null;
    faultCount: number;
    healthPct: number | null;
    summary: string;
  };
  tx: {
    present: boolean;
    models: string[];
    forwardAvg: number | null;
    forwardMin: number | null;
    forwardMax: number | null;
    reflectedMax: number | null;
    tempMin: number | null;
    tempMax: number | null;
    healthPct: number | null;
    summary: string;
  };
}

export interface UpsTrendPoint {
  tsLabel: string;
  loggedAt: string;
  outputVoltage: number | null;
  batteryVoltage: number | null;
  systemLoad: number | null;
  frequency: number | null;
}

export interface GensetTrendPoint {
  tsLabel: string;
  loggedAt: string;
  stockBbm: number | null;
  runningHours: number | null;
  engineTemp: number | null;
  batteryVoltage: number | null;
}

export interface PlnTrendPoint {
  tsLabel: string;
  loggedAt: string;
  lwbp: number | null;
  wbp: number | null;
}

export interface CoolingTrendPoint {
  tsLabel: string;
  loggedAt: string;
  inletTemp: number | null;
  outletTemp: number | null;
  roomTemp: number | null;
  coolingPressure: number | null;
}

export interface InfraSummary {
  ups: {
    outputVoltAvg: number | null;
    outputVoltMin: number | null;
    outputVoltMax: number | null;
    batteryVoltAvg: number | null;
    loadAvg: number | null;
    freqMin: number | null;
    freqMax: number | null;
    backupMinAvg: number | null;
    samples: number;
  };
  genset: {
    bbmMin: number | null;
    bbmLatest: number | null;
    runningHoursMax: number | null;
    engineTempMax: number | null;
    oilPressureAvg: number | null;
    batteryVoltMin: number | null;
    samples: number;
  };
  pln: {
    lwbpMin: number | null;
    lwbpMax: number | null;
    lwbpDelta: number | null;
    wbpMin: number | null;
    wbpMax: number | null;
    wbpDelta: number | null;
    staticRepeatCount: number;
    samples: number;
  };
  cooling: {
    inletTempAvg: number | null;
    outletTempAvg: number | null;
    deltaTAvg: number | null;
    roomTempAvg: number | null;
    roomTempMax: number | null;
    pressureAvg: number | null;
    pressureMin: number | null;
    samples: number;
  };
}

export interface OwnDashboardAnalyticsResult {
  periodMonth: string;
  previousMonth: string | null;
  hasPreviousMonthData: boolean;
  includeOutliers: boolean;
  kpi: OwnKpiSummary;
  previousKpi: OwnKpiSummary | null;
  infraSummary: InfraSummary;
  txTrend: TxPowerTrendPoint[];
  irdTrend: IrdTrendPoint[];
  upsTrend: UpsTrendPoint[];
  gensetTrend: GensetTrendPoint[];
  plnTrend: PlnTrendPoint[];
  coolingTrend: CoolingTrendPoint[];
  dailyEvents: DailyEventPoint[];
  anomalies: OwnAnomalyRecord[];
  outliers: OwnOutlierRecord[];
  siteRecommendations: OwnSiteRecommendation[];
  executiveReports: OwnSiteExecutiveReport[];
  equipmentOptions: OwnEquipmentOption[];
  categoryCounts: Record<OwnMuxCategory, number>;
  totalReadingsLoaded: number;
}

const PAD2 = (n: number) => String(n).padStart(2, '0');

export function getPreviousMonth(periodMonth: string): string | null {
  const m = periodMonth.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  let y = Number(m[1]);
  let mo = Number(m[2]) - 1;
  if (mo < 1) {
    mo = 12;
    y -= 1;
  }
  return `${y}-${PAD2(mo)}`;
}

export function formatWibDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const wib = new Date(d.getTime() + 7 * 3600 * 1000);
  return `${PAD2(wib.getUTCDate())}/${PAD2(wib.getUTCMonth() + 1)}/${wib.getUTCFullYear()} ${PAD2(wib.getUTCHours())}:${PAD2(wib.getUTCMinutes())}`;
}

export function formatWibShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const wib = new Date(d.getTime() + 7 * 3600 * 1000);
  return `${PAD2(wib.getUTCDate())}/${PAD2(wib.getUTCMonth() + 1)} ${PAD2(wib.getUTCHours())}:${PAD2(wib.getUTCMinutes())}`;
}

export function formatWibDateOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const wib = new Date(d.getTime() + 7 * 3600 * 1000);
  return `${wib.getUTCFullYear()}-${PAD2(wib.getUTCMonth() + 1)}-${PAD2(wib.getUTCDate())}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function computeMedian(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

export async function fetchOwnAnalyticsMetadata(supabase: SupabaseClient): Promise<{
  sites: OwnTxSiteRecord[];
  months: string[];
}> {
  const [{ data: siteRows, error: sErr }, { data: batchRows, error: bErr }] = await Promise.all([
    supabase.from('own_tx_sites').select('site_code, city_name, is_sfn').order('site_code'),
    supabase
      .from('own_upload_batches')
      .select('period_month')
      .order('period_month', { ascending: false }),
  ]);

  if (sErr) throw new Error(`[own_tx_sites.select] ${formatSupabaseError(sErr)}`);
  if (bErr) throw new Error(`[own_upload_batches.select] ${formatSupabaseError(bErr)}`);

  const months = Array.from(
    new Set((batchRows ?? []).map((b) => b.period_month as string).filter(Boolean))
  )
    .sort()
    .reverse();

  const filteredSites = ((siteRows ?? []) as OwnTxSiteRecord[]).filter(
    (s) => !isExcludedOwnMuxSite(s.site_code, s.city_name)
  );

  return {
    sites: filteredSites,
    months,
  };
}

async function withFetchRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /failed to fetch|network|timeout|502|503|504|520|429|ECONNRESET|Load failed/i.test(msg);
      if (!isTransient || attempt === maxAttempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
    }
  }
  throw lastErr;
}

async function fetchSingleSiteReadings(
  supabase: SupabaseClient,
  periodMonth: string,
  siteCode: string,
  category?: OwnCategoryFilter,
  onChunk?: (count: number) => void
): Promise<RawOwnMeterReading[]> {
  const pageSize = 1000;
  const rows: RawOwnMeterReading[] = [];
  let from = 0;
  let useExtendedCols = true;

  const fullCols =
    'site_code, period_month, logged_at, eq_code, device_model, equipment_category, parameter_name, unit, raw_value, numeric_value, clean_value, is_outlier, outlier_reason, text_value';
  const baseCols =
    'site_code, period_month, logged_at, eq_code, device_model, equipment_category, parameter_name, unit, numeric_value, text_value';

  while (true) {
    const page = await withFetchRetry(async () => {
      // Menggunakan index (period_month, site_code, logged_at) tanpa sort kolom tambahan agar bebas timeout 57014
      const buildQuery = (cols: string) => {
        let query = supabase
          .from('own_meter_readings')
          .select(cols)
          .eq('period_month', periodMonth)
          .eq('site_code', siteCode)
          .order('logged_at', { ascending: true })
          .range(from, from + pageSize - 1);

        if (category && category !== 'ALL') {
          query = query.eq('equipment_category', category);
        }
        return query;
      };

      let { data, error } = await buildQuery(useExtendedCols ? fullCols : baseCols);
      if (
        error &&
        useExtendedCols &&
        (error.code === '42703' || /column|schema cache/i.test(error.message ?? ''))
      ) {
        useExtendedCols = false;
        const retry = await buildQuery(baseCols);
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        throw new Error(
          `[own_meter_readings.select ${siteCode} range ${from}] ${formatSupabaseError(error)}`
        );
      }
      return (data ?? []) as unknown as RawOwnMeterReading[];
    });

    rows.push(...page);
    onChunk?.(page.length);
    if (page.length < pageSize) break;
    from += pageSize;
  }

  return rows;
}

export async function fetchOwnBatchFreshness(
  supabase: SupabaseClient,
  options: { periodMonth: string; siteCodes: string[] }
): Promise<OwnFreshnessMetadata> {
  if (!options.siteCodes.length) {
    return { lastUploadedAt: null, sourceFilename: null, rowCount: 0, outlierCount: 0, batchCount: 0 };
  }

  const buildQuery = (withOutlierCol: boolean) =>
    supabase
      .from('own_upload_batches')
      .select(
        withOutlierCol
          ? 'file_name, uploaded_at, processed_at, total_rows, outlier_count'
          : 'file_name, uploaded_at, processed_at, total_rows'
      )
      .eq('period_month', options.periodMonth)
      .in('site_code', options.siteCodes)
      .order('uploaded_at', { ascending: false });

  let { data, error } = await buildQuery(true);
  if (error && (error.code === '42703' || /column|schema cache/i.test(error.message ?? ''))) {
    const retry = await buildQuery(false);
    data = retry.data;
    error = retry.error;
  }

  if (error || !data || data.length === 0) {
    return { lastUploadedAt: null, sourceFilename: null, rowCount: 0, outlierCount: 0, batchCount: 0 };
  }

  const rows = data as unknown as Array<{
    file_name: string;
    uploaded_at: string | null;
    processed_at: string | null;
    total_rows: number | null;
    outlier_count?: number | null;
  }>;

  const latest = rows[0];
  let rowCount = 0;
  let outlierCount = 0;
  for (const r of rows) {
    rowCount += r.total_rows ?? 0;
    outlierCount += r.outlier_count ?? 0;
  }

  return {
    lastUploadedAt: latest.processed_at ?? latest.uploaded_at ?? null,
    sourceFilename:
      rows.length === 1 ? latest.file_name : `${latest.file_name} (+${rows.length - 1} file)`,
    rowCount,
    outlierCount,
    batchCount: rows.length,
  };
}

export async function fetchOwnMeterReadingsPaginated(
  supabase: SupabaseClient,
  options: {
    periodMonth: string;
    siteCodes: string[];
    category?: OwnCategoryFilter;
    onProgress?: (loaded: number, siteInfo?: string) => void;
  }
): Promise<RawOwnMeterReading[]> {
  const allRows: RawOwnMeterReading[] = [];
  const targets = options.siteCodes;
  if (!targets.length) return allRows;

  // Query per site (paralel 3 site sekaligus) agar tiap query kecil, memakai index (period_month, site_code, logged_at),
  // dan tidak pernah terkena PostgreSQL statement timeout (code 57014).
  const concurrency = 3;
  let totalLoaded = 0;
  let completedSites = 0;

  for (let i = 0; i < targets.length; i += concurrency) {
    const batch = targets.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map((sc) =>
        fetchSingleSiteReadings(supabase, options.periodMonth, sc, options.category, (n) => {
          totalLoaded += n;
          options.onProgress?.(
            totalLoaded,
            `${sc} (${completedSites}/${targets.length} site)`
          );
        }).then((rows) => {
          completedSites += 1;
          options.onProgress?.(
            totalLoaded,
            `${sc} (${completedSites}/${targets.length} site)`
          );
          return rows;
        })
      )
    );
    for (const r of results) {
      allRows.push(...r);
    }
  }

  return allRows;
}

export async function fetchOwnWalkaroundCountsPaginated(
  supabase: SupabaseClient,
  options: { periodMonth: string; siteCodes: string[] }
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!options.siteCodes.length) return counts;

  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('own_walkaround_logs')
      .select('site_code')
      .eq('period_month', options.periodMonth)
      .in('site_code', options.siteCodes)
      .range(from, from + pageSize - 1);

    if (error) {
      throw new Error(`[own_walkaround_logs.select range ${from}] ${formatSupabaseError(error)}`);
    }
    const page = (data ?? []) as { site_code: string }[];
    for (const r of page) {
      counts.set(r.site_code, (counts.get(r.site_code) ?? 0) + 1);
    }
    if (page.length < pageSize) break;
    from += pageSize;
  }

  return counts;
}

export function computeOwnMuxAnalytics(params: {
  periodMonth: string;
  previousMonth: string | null;
  sites: OwnTxSiteRecord[];
  readings: RawOwnMeterReading[];
  walkaroundCountBySite: Map<string, number>;
  previousReadings?: RawOwnMeterReading[];
  previousWalkaroundCountBySite?: Map<string, number>;
  categoryFilter: OwnCategoryFilter;
  equipmentKeyFilter: string;
  includeOutliers?: boolean;
}): OwnDashboardAnalyticsResult {
  const {
    periodMonth,
    previousMonth,
    sites,
    readings,
    walkaroundCountBySite,
    previousReadings = [],
    previousWalkaroundCountBySite = new Map(),
    categoryFilter,
    equipmentKeyFilter,
    includeOutliers = false,
  } = params;

  const siteMap = new Map<string, OwnTxSiteRecord>();
  for (const s of sites) siteMap.set(s.site_code, s);

  const eqMap = new Map<string, { eqCode: string; deviceModel: string; category: OwnMuxCategory; sites: Set<string> }>();
  for (const r of [...readings, ...previousReadings]) {
    const key = `${r.eq_code}::${r.device_model}`;
    const cat =
      r.equipment_category && r.equipment_category !== 'OTHER'
        ? r.equipment_category
        : classifyOwnMuxCategory(r.eq_code, r.device_model, [r.parameter_name]);
    let entry = eqMap.get(key);
    if (!entry) {
      entry = { eqCode: r.eq_code, deviceModel: r.device_model, category: cat, sites: new Set() };
      eqMap.set(key, entry);
    }
    entry.sites.add(r.site_code);
  }

  const categoryCounts: Record<OwnMuxCategory, number> = {
    TX: 0,
    MUX: 0,
    ENCODER: 0,
    IRD: 0,
    UPS: 0,
    GENSET: 0,
    PLN: 0,
    OTHER: 0,
  };

  const equipmentOptions: OwnEquipmentOption[] = [];
  for (const [key, e] of eqMap.entries()) {
    categoryCounts[e.category] += 1;
    equipmentOptions.push({
      key,
      label: e.deviceModel ? `${e.eqCode} · ${e.deviceModel}` : e.eqCode,
      eqCode: e.eqCode,
      deviceModel: e.deviceModel,
      category: e.category,
      siteCodes: Array.from(e.sites).sort(),
    });
  }
  equipmentOptions.sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));

  const applyFilter = (rows: RawOwnMeterReading[]) =>
    rows.filter((r) => {
      const siteInfo = siteMap.get(r.site_code);
      if (isExcludedOwnMuxSite(r.site_code, siteInfo?.city_name)) return false;
      const key = `${r.eq_code}::${r.device_model}`;
      const cat = eqMap.get(key)?.category ?? r.equipment_category ?? 'OTHER';
      if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
      if (equipmentKeyFilter !== 'ALL' && key !== equipmentKeyFilter) return false;
      return true;
    });

  const activeReadings = applyFilter(readings);
  const activePrevReadings = applyFilter(previousReadings);

  const aggregate = (
    rows: RawOwnMeterReading[],
    walkMap: Map<string, number>,
    collectDetails: boolean
  ) => {
    let txFwdSum = 0;
    let txFwdN = 0;
    const txFwdValues: number[] = [];
    let txRefMax: number | null = null;
    let txTempMax: number | null = null;
    let muxBrSum = 0;
    let muxBrN = 0;
    let muxFaultCount = 0;
    let cnSum = 0;
    let cnN = 0;
    const cnValues: number[] = [];
    let cnMin: number | null = null;
    let cnMax: number | null = null;
    let sqSum = 0;
    let sqN = 0;
    const sqValues: number[] = [];
    let sqMin: number | null = null;
    let sqMax: number | null = null;
    let totalUnlock = 0;
    let totalEncoderAlarm = 0;
    let totalVideoAudioNok = 0;
    let totalBitrateAnomalies = 0;
    let upsFreqAnomalyCount = 0;
    let gensetMinBbm: number | null = null;
    let outlierCount = 0;
    const outliers: OwnOutlierRecord[] = [];

    const resolveSanity = (r: RawOwnMeterReading) => {
      if (typeof r.is_outlier === 'boolean') {
        return {
          isOutlier: r.is_outlier,
          reason: r.outlier_reason ?? null,
          effectiveVal: includeOutliers
            ? r.numeric_value
            : r.is_outlier
              ? null
              : (r.clean_value ?? r.numeric_value),
        };
      }
      const sanity = evaluateMetricSanity(r.parameter_name, r.numeric_value, r.unit);
      return {
        isOutlier: sanity.isOutlier,
        reason: sanity.reason,
        effectiveVal: includeOutliers ? r.numeric_value : sanity.cleanValue,
      };
    };

    // Median bitrate per series & prioritas tertinggi label TX Fwd Power per site
    // Prioritas: 1 = Combine/Combined Output Power, 2 = Forward Power, 3 = Output Power
    const brSamples = new Map<string, number[]>();
    const bestTxFwdPriorityBySite = new Map<string, 1 | 2 | 3>();
    for (const r of rows) {
      const { effectiveVal } = resolveSanity(r);
      if (effectiveVal !== null && effectiveVal > 0 && /bitrate/i.test(r.parameter_name)) {
        const k = `${r.site_code}::${r.eq_code}::${r.parameter_name}`;
        const arr = brSamples.get(k) ?? [];
        arr.push(effectiveVal);
        brSamples.set(k, arr);
      }
      const rCat = eqMap.get(`${r.eq_code}::${r.device_model}`)?.category ?? r.equipment_category ?? 'OTHER';
      if (rCat === 'TX' && effectiveVal !== null) {
        const prio = getTxForwardPowerPriority(r.parameter_name);
        if (prio !== null) {
          const curBest = bestTxFwdPriorityBySite.get(r.site_code);
          if (curBest === undefined || prio < curBest) {
            bestTxFwdPriorityBySite.set(r.site_code, prio);
          }
        }
      }
    }
    const brMedian = new Map<string, number>();
    for (const [k, arr] of brSamples.entries()) brMedian.set(k, computeMedian(arr));

    const txBucket = new Map<string, { loggedAt: string; fwdSum: number; fwdN: number; refMax: number | null; tempMax: number | null }>();
    const irdBucket = new Map<string, { loggedAt: string; cnSum: number; cnN: number; sqSum: number; sqN: number; ssSum: number; ssN: number }>();
    const upsBucket = new Map<string, { loggedAt: string; vSum: number; vN: number; bSum: number; bN: number; lSum: number; lN: number; fSum: number; fN: number }>();
    const genBucket = new Map<string, { loggedAt: string; bbm: number | null; hrs: number | null; temp: number | null; batt: number | null }>();
    const plnBucket = new Map<string, { loggedAt: string; lwbp: number | null; wbp: number | null }>();
    const coolBucket = new Map<string, { loggedAt: string; inSum: number; inN: number; outSum: number; outN: number; rmSum: number; rmN: number; prSum: number; prN: number }>();

    const upsOutVolts: number[] = [];
    const upsBattVolts: number[] = [];
    const upsLoads: number[] = [];
    const upsFreqs: number[] = [];
    const upsBackups: number[] = [];
    const genBbms: number[] = [];
    const genHours: number[] = [];
    const genTemps: number[] = [];
    const genOils: number[] = [];
    const genBatts: number[] = [];
    const plnLwbps: number[] = [];
    const plnWbps: number[] = [];
    const coolInlets: number[] = [];
    const coolOutlets: number[] = [];
    const coolRooms: number[] = [];
    const coolPressures: number[] = [];

    const dailyMap = new Map<string, DailyEventPoint>();
    const anomalies: OwnAnomalyRecord[] = [];
    const siteStats = new Map<
      string,
      {
        txFwdSum: number;
        txFwdN: number;
        txMaxTemp: number | null;
        cnSum: number;
        cnN: number;
        sqSum: number;
        sqN: number;
        unlock: number;
        alarm: number;
        vaNok: number;
        muxFault: number;
        bitrateAnom: number;
        gensetMinBbm: number | null;
      }
    >();

    const ensureSite = (sc: string) => {
      let s = siteStats.get(sc);
      if (!s) {
        s = {
          txFwdSum: 0,
          txFwdN: 0,
          txMaxTemp: null,
          cnSum: 0,
          cnN: 0,
          sqSum: 0,
          sqN: 0,
          unlock: 0,
          alarm: 0,
          vaNok: 0,
          muxFault: 0,
          bitrateAnom: 0,
          gensetMinBbm: null,
        };
        siteStats.set(sc, s);
      }
      return s;
    };

    const ensureDay = (dateLabel: string) => {
      let d = dailyMap.get(dateLabel);
      if (!d) {
        d = { dateLabel, unlock: 0, encoderAlarm: 0, videoAudioNok: 0, txMuxPowerIssue: 0, bitrateAnomaly: 0 };
        dailyMap.set(dateLabel, d);
      }
      return d;
    };

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const cat = eqMap.get(`${r.eq_code}::${r.device_model}`)?.category ?? r.equipment_category ?? 'OTHER';
      const sanity = resolveSanity(r);
      const val = sanity.effectiveVal;
      const pName = r.parameter_name;
      const city = siteMap.get(r.site_code)?.city_name ?? r.site_code;
      const day = formatWibDateOnly(r.logged_at);
      const st = ensureSite(r.site_code);

      if (sanity.isOutlier) {
        outlierCount += 1;
        if (collectDetails) {
          outliers.push({
            id: `out-${i}`,
            loggedAt: r.logged_at,
            wibTime: formatWibDateTime(r.logged_at),
            siteCode: r.site_code,
            cityName: city,
            eqCode: r.eq_code,
            deviceModel: r.device_model,
            category: cat,
            parameterName: pName,
            rawValue:
              r.raw_value ??
              (r.numeric_value !== null ? String(r.numeric_value) : (r.text_value ?? '-')),
            numericValue: r.numeric_value,
            reason: sanity.reason ?? 'Nilai di luar rentang wajar parameter',
          });
        }
        if (!includeOutliers) {
          continue;
        }
      }

      // TX metrics — menggunakan prioritas: 1) Combine/Combined Output Power, 2) Forward Power, 3) Output Power
      if (cat === 'TX' && val !== null) {
        const txFwdPrio = getTxForwardPowerPriority(pName);
        const siteBestPrio = bestTxFwdPriorityBySite.get(r.site_code);
        if (txFwdPrio !== null && txFwdPrio === siteBestPrio) {
          const wattsVal = convertTxPowerToWatts(val, pName, r.unit);
          txFwdSum += wattsVal;
          txFwdN += 1;
          txFwdValues.push(wattsVal);
          st.txFwdSum += wattsVal;
          st.txFwdN += 1;
          if (collectDetails) {
            const b = txBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, fwdSum: 0, fwdN: 0, refMax: null, tempMax: null };
            b.fwdSum += wattsVal;
            b.fwdN += 1;
            txBucket.set(r.logged_at, b);
          }
        } else if (/^(?:combine\s+)?reflected\s*power/i.test(pName.trim().replace(/\s+/g, ' '))) {
          txRefMax = txRefMax === null ? val : Math.max(txRefMax, val);
          if (collectDetails) {
            const b = txBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, fwdSum: 0, fwdN: 0, refMax: null, tempMax: null };
            b.refMax = b.refMax === null ? val : Math.max(b.refMax, val);
            txBucket.set(r.logged_at, b);
            if (/\(w\)/i.test(pName) && val > 250) {
              ensureDay(day).txMuxPowerIssue += 1;
              anomalies.push({
                id: `txref-${i}`,
                loggedAt: r.logged_at,
                wibTime: formatWibDateTime(r.logged_at),
                siteCode: r.site_code,
                cityName: city,
                eqCode: r.eq_code,
                deviceModel: r.device_model,
                category: cat,
                parameterName: pName,
                valueDisplay: `${round2(val)} W`,
                anomalyType: 'TX Reflected Tinggi',
                severity: val > 500 ? 'critical' : 'warning',
                note: `Reflected Power TX tinggi (${round2(val)} W); cek VSWR, feeder, dan antena.`,
              });
            }
          }
        } else if (/temp|termperature/i.test(pName) && val > 0 && val < 150) {
          txTempMax = txTempMax === null ? val : Math.max(txTempMax, val);
          st.txMaxTemp = st.txMaxTemp === null ? val : Math.max(st.txMaxTemp, val);
          if (collectDetails) {
            const b = txBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, fwdSum: 0, fwdN: 0, refMax: null, tempMax: null };
            b.tempMax = b.tempMax === null ? val : Math.max(b.tempMax, val);
            txBucket.set(r.logged_at, b);
            if (val >= 65) {
              ensureDay(day).txMuxPowerIssue += 1;
              anomalies.push({
                id: `txtemp-${i}`,
                loggedAt: r.logged_at,
                wibTime: formatWibDateTime(r.logged_at),
                siteCode: r.site_code,
                cityName: city,
                eqCode: r.eq_code,
                deviceModel: r.device_model,
                category: cat,
                parameterName: pName,
                valueDisplay: `${round2(val)} deg C`,
                anomalyType: 'TX Overtemp',
                severity: val >= 75 ? 'critical' : 'warning',
                note: `Suhu ${pName} mencapai ${round2(val)} deg C; periksa sistem pendingin / AC / coolant.`,
              });
            }
          }
        }
      }

      // MUX metrics
      if (cat === 'MUX') {
        if (val !== null && /output\s*bitrate/i.test(pName)) {
          muxBrSum += val;
          muxBrN += 1;
        }
        if (
          /device\s*status/i.test(pName) &&
          ((val !== null && val >= 2) || (r.text_value && /\b(?:warning|fault|alarm|error)\b/i.test(r.text_value)))
        ) {
          muxFaultCount += 1;
          st.muxFault += 1;
          if (collectDetails) {
            ensureDay(day).txMuxPowerIssue += 1;
            anomalies.push({
              id: `mux-${i}`,
              loggedAt: r.logged_at,
              wibTime: formatWibDateTime(r.logged_at),
              siteCode: r.site_code,
              cityName: city,
              eqCode: r.eq_code,
              deviceModel: r.device_model,
              category: cat,
              parameterName: pName,
              valueDisplay: val !== null ? String(val) : (r.text_value ?? 'Fault'),
              anomalyType: 'MUX Fault/Warning',
              severity: (val !== null && val >= 3) || /fault|alarm/i.test(r.text_value ?? '') ? 'critical' : 'warning',
              note: 'Status Multiplexer tidak normal; periksa log alarm MUX & input ASI/IP.',
            });
          }
        }
      }

      // IRD metrics
      if (val !== null && /\b(?:c\s*\/\s*n|cn)\b/i.test(pName) && !/lock/i.test(pName)) {
        cnSum += val;
        cnN += 1;
        cnValues.push(val);
        cnMin = cnMin === null ? val : Math.min(cnMin, val);
        cnMax = cnMax === null ? val : Math.max(cnMax, val);
        st.cnSum += val;
        st.cnN += 1;
        if (collectDetails) {
          const b = irdBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, cnSum: 0, cnN: 0, sqSum: 0, sqN: 0, ssSum: 0, ssN: 0 };
          b.cnSum += val;
          b.cnN += 1;
          irdBucket.set(r.logged_at, b);
          if (val < 10) {
            anomalies.push({
              id: `cn-${i}`,
              loggedAt: r.logged_at,
              wibTime: formatWibDateTime(r.logged_at),
              siteCode: r.site_code,
              cityName: city,
              eqCode: r.eq_code,
              deviceModel: r.device_model,
              category: cat,
              parameterName: pName,
              valueDisplay: `${round2(val)} dB`,
              anomalyType: 'C/N Rendah',
              severity: val < 8 ? 'critical' : 'warning',
              note: `C/N IRD di bawah 10 dB (${round2(val)} dB).`,
            });
          }
        }
      }
      if (val !== null && /signal\s*quality/i.test(pName)) {
        sqSum += val;
        sqN += 1;
        sqValues.push(val);
        sqMin = sqMin === null ? val : Math.min(sqMin, val);
        sqMax = sqMax === null ? val : Math.max(sqMax, val);
        st.sqSum += val;
        st.sqN += 1;
        if (collectDetails) {
          const b = irdBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, cnSum: 0, cnN: 0, sqSum: 0, sqN: 0, ssSum: 0, ssN: 0 };
          b.sqSum += val;
          b.sqN += 1;
          irdBucket.set(r.logged_at, b);
          if (val < 60) {
            anomalies.push({
              id: `sq-${i}`,
              loggedAt: r.logged_at,
              wibTime: formatWibDateTime(r.logged_at),
              siteCode: r.site_code,
              cityName: city,
              eqCode: r.eq_code,
              deviceModel: r.device_model,
              category: cat,
              parameterName: pName,
              valueDisplay: `${round2(val)}%`,
              anomalyType: 'Signal Quality Rendah',
              severity: val < 40 ? 'critical' : 'warning',
              note: `Signal Quality di bawah 60% (${round2(val)}%).`,
            });
          }
        }
      }
      if (val !== null && /signal\s*strength/i.test(pName) && collectDetails) {
        const b = irdBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, cnSum: 0, cnN: 0, sqSum: 0, sqN: 0, ssSum: 0, ssN: 0 };
        b.ssSum += val;
        b.ssN += 1;
        irdBucket.set(r.logged_at, b);
      }

      // Encoder & IRD status alarms
      if (/input(?:[-_\s]*\d+)?\s*status/i.test(pName) && val === 1) {
        totalUnlock += 1;
        st.unlock += 1;
        if (collectDetails) {
          ensureDay(day).unlock += 1;
          anomalies.push({
            id: `unlock-${i}`,
            loggedAt: r.logged_at,
            wibTime: formatWibDateTime(r.logged_at),
            siteCode: r.site_code,
            cityName: city,
            eqCode: r.eq_code,
            deviceModel: r.device_model,
            category: cat,
            parameterName: pName,
            valueDisplay: '1 (Unlock)',
            anomalyType: 'Unlock',
            severity: 'critical',
            note: 'Input Status = 1 (Unlock).',
          });
        }
      }
      if (/encoder\s*status/i.test(pName) && val === 2) {
        totalEncoderAlarm += 1;
        st.alarm += 1;
        if (collectDetails) {
          ensureDay(day).encoderAlarm += 1;
          anomalies.push({
            id: `alarm-${i}`,
            loggedAt: r.logged_at,
            wibTime: formatWibDateTime(r.logged_at),
            siteCode: r.site_code,
            cityName: city,
            eqCode: r.eq_code,
            deviceModel: r.device_model,
            category: cat,
            parameterName: pName,
            valueDisplay: '2 (Alarm)',
            anomalyType: 'Encoder Alarm',
            severity: 'critical',
            note: 'Encoder Status = 2 (Alarm).',
          });
        }
      }
      if (/(?:video|audio)(?:[-_\s]*\d*)?\s*(?:quality|status)/i.test(pName) && val === 2) {
        totalVideoAudioNok += 1;
        st.vaNok += 1;
        if (collectDetails) {
          ensureDay(day).videoAudioNok += 1;
          anomalies.push({
            id: `vanok-${i}`,
            loggedAt: r.logged_at,
            wibTime: formatWibDateTime(r.logged_at),
            siteCode: r.site_code,
            cityName: city,
            eqCode: r.eq_code,
            deviceModel: r.device_model,
            category: cat,
            parameterName: pName,
            valueDisplay: '2 (NOK)',
            anomalyType: 'Video/Audio Nok',
            severity: 'critical',
            note: `${pName} = 2 (NOK).`,
          });
        }
      }

      // Bitrate drop/spike
      if (val !== null && /bitrate/i.test(pName)) {
        const med = brMedian.get(`${r.site_code}::${r.eq_code}::${pName}`) ?? 0;
        if (med > 0 && (val <= 0 || val < med * 0.75 || val > med * 1.25)) {
          totalBitrateAnomalies += 1;
          st.bitrateAnom += 1;
          if (collectDetails) {
            ensureDay(day).bitrateAnomaly += 1;
            const pct = Math.round(((val - med) / med) * 100);
            anomalies.push({
              id: `br-${i}`,
              loggedAt: r.logged_at,
              wibTime: formatWibDateTime(r.logged_at),
              siteCode: r.site_code,
              cityName: city,
              eqCode: r.eq_code,
              deviceModel: r.device_model,
              category: cat,
              parameterName: pName,
              valueDisplay: `${round2(val)} Mbps`,
              anomalyType: 'Bitrate Drop/Lonjakan',
              severity: val <= 0 || Math.abs(pct) >= 50 ? 'critical' : 'warning',
              note: `Deviasi bitrate ${pct > 0 ? '+' : ''}${pct}% vs median (${round2(med)}).`,
            });
          }
        }
      }

      // UPS, Genset, PLN & Pendingin (Cooling) telemetry
      if (cat === 'UPS' && val !== null) {
        const ub = upsBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, vSum: 0, vN: 0, bSum: 0, bN: 0, lSum: 0, lN: 0, fSum: 0, fN: 0 };
        if (/(?:output|load\s*supply|inverter).*vol/i.test(pName) && val > 0 && val < 600) {
          upsOutVolts.push(val);
          ub.vSum += val;
          ub.vN += 1;
        } else if (/battery.*vol/i.test(pName) && val > 0 && val < 1000) {
          upsBattVolts.push(val);
          ub.bSum += val;
          ub.bN += 1;
        } else if (/system\s*load|load\s*\(/i.test(pName) && val >= 0 && val < 500) {
          upsLoads.push(val);
          ub.lSum += val;
          ub.lN += 1;
        } else if (/frequency/i.test(pName) && val > 0) {
          upsFreqs.push(val);
          ub.fSum += val;
          ub.fN += 1;
          if (val < 48 || val > 52) {
            upsFreqAnomalyCount += 1;
            if (collectDetails) {
              ensureDay(day).txMuxPowerIssue += 1;
              anomalies.push({
                id: `upsf-${i}`,
                loggedAt: r.logged_at,
                wibTime: formatWibDateTime(r.logged_at),
                siteCode: r.site_code,
                cityName: city,
                eqCode: r.eq_code,
                deviceModel: r.device_model,
                category: cat,
                parameterName: pName,
                valueDisplay: `${round2(val)} Hz`,
                anomalyType: 'UPS/Genset Warning',
                severity: 'warning',
                note: `Frekuensi UPS di luar rentang 48-52 Hz (${round2(val)} Hz).`,
              });
            }
          }
        } else if (/backup|run\s*time/i.test(pName) && val >= 0) {
          upsBackups.push(val);
        }
        upsBucket.set(r.logged_at, ub);
      }

      if (cat === 'GENSET' && val !== null) {
        const gb = genBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, bbm: null, hrs: null, temp: null, batt: null };
        if (/stock\s*bbm/i.test(pName) && val >= 0) {
          gensetMinBbm = gensetMinBbm === null ? val : Math.min(gensetMinBbm, val);
          st.gensetMinBbm = st.gensetMinBbm === null ? val : Math.min(st.gensetMinBbm, val);
          genBbms.push(val);
          gb.bbm = val;
          if (collectDetails && val < 100) {
            ensureDay(day).txMuxPowerIssue += 1;
            anomalies.push({
              id: `bbm-${i}`,
              loggedAt: r.logged_at,
              wibTime: formatWibDateTime(r.logged_at),
              siteCode: r.site_code,
              cityName: city,
              eqCode: r.eq_code,
              deviceModel: r.device_model,
              category: cat,
              parameterName: pName,
              valueDisplay: `${round2(val)} L`,
              anomalyType: 'UPS/Genset Warning',
              severity: val < 50 ? 'critical' : 'warning',
              note: `Stock BBM Genset rendah (${round2(val)} Liter).`,
            });
          }
        } else if (/running\s*hours/i.test(pName) && val >= 0) {
          genHours.push(val);
          gb.hrs = val;
        } else if (/engine\s*temp/i.test(pName) && val > 0 && val < 160) {
          genTemps.push(val);
          gb.temp = val;
          if (collectDetails && val >= 90) {
            ensureDay(day).txMuxPowerIssue += 1;
            anomalies.push({
              id: `gtemp-${i}`,
              loggedAt: r.logged_at,
              wibTime: formatWibDateTime(r.logged_at),
              siteCode: r.site_code,
              cityName: city,
              eqCode: r.eq_code,
              deviceModel: r.device_model,
              category: cat,
              parameterName: pName,
              valueDisplay: `${round2(val)} deg C`,
              anomalyType: 'UPS/Genset Warning',
              severity: 'critical',
              note: `Engine Temperature Genset tinggi (${round2(val)} deg C).`,
            });
          }
        } else if (/oil\s*pressure/i.test(pName) && val >= 0) {
          genOils.push(val);
        } else if (/battery.*vol/i.test(pName) && val > 0) {
          genBatts.push(val);
          gb.batt = val;
        }
        genBucket.set(r.logged_at, gb);
      }

      if (cat === 'PLN' && val !== null && val > 0) {
        const pb = plnBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, lwbp: null, wbp: null };
        if (/lwbp/i.test(pName)) {
          plnLwbps.push(val);
          pb.lwbp = val;
        } else if (/\bwbp\b/i.test(pName)) {
          plnWbps.push(val);
          pb.wbp = val;
        }
        plnBucket.set(r.logged_at, pb);
      }

      if (cat === 'TX' && val !== null) {
        const isInlet = /inlet\s*temp/i.test(pName) && val > 5 && val < 100;
        const isOutlet = /(?:outlet|coolant)\s*temp/i.test(pName) && val > 5 && val < 100;
        const isRoom = /room\s*temp/i.test(pName) && val > 5 && val < 80;
        const isPress = /cooling\s*pressure/i.test(pName) && val > 0 && val < 15;
        if (isInlet || isOutlet || isRoom || isPress) {
          const cb = coolBucket.get(r.logged_at) ?? { loggedAt: r.logged_at, inSum: 0, inN: 0, outSum: 0, outN: 0, rmSum: 0, rmN: 0, prSum: 0, prN: 0 };
          if (isInlet) {
            coolInlets.push(val);
            cb.inSum += val;
            cb.inN += 1;
          }
          if (isOutlet) {
            coolOutlets.push(val);
            cb.outSum += val;
            cb.outN += 1;
          }
          if (isRoom) {
            coolRooms.push(val);
            cb.rmSum += val;
            cb.rmN += 1;
            if (collectDetails && val >= 30) {
              ensureDay(day).txMuxPowerIssue += 1;
              anomalies.push({
                id: `room-${i}`,
                loggedAt: r.logged_at,
                wibTime: formatWibDateTime(r.logged_at),
                siteCode: r.site_code,
                cityName: city,
                eqCode: r.eq_code,
                deviceModel: r.device_model,
                category: cat,
                parameterName: pName,
                valueDisplay: `${round2(val)} deg C`,
                anomalyType: 'TX Overtemp',
                severity: val >= 35 ? 'critical' : 'warning',
                note: `Suhu ruangan TX tinggi (${round2(val)} deg C); cek AC ruang pemancar.`,
              });
            }
          }
          if (isPress) {
            coolPressures.push(val);
            cb.prSum += val;
            cb.prN += 1;
          }
          coolBucket.set(r.logged_at, cb);
        }
      }
    }

    let totalLogs = 0;
    for (const c of walkMap.values()) totalLogs += c;

    const kpi: OwnKpiSummary = {
      walkaroundLogs: totalLogs,
      txForwardPowerAvg: txFwdN > 0 ? round2(txFwdSum / txFwdN) : null,
      txForwardPowerMedian: txFwdValues.length > 0 ? round2(computeMedian(txFwdValues)) : null,
      txForwardPowerMin: txFwdValues.length > 0 ? round2(Math.min(...txFwdValues)) : null,
      txForwardPowerMax: txFwdValues.length > 0 ? round2(Math.max(...txFwdValues)) : null,
      txReflectedPowerMax: txRefMax !== null ? round2(txRefMax) : null,
      txMaxTemp: txTempMax !== null ? round2(txTempMax) : null,
      muxBitrateAvg: muxBrN > 0 ? round2(muxBrSum / muxBrN) : null,
      muxFaultCount,
      cnAvg: cnN > 0 ? round2(cnSum / cnN) : null,
      cnMedian: cnValues.length > 0 ? round2(computeMedian(cnValues)) : null,
      cnMin: cnMin !== null ? round2(cnMin) : null,
      cnMax: cnMax !== null ? round2(cnMax) : null,
      signalQualityAvg: sqN > 0 ? round2(sqSum / sqN) : null,
      signalQualityMedian: sqValues.length > 0 ? round2(computeMedian(sqValues)) : null,
      signalQualityMin: sqMin !== null ? round2(sqMin) : null,
      signalQualityMax: sqMax !== null ? round2(sqMax) : null,
      totalUnlock,
      totalEncoderAlarm,
      totalVideoAudioNok,
      totalBitrateAnomalies,
      upsFreqAnomalyCount,
      gensetMinBbm: gensetMinBbm !== null ? round2(gensetMinBbm) : null,
      outlierCount,
    };

    const txTrend: TxPowerTrendPoint[] = Array.from(txBucket.values())
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((b) => ({
        tsLabel: formatWibShort(b.loggedAt),
        loggedAt: b.loggedAt,
        forwardPower: b.fwdN > 0 ? round2(b.fwdSum / b.fwdN) : null,
        reflectedPower: b.refMax !== null ? round2(b.refMax) : null,
        maxTemp: b.tempMax !== null ? round2(b.tempMax) : null,
      }));

    const irdTrend: IrdTrendPoint[] = Array.from(irdBucket.values())
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((b) => ({
        tsLabel: formatWibShort(b.loggedAt),
        loggedAt: b.loggedAt,
        cn: b.cnN > 0 ? round2(b.cnSum / b.cnN) : null,
        signalQuality: b.sqN > 0 ? round2(b.sqSum / b.sqN) : null,
        signalStrength: b.ssN > 0 ? round2(b.ssSum / b.ssN) : null,
      }));

    const dailyEvents = Array.from(dailyMap.values()).sort((a, b) => a.dateLabel.localeCompare(b.dateLabel));
    anomalies.sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));
    outliers.sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

    const allSiteCodes = Array.from(new Set([...siteStats.keys(), ...walkMap.keys()])).sort();
    const siteRecommendations: OwnSiteRecommendation[] = allSiteCodes.map((sc) => {
      const info = siteMap.get(sc);
      const st = siteStats.get(sc);
      const wCount = walkMap.get(sc) ?? 0;
      const txFwdAvg = st && st.txFwdN > 0 ? round2(st.txFwdSum / st.txFwdN) : null;
      const cnAvgVal = st && st.cnN > 0 ? round2(st.cnSum / st.cnN) : null;
      const sqAvgVal = st && st.sqN > 0 ? round2(st.sqSum / st.sqN) : null;
      const unlockCount = st?.unlock ?? 0;
      const alarmCount = st?.alarm ?? 0;
      const vaNokCount = st?.vaNok ?? 0;
      const muxFault = st?.muxFault ?? 0;
      const brAnom = st?.bitrateAnom ?? 0;
      const txTemp = st?.txMaxTemp ?? null;
      const minBbm = st?.gensetMinBbm ?? null;

      const recs: string[] = [];
      let isCritical = false;
      let isWarning = false;

      if (unlockCount > 0) {
        isCritical = true;
        recs.push(`Terdeteksi ${unlockCount}x Unlock (Input Status = 1): periksa pointing dish, LNB, kabel IF, dan input SDI/ASI.`);
      }
      if (alarmCount > 0) {
        isCritical = true;
        recs.push(`Terdeteksi ${alarmCount}x Encoder Alarm (= 2): cek log alarm encoder, suhu chassis, dan backup failover.`);
      }
      if (vaNokCount > 0) {
        isCritical = true;
        recs.push(`Terdeteksi ${vaNokCount}x Video/Audio NOK (= 2): cek feed SDI/audio dari IRD & modul input encoder.`);
      }
      if (muxFault > 0) {
        isCritical = true;
        recs.push(`Terdeteksi ${muxFault}x MUX Fault/Warning: periksa status perangkat Multiplexer & transport stream output.`);
      }
      if (txTemp !== null && txTemp >= 75) {
        isCritical = true;
        recs.push(`Suhu TX kritis (${txTemp} deg C): segera periksa coolant, pompa/fan pemancar, dan AC ruang TX.`);
      } else if (txTemp !== null && txTemp >= 65) {
        isWarning = true;
        recs.push(`Suhu TX meningkat (${txTemp} deg C): pantau sistem pendingin & bersihkan filter udara TX.`);
      }
      if (cnAvgVal !== null && cnAvgVal < 8) {
        isCritical = true;
        recs.push(`C/N IRD kritis (${cnAvgVal} dB): lakukan re-pointing parabola & inspeksi LNB.`);
      } else if (cnAvgVal !== null && cnAvgVal < 11) {
        isWarning = true;
        recs.push(`C/N IRD sedikit rendah (${cnAvgVal} dB): pantau margin sinyal saat cuaca buruk.`);
      }
      if (sqAvgVal !== null && sqAvgVal < 40) {
        isCritical = true;
        recs.push(`Signal Quality kritis (${sqAvgVal}%): cek interferensi RF/5G dan redaman kabel.`);
      } else if (sqAvgVal !== null && sqAvgVal < 60) {
        isWarning = true;
        recs.push(`Signal Quality rata-rata ${sqAvgVal}% (<60%, tanpa Unlock/Alarm): monitoring rutin BPF & konektor RF.`);
      }
      if (brAnom > 0) {
        isWarning = true;
        recs.push(`Fluktuasi/drop Bitrate (${brAnom}x >25% vs median): audit profil bitrate encoder & statmux.`);
      }
      if (minBbm !== null && minBbm < 100) {
        isWarning = true;
        recs.push(`Stock BBM Genset rendah (min ${minBbm} Liter): jadwalkan pengisian solar cadangan.`);
      }
      if (recs.length === 0) {
        recs.push('Seluruh perangkat TX, MUX, Encoder, IRD, UPS, Genset & PLN beroperasi normal; lanjutkan pemeliharaan rutin.');
      }

      const healthStatus: 'normal' | 'warning' | 'critical' = isCritical
        ? 'critical'
        : isWarning
          ? 'warning'
          : 'normal';

      return {
        siteCode: sc,
        cityName: info?.city_name ?? sc,
        isSfn: info?.is_sfn ?? false,
        walkaroundCount: wCount,
        txForwardAvg: txFwdAvg,
        txMaxTemp: txTemp !== null ? round2(txTemp) : null,
        cnAvg: cnAvgVal,
        signalQualityAvg: sqAvgVal,
        unlockCount,
        alarmCount,
        videoAudioNokCount: vaNokCount,
        muxFaultCount: muxFault,
        bitrateAnomalyCount: brAnom,
        gensetMinBbm: minBbm !== null ? round2(minBbm) : null,
        healthStatus,
        recommendations: recs,
      };
    });

    // Bangun Executive Report per Site untuk template PPTX 10-slide
    const readingsBySite = new Map<string, RawOwnMeterReading[]>();
    for (const r of rows) {
      const arr = readingsBySite.get(r.site_code) ?? [];
      arr.push(r);
      readingsBySite.set(r.site_code, arr);
    }

    const fmtRange = (vals: number[], unit: string): string => {
      if (!vals.length) return 'N/A';
      const mn = round2(Math.min(...vals));
      const mx = round2(Math.max(...vals));
      return mn === mx ? `${mn} ${unit}`.trim() : `${mn} - ${mx} ${unit}`.trim();
    };

    const executiveReports: OwnSiteExecutiveReport[] = siteRecommendations.map((sr) => {
      const sRows = readingsBySite.get(sr.siteCode) ?? [];
      const dates = Array.from(new Set(sRows.map((r) => formatWibDateOnly(r.logged_at)))).sort();
      const dateStart = dates[0] ?? null;
      const dateEnd = dates[dates.length - 1] ?? null;
      let calendarGapDays = 0;
      if (dateStart && dateEnd) {
        const d0 = new Date(`${dateStart}T00:00:00Z`).getTime();
        const d1 = new Date(`${dateEnd}T00:00:00Z`).getTime();
        const spanDays = Math.max(1, Math.round((d1 - d0) / 86400000) + 1);
        calendarGapDays = Math.max(0, spanDays - dates.length);
      }

      const byCat = (c: OwnMuxCategory) =>
        sRows.filter((r) => (eqMap.get(`${r.eq_code}::${r.device_model}`)?.category ?? r.equipment_category) === c);
      const uniqueModels = (arr: RawOwnMeterReading[]) =>
        Array.from(new Set(arr.map((r) => r.device_model).filter(Boolean)));

      // UPS
      const upsRows = byCat('UPS');
      const upsVolt = upsRows.filter((r) => /output.*vol/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const upsBatt = upsRows.filter((r) => /battery.*vol/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const upsFreq = upsRows.filter((r) => /frequency/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const upsBackup = upsRows.filter((r) => /backup|run\s*time/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const upsFreqBad = upsFreq.filter((v) => v > 0 && (v < 48 || v > 52)).length;
      const upsHealth = upsRows.length === 0 ? null : Math.max(60, 100 - upsFreqBad * 5 - (upsBackup.every((v) => v === 0) && upsBackup.length > 0 ? 10 : 0));

      // PLN & Genset
      const plnRows = byCat('PLN');
      const genRows = byCat('GENSET');
      const lwbpVals = plnRows.filter((r) => /lwbp/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      let plnStaticRepeatCount = 0;
      for (let k = 1; k < lwbpVals.length; k++) {
        if (lwbpVals[k] === lwbpVals[k - 1] && lwbpVals[k] > 0) plnStaticRepeatCount++;
      }
      const genBbm = genRows.filter((r) => /stock\s*bbm/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const genHours = genRows.filter((r) => /running\s*hours/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const plnGenHealth =
        plnRows.length === 0 && genRows.length === 0
          ? null
          : Math.max(70, 100 - (plnStaticRepeatCount > 5 ? 10 : 0) - (genBbm.length > 0 && Math.min(...genBbm) < 100 ? 15 : 0));

      // IRD
      const irdRows = byCat('IRD');
      const cnVals = irdRows.filter((r) => /\b(?:c\s*\/\s*n|cn)\b/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const irdHealth =
        irdRows.length === 0
          ? null
          : Math.max(50, 100 - sr.videoAudioNokCount * 5 - (sr.cnAvg !== null && sr.cnAvg < 10 ? 15 : 0) - (sr.signalQualityAvg !== null && sr.signalQualityAvg < 60 ? 5 : 0));

      // Encoder
      const encRows = byCat('ENCODER');
      const encBr = encRows.filter((r) => /bitrate/i.test(r.parameter_name) && r.numeric_value !== null && r.numeric_value > 0).map((r) => r.numeric_value!);
      const encHealth =
        encRows.length === 0
          ? null
          : Math.max(50, 100 - sr.unlockCount * 6 - sr.alarmCount * 10 - Math.min(10, sr.bitrateAnomalyCount));

      // MUX
      const muxRows = byCat('MUX');
      const muxBr = muxRows.filter((r) => /output\s*bitrate/i.test(r.parameter_name) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const muxBrAvg = muxBr.length ? round2(muxBr.reduce((a, b) => a + b, 0) / muxBr.length) : null;
      const muxHealth = muxRows.length === 0 ? null : Math.max(50, 100 - sr.muxFaultCount * 10);

      // TX
      const txRows = byCat('TX');
      const siteBestPrio = bestTxFwdPriorityBySite.get(sr.siteCode);
      const txFwd = txRows
        .filter((r) => {
          if (r.numeric_value === null) return false;
          const prio = getTxForwardPowerPriority(r.parameter_name);
          return prio !== null && prio === siteBestPrio;
        })
        .map((r) => convertTxPowerToWatts(r.numeric_value!, r.parameter_name, r.unit));
      const txRef = txRows.filter((r) => /^(?:combine\s+)?reflected\s*power/i.test(r.parameter_name.trim().replace(/\s+/g, ' ')) && r.numeric_value !== null).map((r) => r.numeric_value!);
      const txTemps = txRows.filter((r) => /temp|termperature/i.test(r.parameter_name) && r.numeric_value !== null && r.numeric_value > 0 && r.numeric_value < 150).map((r) => r.numeric_value!);
      const txHealth =
        txRows.length === 0
          ? null
          : Math.max(55, 100 - (sr.txMaxTemp !== null && sr.txMaxTemp >= 75 ? 25 : sr.txMaxTemp !== null && sr.txMaxTemp >= 65 ? 10 : 0));

      const validScores = [upsHealth, plnGenHealth, irdHealth, encHealth, muxHealth, txHealth].filter(
        (v): v is number => v !== null
      );
      const overallHealthPct = validScores.length
        ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length)
        : 100;

      return {
        siteCode: sr.siteCode,
        cityName: sr.cityName,
        isSfn: sr.isSfn,
        periodMonth,
        dateStart,
        dateEnd,
        calendarGapDays,
        operators: [],
        walkaroundCount: sr.walkaroundCount,
        overallHealthPct,
        ups: {
          present: upsRows.length > 0,
          models: uniqueModels(upsRows),
          voltageRange: fmtRange(upsVolt, 'V'),
          batteryVoltageRange: fmtRange(upsBatt, 'V'),
          freqRange: fmtRange(upsFreq, 'Hz'),
          backupMinRange: fmtRange(upsBackup, 'Min'),
          healthPct: upsHealth,
          summary:
            upsRows.length === 0
              ? 'Tidak tercantum pada logsheet.'
              : `Output ${fmtRange(upsVolt, 'V')}, Battery ${fmtRange(upsBatt, 'V')}, Backup ${fmtRange(upsBackup, 'Min')}.`,
        },
        plnGenset: {
          gensetPresent: genRows.length > 0,
          gensetModels: uniqueModels(genRows),
          gensetMinBbm: genBbm.length ? round2(Math.min(...genBbm)) : null,
          gensetMaxHours: genHours.length ? round2(Math.max(...genHours)) : null,
          plnPresent: plnRows.length > 0,
          plnStaticRepeatCount,
          healthPct: plnGenHealth,
          summary:
            genRows.length === 0 && plnRows.length === 0
              ? 'Genset & PLN tidak tercantum.'
              : `${genRows.length > 0 ? `Genset BBM min ${genBbm.length ? round2(Math.min(...genBbm)) : '-'} L` : 'Genset absen'}, PLN statis berulang ${plnStaticRepeatCount}x.`,
        },
        ird: {
          present: irdRows.length > 0,
          models: uniqueModels(irdRows),
          cnMin: cnVals.length ? round2(Math.min(...cnVals)) : null,
          cnMax: cnVals.length ? round2(Math.max(...cnVals)) : null,
          cnAvg: sr.cnAvg,
          sqAvg: sr.signalQualityAvg,
          vaNokCount: sr.videoAudioNokCount,
          healthPct: irdHealth,
          summary:
            irdRows.length === 0
              ? 'Tidak tercantum pada logsheet.'
              : `C/N ${fmtRange(cnVals, 'dB')} (avg ${sr.cnAvg ?? '-'} dB), SQ avg ${sr.signalQualityAvg ?? '-'}%, V/A NOK ${sr.videoAudioNokCount}x.`,
        },
        encoder: {
          present: encRows.length > 0,
          models: uniqueModels(encRows),
          bitrateMin: encBr.length ? round2(Math.min(...encBr)) : null,
          bitrateMax: encBr.length ? round2(Math.max(...encBr)) : null,
          unlockCount: sr.unlockCount,
          alarmCount: sr.alarmCount,
          healthPct: encHealth,
          summary:
            encRows.length === 0
              ? 'Tidak tercantum pada logsheet.'
              : `Unlock ${sr.unlockCount}x, Alarm ${sr.alarmCount}x, Bitrate ${fmtRange(encBr, 'Mbps')}.`,
        },
        mux: {
          present: muxRows.length > 0,
          models: uniqueModels(muxRows),
          bitrateAvg: muxBrAvg,
          faultCount: sr.muxFaultCount,
          healthPct: muxHealth,
          summary:
            muxRows.length === 0
              ? 'Tidak tercantum pada logsheet.'
              : `Output Bitrate avg ${muxBrAvg ?? '-'} Mbps, Fault/Warning ${sr.muxFaultCount}x.`,
        },
        tx: {
          present: txRows.length > 0,
          models: uniqueModels(txRows),
          forwardAvg: sr.txForwardAvg,
          forwardMin: txFwd.length ? round2(Math.min(...txFwd)) : null,
          forwardMax: txFwd.length ? round2(Math.max(...txFwd)) : null,
          reflectedMax: txRef.length ? round2(Math.max(...txRef)) : null,
          tempMin: txTemps.length ? round2(Math.min(...txTemps)) : null,
          tempMax: txTemps.length ? round2(Math.max(...txTemps)) : null,
          healthPct: txHealth,
          summary:
            txRows.length === 0
              ? 'Tidak tercantum pada logsheet.'
              : `Forward ${sr.txForwardAvg ?? '-'} W, Reflected max ${txRef.length ? round2(Math.max(...txRef)) : '-'}, Suhu ${fmtRange(txTemps, 'deg C')}.`,
        },
      };
    });

    const avgArr = (arr: number[]) =>
      arr.length ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
    const minArr = (arr: number[]) => (arr.length ? round2(Math.min(...arr)) : null);
    const maxArr = (arr: number[]) => (arr.length ? round2(Math.max(...arr)) : null);

    let plnStaticRepeatCount = 0;
    for (let k = 1; k < plnLwbps.length; k++) {
      if (plnLwbps[k] === plnLwbps[k - 1]) plnStaticRepeatCount += 1;
    }

    const lwbpMin = minArr(plnLwbps);
    const lwbpMax = maxArr(plnLwbps);
    const wbpMin = minArr(plnWbps);
    const wbpMax = maxArr(plnWbps);
    const inletAvg = avgArr(coolInlets);
    const outletAvg = avgArr(coolOutlets);

    const infraSummary: InfraSummary = {
      ups: {
        outputVoltAvg: avgArr(upsOutVolts),
        outputVoltMin: minArr(upsOutVolts),
        outputVoltMax: maxArr(upsOutVolts),
        batteryVoltAvg: avgArr(upsBattVolts),
        loadAvg: avgArr(upsLoads),
        freqMin: minArr(upsFreqs),
        freqMax: maxArr(upsFreqs),
        backupMinAvg: avgArr(upsBackups),
        samples: upsOutVolts.length + upsBattVolts.length + upsFreqs.length,
      },
      genset: {
        bbmMin: minArr(genBbms),
        bbmLatest: genBbms.length ? round2(genBbms[genBbms.length - 1]) : null,
        runningHoursMax: maxArr(genHours),
        engineTempMax: maxArr(genTemps),
        oilPressureAvg: avgArr(genOils),
        batteryVoltMin: minArr(genBatts),
        samples: genBbms.length + genHours.length + genTemps.length,
      },
      pln: {
        lwbpMin,
        lwbpMax,
        lwbpDelta: lwbpMin !== null && lwbpMax !== null ? round2(lwbpMax - lwbpMin) : null,
        wbpMin,
        wbpMax,
        wbpDelta: wbpMin !== null && wbpMax !== null ? round2(wbpMax - wbpMin) : null,
        staticRepeatCount: plnStaticRepeatCount,
        samples: plnLwbps.length + plnWbps.length,
      },
      cooling: {
        inletTempAvg: inletAvg,
        outletTempAvg: outletAvg,
        deltaTAvg: inletAvg !== null && outletAvg !== null ? round2(outletAvg - inletAvg) : null,
        roomTempAvg: avgArr(coolRooms),
        roomTempMax: maxArr(coolRooms),
        pressureAvg: avgArr(coolPressures),
        pressureMin: minArr(coolPressures),
        samples: coolInlets.length + coolOutlets.length + coolRooms.length + coolPressures.length,
      },
    };

    const upsTrend: UpsTrendPoint[] = Array.from(upsBucket.values())
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((b) => ({
        tsLabel: formatWibShort(b.loggedAt),
        loggedAt: b.loggedAt,
        outputVoltage: b.vN > 0 ? round2(b.vSum / b.vN) : null,
        batteryVoltage: b.bN > 0 ? round2(b.bSum / b.bN) : null,
        systemLoad: b.lN > 0 ? round2(b.lSum / b.lN) : null,
        frequency: b.fN > 0 ? round2(b.fSum / b.fN) : null,
      }));

    const gensetTrend: GensetTrendPoint[] = Array.from(genBucket.values())
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((b) => ({
        tsLabel: formatWibShort(b.loggedAt),
        loggedAt: b.loggedAt,
        stockBbm: b.bbm !== null ? round2(b.bbm) : null,
        runningHours: b.hrs !== null ? round2(b.hrs) : null,
        engineTemp: b.temp !== null ? round2(b.temp) : null,
        batteryVoltage: b.batt !== null ? round2(b.batt) : null,
      }));

    const plnTrend: PlnTrendPoint[] = Array.from(plnBucket.values())
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((b) => ({
        tsLabel: formatWibShort(b.loggedAt),
        loggedAt: b.loggedAt,
        lwbp: b.lwbp !== null ? round2(b.lwbp) : null,
        wbp: b.wbp !== null ? round2(b.wbp) : null,
      }));

    const coolingTrend: CoolingTrendPoint[] = Array.from(coolBucket.values())
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map((b) => ({
        tsLabel: formatWibShort(b.loggedAt),
        loggedAt: b.loggedAt,
        inletTemp: b.inN > 0 ? round2(b.inSum / b.inN) : null,
        outletTemp: b.outN > 0 ? round2(b.outSum / b.outN) : null,
        roomTemp: b.rmN > 0 ? round2(b.rmSum / b.rmN) : null,
        coolingPressure: b.prN > 0 ? round2(b.prSum / b.prN) : null,
      }));

    return {
      kpi,
      infraSummary,
      txTrend,
      irdTrend,
      upsTrend,
      gensetTrend,
      plnTrend,
      coolingTrend,
      dailyEvents,
      anomalies,
      outliers,
      siteRecommendations,
      executiveReports,
    };
  };

  const cur = aggregate(activeReadings, walkaroundCountBySite, true);
  const hasPrev = activePrevReadings.length > 0 || previousWalkaroundCountBySite.size > 0;
  const prev = hasPrev ? aggregate(activePrevReadings, previousWalkaroundCountBySite, false) : null;

  return {
    periodMonth,
    previousMonth,
    hasPreviousMonthData: hasPrev,
    includeOutliers,
    kpi: cur.kpi,
    previousKpi: prev?.kpi ?? null,
    infraSummary: cur.infraSummary,
    txTrend: cur.txTrend,
    irdTrend: cur.irdTrend,
    upsTrend: cur.upsTrend,
    gensetTrend: cur.gensetTrend,
    plnTrend: cur.plnTrend,
    coolingTrend: cur.coolingTrend,
    dailyEvents: cur.dailyEvents,
    anomalies: cur.anomalies,
    outliers: cur.outliers,
    siteRecommendations: cur.siteRecommendations,
    executiveReports: cur.executiveReports,
    equipmentOptions,
    categoryCounts,
    totalReadingsLoaded: activeReadings.length,
  };
}
