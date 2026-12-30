import * as XLSX from 'xlsx';

export type OwnMuxCategory =
  | 'TX'
  | 'MUX'
  | 'ENCODER'
  | 'IRD'
  | 'UPS'
  | 'GENSET'
  | 'PLN'
  | 'OTHER';

export interface OwnEquipmentBlock {
  eqCode: string;
  deviceModel: string;
  category: OwnMuxCategory;
  rawLabel: string;
  cleanedLabel: string;
  hadGluedTimestampLabel: boolean;
  parameters: string[];
}

export interface ParsedOwnWalkaroundLog {
  siteCode: string;
  periodMonth: string;
  loggedAt: string; // ISO 8601 +07:00
  rawTimestamp: string;
  durationMinutes: number | null;
  operatorName: string | null;
  shift: string | null;
  notes: string | null;
  rowNumber: number;
}

export interface MetricSanityResult {
  cleanValue: number | null;
  isOutlier: boolean;
  reason: string | null;
}

/**
 * Validasi rentang wajar parameter TOMS (Outlier & Sanity Guard):
 * - C/N (dB) / MER: 0 s/d 45 dB
 * - Signal Quality / Strength (%): 0 s/d 100%
 * - Bitrate (Mbps): 0 s/d 100 Mbps
 * - Suhu (°C): -20 s/d 150 °C
 * - Frekuensi Listrik (Hz, non-RF): 40 s/d 65 Hz
 * - Cooling Pressure (bar): 0 s/d 15 bar
 * - Discrete Status (Input/Encoder/Video/Audio): 0 s/d 10
 */
export function evaluateMetricSanity(
  parameterName: string,
  numericValue: number | null,
  unit?: string | null
): MetricSanityResult {
  if (numericValue === null || !Number.isFinite(numericValue)) {
    return { cleanValue: null, isOutlier: false, reason: null };
  }

  const p = normalizeMetricLabel(parameterName);
  const u = (unit ?? '').trim().toLowerCase();

  if (/\b(?:c\s*\/\s*n|cn|c\/n\s*margin|mer)\b/i.test(p) && !/cn\s*lock/i.test(p)) {
    if (numericValue < 0 || numericValue > 45) {
      return {
        cleanValue: null,
        isOutlier: true,
        reason: `C/N di luar rentang wajar 0–45 dB (nilai: ${numericValue})`,
      };
    }
    return { cleanValue: numericValue, isOutlier: false, reason: null };
  }

  if (
    /signal\s*quality|sig\.?\s*qual|kualitas\s*sinyal|\bsq\b/i.test(p) ||
    ((/signal\s*strength|sig\.?\s*str/i.test(p) || u === '%') && !/dbm|dbuv|dbµv/i.test(`${p} ${u}`))
  ) {
    if (numericValue < 0 || numericValue > 100) {
      return {
        cleanValue: null,
        isOutlier: true,
        reason: `${p} di luar rentang wajar 0–100% (nilai: ${numericValue})`,
      };
    }
    return { cleanValue: numericValue, isOutlier: false, reason: null };
  }

  if (/bitrate|bit\s*rate/i.test(p)) {
    const isKbps = /kbps/i.test(`${p} ${u}`);
    const maxVal = isKbps ? 100000 : 100;
    if (numericValue < 0 || numericValue > maxVal) {
      return {
        cleanValue: null,
        isOutlier: true,
        reason: `Bitrate di luar rentang wajar 0–${maxVal} ${isKbps ? 'kbps' : 'Mbps'} (nilai: ${numericValue})`,
      };
    }
    return { cleanValue: numericValue, isOutlier: false, reason: null };
  }

  if (/\b(?:temp|temperature|suhu)\b/i.test(p) && !/alarm|status/i.test(p)) {
    if (numericValue < -20 || numericValue > 150) {
      return {
        cleanValue: null,
        isOutlier: true,
        reason: `Suhu di luar rentang wajar -20–150°C (nilai: ${numericValue})`,
      };
    }
    return { cleanValue: numericValue, isOutlier: false, reason: null };
  }

  if (/\b(?:freq|frequency|frekuensi)\b/i.test(p) && !/mhz|ghz|khz|rf|carrier/i.test(`${p} ${u}`)) {
    if (numericValue > 0 && (numericValue < 40 || numericValue > 65)) {
      return {
        cleanValue: null,
        isOutlier: true,
        reason: `Frekuensi listrik di luar rentang wajar 40–65 Hz (nilai: ${numericValue})`,
      };
    }
    return { cleanValue: numericValue, isOutlier: false, reason: null };
  }

  if (/cooling\s*pressure|tekanan.*bar|\bpressure\b.*\bbar\b/i.test(`${p} ${u}`)) {
    if (numericValue < 0 || numericValue > 15) {
      return {
        cleanValue: null,
        isOutlier: true,
        reason: `Cooling pressure di luar rentang wajar 0–15 bar (nilai: ${numericValue})`,
      };
    }
    return { cleanValue: numericValue, isOutlier: false, reason: null };
  }

  if (
    /input(?:[-_\s]*\d+)?\s*status|encoder\s*status|^(?:video|audio)(?:[-_\s]*\d*)?$/i.test(p)
  ) {
    if (numericValue < 0 || numericValue > 10 || !Number.isInteger(numericValue)) {
      return {
        cleanValue: null,
        isOutlier: true,
        reason: `Status diskrit ${p} tidak valid (nilai: ${numericValue})`,
      };
    }
  }

  return { cleanValue: numericValue, isOutlier: false, reason: null };
}

export interface ParsedOwnMeterReading {
  siteCode: string;
  periodMonth: string;
  loggedAt: string;
  eqCode: string;
  deviceModel: string;
  category: OwnMuxCategory;
  parameterName: string;
  unit: string | null;
  numericValue: number | null;
  cleanValue: number | null;
  isOutlier: boolean;
  outlierReason: string | null;
  textValue: string | null;
  rawValue: string;
}

export interface ParsedOwnMuxLogsheet {
  fileName: string;
  sheetName: string;
  siteCode: string;
  cityName: string;
  isSfn: boolean;
  rawHeaderTitle: string;
  periodMonth: string;
  periodStart: string | null;
  periodEnd: string | null;
  status: 'completed' | 'empty';
  equipmentBlocks: OwnEquipmentBlock[];
  walkaroundLogs: ParsedOwnWalkaroundLog[];
  meterReadings: ParsedOwnMeterReading[];
  totalRows: number;
  totalReadings: number;
  outlierCount: number;
  warnings: string[];
}

interface ColumnMapping {
  colIndex: number;
  kind: 'timestamp' | 'duration' | 'operator' | 'shift' | 'notes' | 'meter' | 'ignore';
  eqCode?: string;
  deviceModel?: string;
  category?: OwnMuxCategory;
  parameterName?: string;
  unit?: string | null;
}

const PAD2 = (n: number): string => String(n).padStart(2, '0');

/** Daftar site/kota yang dikecualikan dari Mux Sendiri (masuk ranah MUX Sewa) */
export const EXCLUDED_OWN_SITE_PREFIXES = ['TX-KND', 'TX-KDI'] as const;
export const EXCLUDED_OWN_CITY_NAMES = ['kendari'] as const;

export function isExcludedOwnMuxSite(siteCode?: string | null, cityName?: string | null): boolean {
  const sc = (siteCode ?? '').trim().toUpperCase();
  const cn = (cityName ?? '').trim().toLowerCase();
  if (EXCLUDED_OWN_SITE_PREFIXES.some((prefix) => sc === prefix || sc.startsWith(`${prefix}-`))) {
    return true;
  }
  if (EXCLUDED_OWN_CITY_NAMES.some((city) => cn === city || cn.includes(city))) {
    return true;
  }
  return false;
}

/** Normalisasi label parameter: trim + rapikan spasi ganda */
export function normalizeMetricLabel(label: string): string {
  return label.replace(/\r?\n/g, ' ').trim().replace(/\s+/g, ' ');
}

/**
 * Menentukan prioritas mapping label TX ke metrik `TX Fwd Avg`:
 *   1 = Combine Output Power / Combined Output Power
 *   2 = Forward Power
 *   3 = Output Power
 * Mengabaikan label `Output` generik non-power (misal Exciter Output %, PA-1 Output, Output Bitrate).
 */
export function getTxForwardPowerPriority(parameterName: string): 1 | 2 | 3 | null {
  const clean = normalizeMetricLabel(parameterName);
  if (!clean) return null;
  // Buang satuan di akhir dalam tanda kurung, misal "(W)", "(kW)", "(Watt)"
  const base = clean.replace(/\s*\([^)]*\)\s*$/, '').trim();

  if (/^combined?\s+output\s+power$/i.test(base)) return 1;
  if (/^forward\s+power$/i.test(base)) return 2;
  if (/^output\s+power$/i.test(base)) return 3;
  return null;
}

/**
 * Konversi nilai daya TX ke satuan Watt (W).
 * Jika satuan eksplisit `kW` (pada unit atau nama parameter), kalikan 1000.
 */
export function convertTxPowerToWatts(
  value: number,
  parameterName: string,
  unit?: string | null
): number {
  const unitText = `${unit ?? ''} ${parameterName}`;
  if (/\(\s*kw\s*\)|\bkw\b/i.test(unitText)) {
    return Math.round(value * 1000 * 100) / 100;
  }
  return value;
}

const MONTH_NAME_MAP: Record<string, string> = {
  januari: '01',
  january: '01',
  jan: '01',
  februari: '02',
  february: '02',
  feb: '02',
  maret: '03',
  march: '03',
  mar: '03',
  april: '04',
  apr: '04',
  mei: '05',
  may: '05',
  juni: '06',
  june: '06',
  jun: '06',
  juli: '07',
  july: '07',
  jul: '07',
  agustus: '08',
  august: '08',
  agu: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  oktober: '10',
  october: '10',
  okt: '10',
  oct: '10',
  november: '11',
  nov: '11',
  desember: '12',
  december: '12',
  des: '12',
  dec: '12',
};

/**
 * Klasifikasi 7 kategori perangkat Mux Sendiri:
 * TX, MUX, ENCODER, IRD, UPS, GENSET, PLN (+ OTHER).
 */
export function classifyOwnMuxCategory(
  eqCode: string,
  deviceModel: string,
  parameterNames: string[] = []
): OwnMuxCategory {
  const code = eqCode.toUpperCase();
  const model = deviceModel.replace(/\s+/g, ' ').trim();
  const combined = `${code} ${model}`;
  const params = parameterNames.join(' | ');

  // 1. Cek kode EQ eksplisit dari TOMS Own Mux (EQ-XXX-TX-..., -UPS-, -GEN-, -PLN-)
  if (/-TX-/i.test(code)) return 'TX';
  if (/-UPS-/i.test(code)) return 'UPS';
  if (/-GEN-/i.test(code)) return 'GENSET';
  if (/-PLN-/i.test(code)) return 'PLN';

  // 2. PLN
  if (/\bPLN\b/i.test(combined) || /\b(?:kwh\s*meter|lwbp|wbp)\b/i.test(params)) {
    return 'PLN';
  }

  // 3. GENSET
  if (
    /\b(?:kirloskar|komatsu|cummins|iwata|perkins|deutz|yanmar|fg\s*wilson|v-gen|brother\s*bgh|mercedez|mercedes|genset)\b/i.test(
      combined
    ) ||
    /\b(?:stock\s*bbm|oil\s*pressure|genset\s*speed|running\s*hours|engine\s*temp)\b/i.test(params)
  ) {
    return 'GENSET';
  }

  // 4. UPS
  if (
    /\b(?:abb|power\s*wave|power\s*scale|vektor|newave|schneider|galaxy|easy\s*ups|eaton|socomec|delphys|gtech|winner\s*pro|kuarta|laplace|invt|apc\b|santak|toshiba|merlin\s*gerin|gamatech|electrosys|keypower)\b/i.test(
      combined
    ) ||
    /\b(?:inverter|bypass\s*voltage|rectifier|battery\s*backup|battery\s*run\s*time|system\s*load\s*\(kva\))\b/i.test(
      params
    )
  ) {
    return 'UPS';
  }

  // 5. TX (Transmitter)
  if (
    /\b(?:syes|slim5|rohde|thu9|nh8612|egatel|comark|lptv|nec\s*(?:pcu|dtu)|screen\s*(?:sft|sdt)|italtelec|eurotel|gates\s*air|ulx-op|onetastic)\b/i.test(
      combined
    ) ||
    /\b(?:forward\s*power|reflected\s*power|exciter|trpa|cooling\s*pressure|inlet\s*temp|outlet\s*temp)\b/i.test(
      params
    )
  ) {
    return 'TX';
  }

  // 6. MUX (Multiplexer)
  if (
    /\b(?:nds\s*3107[a-z]?|p210\s*d\s*mux|prostream|\bmux\b|multiplexer)\b/i.test(combined) ||
    (/\boutput\s*bitrate\b/i.test(params) && /\bdevice\s*status\b/i.test(params))
  ) {
    return 'MUX';
  }

  // 7. IRD
  if (
    /\b(?:nds\s*3975[a-z]?|acw[\s-]*d\s*\/\s*dip|dibsys\s*3711|proview|ird|receiver|decoder|sencore\s*mrd)\b/i.test(
      combined
    ) ||
    /\b(?:c\s*\/\s*n|signal\s*quality|link\s*margin)\b/i.test(params)
  ) {
    return 'IRD';
  }

  // 8. ENCODER
  if (
    /\b(?:nds\s*3242[a-z]?|nds\s*2342[a-z]?|acw[\s-]*p210\s*d?|yongwentech?|yw\s*201[a-z]*|yw\s*600[a-z]*|yw\s*601[a-z]*|yriv\s*600|encoder)\b/i.test(
      combined
    ) ||
    /\b(?:encoder\s*status|input[-_\s]*1\s*status)\b/i.test(params)
  ) {
    return 'ENCODER';
  }

  return 'OTHER';
}

export function parseEquipmentHeaderLabel(rawLabel: string): {
  eqCode: string;
  deviceModel: string;
  cleanedLabel: string;
  hadGluedTimestampLabel: boolean;
} | null {
  const normalizedRaw = rawLabel.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalizedRaw) return null;

  const hadGluedTimestampLabel = /waktu\s*\(?\s*wib\s*\)?/gi.test(normalizedRaw);
  const cleaned = normalizedRaw
    .replace(/waktu\s*\(?\s*wib\s*\)?/gi, ' ')
    .replace(/^[\s·•|\-–—:/,]+/, '')
    .replace(/[\s·•|\-–—:/,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const eqMatch = cleaned.match(/\b(EQ-[A-Z0-9_-]+)/i);
  if (!eqMatch) return null;

  const eqCode = eqMatch[1].toUpperCase();
  const afterEqIndex = (eqMatch.index ?? 0) + eqMatch[1].length;
  const deviceModel = cleaned
    .slice(afterEqIndex)
    .replace(/^[\s·•|\-–—:/]+/, '')
    .trim();

  return {
    eqCode,
    deviceModel,
    cleanedLabel: deviceModel ? `${eqCode} · ${deviceModel}` : eqCode,
    hadGluedTimestampLabel,
  };
}

export function normalizeWibTimestamp(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${PAD2(value.getMonth() + 1)}-${PAD2(value.getDate())}T${PAD2(value.getHours())}:${PAD2(value.getMinutes())}:${PAD2(value.getSeconds())}+07:00`;
  }

  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 90000) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${PAD2(parsed.m)}-${PAD2(parsed.d)}T${PAD2(parsed.H)}:${PAD2(parsed.M)}:${PAD2(Math.floor(parsed.S))}+07:00`;
    }
  }

  const str = String(value)
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s*WIB\s*$/i, '')
    .trim();
  if (!str) return null;

  const dmyMatch = str.match(
    /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:[\s,T]+(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?)?$/
  );
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const hour = dmyMatch[4] !== undefined ? Number(dmyMatch[4]) : 0;
    const minute = dmyMatch[5] !== undefined ? Number(dmyMatch[5]) : 0;
    const second = dmyMatch[6] !== undefined ? Number(dmyMatch[6]) : 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && minute <= 59 && second <= 59) {
      return `${year}-${PAD2(month)}-${PAD2(day)}T${PAD2(hour)}:${PAD2(minute)}:${PAD2(second)}+07:00`;
    }
  }

  const ymdMatch = str.match(
    /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?:[\s,T]+(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?)?(?:Z|[+-]\d{2}:?\d{2})?$/
  );
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const hour = ymdMatch[4] !== undefined ? Number(ymdMatch[4]) : 0;
    const minute = ymdMatch[5] !== undefined ? Number(ymdMatch[5]) : 0;
    const second = ymdMatch[6] !== undefined ? Number(ymdMatch[6]) : 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${PAD2(month)}-${PAD2(day)}T${PAD2(hour)}:${PAD2(minute)}:${PAD2(second)}+07:00`;
    }
  }

  return null;
}

export function normalizeNumericValue(value: unknown): {
  numericValue: number | null;
  textValue: string | null;
  rawValue: string;
} {
  if (value === null || value === undefined) {
    return { numericValue: null, textValue: null, rawValue: '' };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { numericValue: null, textValue: null, rawValue: String(value) };
    return { numericValue: value, textValue: null, rawValue: String(value) };
  }

  const rawValue = String(value).trim();
  if (!rawValue || rawValue === '-' || rawValue === '—' || rawValue.toLowerCase() === 'n/a') {
    return { numericValue: null, textValue: null, rawValue };
  }

  const stripped = rawValue.replace(/^["']+|["']+$/g, '').replace(/\s+/g, '');
  if (/^[+-]?[\d.,]+$/.test(stripped)) {
    let normalized: string;
    if (/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(stripped)) {
      normalized = stripped.replace(/,/g, '');
    } else if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(stripped)) {
      normalized = stripped.replace(/\./g, '').replace(',', '.');
    } else {
      const cleaned = stripped.replace(/[.,]+$/, '');
      const commaCount = (cleaned.match(/,/g) ?? []).length;
      const dotCount = (cleaned.match(/\./g) ?? []).length;
      if (commaCount > 0 && dotCount > 0) {
        normalized =
          cleaned.lastIndexOf('.') > cleaned.lastIndexOf(',')
            ? cleaned.replace(/,/g, '')
            : cleaned.replace(/\./g, '').replace(',', '.');
      } else if (commaCount >= 2) {
        normalized = cleaned.replace(/,/g, '');
      } else if (commaCount === 1) {
        normalized = cleaned.replace(',', '.');
      } else if (dotCount >= 2) {
        normalized = cleaned.replace(/\./g, '');
      } else {
        normalized = cleaned;
      }
    }
    const parsed = Number(normalized);
    if (Number.isFinite(parsed)) {
      return { numericValue: parsed, textValue: null, rawValue };
    }
  }

  return { numericValue: null, textValue: rawValue, rawValue };
}

function extractUnit(parameterName: string): string | null {
  const match = parameterName.match(/\(([^()]+)\)\s*$/);
  return match ? match[1].trim() : null;
}

export function extractMetadataFromFileName(fileName: string): {
  siteCode: string | null;
  periodMonth: string | null;
  periodStart: string | null;
  periodEnd: string | null;
} {
  const baseName = fileName.split(/[\\/]/).pop() ?? fileName;
  const siteMatch = baseName.match(/\b(TX-[A-Z0-9]+-[A-Z0-9]+)\b/i);
  const dateMatches = [...baseName.matchAll(/(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]);
  const monthOnlyMatch = baseName.match(/\b(\d{4}-\d{2})\b/);

  const periodStart = dateMatches[0] ?? null;
  const periodEnd = dateMatches[1] ?? dateMatches[0] ?? null;
  const periodMonth = periodStart
    ? periodStart.slice(0, 7)
    : monthOnlyMatch
      ? monthOnlyMatch[1]
      : null;

  return {
    siteCode: siteMatch ? siteMatch[1].toUpperCase() : null,
    periodMonth,
    periodStart,
    periodEnd,
  };
}

function extractCityFromHeaderRows(headerTexts: string[], siteCode: string): string {
  // 1. Format standar Mux Sendiri Row 0: "Laporan Metering — Ambon" / "Laporan Metering — Bondowoso SFN"
  for (const text of headerTexts) {
    const laporanMatch = text.match(/laporan\s+metering\s*[—–\-:]\s*([^|·•\n]+)/i);
    if (laporanMatch) {
      const cleaned = laporanMatch[1]
        .replace(/\(?\b(?:non[\s-]*)?sfn\b\)?/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned.length >= 2) return cleaned;
    }
  }

  // 2. Fallback: label Kota/Lokasi
  for (const text of headerTexts) {
    const explicit = text.match(/\b(?:kota|city|lokasi)\s*[:=-]\s*([^|·•;\n]+)/i);
    if (explicit) {
      const cleaned = explicit[1]
        .replace(/\b(?:s\/d|diekspor|exported)\b.*$/i, '')
        .replace(/\(?\b(?:non[\s-]*)?sfn\b\)?/gi, '')
        .trim();
      if (cleaned.length >= 2 && !/\d/.test(cleaned)) return cleaned;
    }
  }

  return siteCode;
}

function extractPeriodFromHeader(texts: string[]): {
  periodMonth: string | null;
  periodStart: string | null;
  periodEnd: string | null;
} {
  const joined = texts.join(' | ');
  const isoDates = [...joined.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)].map((m) => m[1]);
  if (isoDates.length > 0) {
    return {
      periodMonth: isoDates[0].slice(0, 7),
      periodStart: isoDates[0],
      periodEnd: isoDates[1] ?? isoDates[0],
    };
  }
  const monthNameRegex = new RegExp(`\\b(${Object.keys(MONTH_NAME_MAP).join('|')})\\s+(\\d{4})\\b`, 'i');
  const m = joined.match(monthNameRegex);
  if (m) {
    return { periodMonth: `${m[2]}-${MONTH_NAME_MAP[m[1].toLowerCase()]}`, periodStart: null, periodEnd: null };
  }
  return { periodMonth: null, periodStart: null, periodEnd: null };
}

function buildExpandedGrid(sheet: XLSX.WorkSheet): unknown[][] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });
  const merges = sheet['!merges'] ?? [];
  for (const merge of merges) {
    const startVal = rows[merge.s.r]?.[merge.s.c];
    if (startVal === undefined || startVal === null || startVal === '') continue;
    for (let r = merge.s.r; r <= merge.e.r; r++) {
      if (!rows[r]) rows[r] = [];
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        if (rows[r][c] === undefined || rows[r][c] === null || rows[r][c] === '') {
          rows[r][c] = startVal;
        }
      }
    }
  }
  return rows;
}

export function parseOwnMuxLogsheetBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string
): ParsedOwnMuxLogsheet {
  const warnings: string[] = [];
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  if (!workbook.SheetNames.length) {
    throw new Error(`Workbook "${fileName}" tidak memiliki worksheet.`);
  }

  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const grid = buildExpandedGrid(sheet);

  // Cari baris Waktu (WIB) (paramRowIdx) & baris EQ-... (eqRowIdx)
  let eqRowIdx = -1;
  let paramRowIdx = -1;
  const maxScan = Math.min(grid.length, 30);
  for (let r = 0; r < maxScan; r++) {
    const cells = (grid[r] ?? []).map((c) => String(c ?? '').trim());
    if (eqRowIdx === -1 && cells.some((c) => /\bEQ-[A-Z0-9_-]+/i.test(c))) {
      eqRowIdx = r;
    }
    if (paramRowIdx === -1 && cells.some((c) => /^waktu(?:\s*\(?\s*wib\s*\)?)?$/i.test(c))) {
      paramRowIdx = r;
    }
  }

  if (paramRowIdx === -1 && eqRowIdx !== -1) {
    paramRowIdx = eqRowIdx + 1;
  }
  const dataStartRowIdx = paramRowIdx !== -1 ? paramRowIdx + 1 : grid.length;

  // Kumpulkan metadata header sebelum baris EQ / param
  const metaLimit = eqRowIdx !== -1 ? eqRowIdx : paramRowIdx !== -1 ? paramRowIdx : Math.min(grid.length, 5);
  const headerTexts: string[] = [];
  for (let r = 0; r < metaLimit; r++) {
    const line = (grid[r] ?? [])
      .map((c) => String(c ?? '').trim())
      .filter(Boolean)
      .join(' | ');
    if (line) headerTexts.push(line);
  }

  const fileMeta = extractMetadataFromFileName(fileName);
  const headerSiteMatch = headerTexts.join(' ').match(/\b(TX-[A-Z0-9]+-[A-Z0-9]+)\b/i);
  const siteCode = (headerSiteMatch?.[1] ?? fileMeta.siteCode ?? 'TX-UNK-000').toUpperCase();
  const cityName = extractCityFromHeaderRows(headerTexts, siteCode);
  const isSfn =
    !/\b(?:non[\s-]*sfn|mfn)\b/i.test(headerTexts.join(' ')) &&
    /\bSFN\b/i.test([...headerTexts, fileName].join(' '));
  const rawHeaderTitle = `${siteCode} · ${cityName}${isSfn ? ' (SFN)' : ''}`;

  const headerPeriod = extractPeriodFromHeader(headerTexts);
  let periodMonth = fileMeta.periodMonth ?? headerPeriod.periodMonth ?? '';
  const periodStart = fileMeta.periodStart ?? headerPeriod.periodStart;
  const periodEnd = fileMeta.periodEnd ?? headerPeriod.periodEnd;

  // Petakan kolom berdasarkan eqRow (expanded merges + carry forward) & paramRow
  const equipmentMap = new Map<string, OwnEquipmentBlock>();
  const columnMappings: ColumnMapping[] = [];

  if (paramRowIdx !== -1) {
    const eqRow = eqRowIdx !== -1 ? (grid[eqRowIdx] ?? []) : [];
    const paramRow = grid[paramRowIdx] ?? [];
    const maxCols = Math.max(eqRow.length, paramRow.length);

    let activeBlock: OwnEquipmentBlock | null = null;
    const paramCountByEq = new Map<string, Map<string, number>>();
    let hasTs = false;

    for (let c = 0; c < maxCols; c++) {
      const rawEq = normalizeMetricLabel(String(eqRow[c] ?? ''));
      const rawParam = normalizeMetricLabel(String(paramRow[c] ?? ''));

      if (rawEq) {
        const parsedEq = parseEquipmentHeaderLabel(rawEq);
        if (parsedEq) {
          if (parsedEq.hadGluedTimestampLabel && !equipmentMap.has(parsedEq.eqCode)) {
            warnings.push(`Label "${rawEq}" dibersihkan menjadi "${parsedEq.cleanedLabel}".`);
          }
          let blk = equipmentMap.get(parsedEq.eqCode);
          if (!blk) {
            blk = {
              eqCode: parsedEq.eqCode,
              deviceModel: parsedEq.deviceModel,
              category: classifyOwnMuxCategory(parsedEq.eqCode, parsedEq.deviceModel),
              rawLabel: rawEq,
              cleanedLabel: parsedEq.cleanedLabel,
              hadGluedTimestampLabel: parsedEq.hadGluedTimestampLabel,
              parameters: [],
            };
            equipmentMap.set(parsedEq.eqCode, blk);
          }
          activeBlock = blk;
        }
      }

      if (!rawParam) {
        columnMappings.push({ colIndex: c, kind: 'ignore' });
        continue;
      }

      if (!hasTs && (/^waktu(?:\s*\(?\s*wib\s*\)?)?$/i.test(rawParam) || /^timestamp$/i.test(rawParam))) {
        hasTs = true;
        columnMappings.push({ colIndex: c, kind: 'timestamp' });
        continue;
      }
      if (/^durasi(?:\s*\([^)]*\))?$/i.test(rawParam)) {
        columnMappings.push({ colIndex: c, kind: 'duration' });
        continue;
      }
      if (/^(?:oleh|operator|petugas|pic|user)$/i.test(rawParam)) {
        columnMappings.push({ colIndex: c, kind: 'operator' });
        continue;
      }
      if (/^shift$/i.test(rawParam)) {
        columnMappings.push({ colIndex: c, kind: 'shift' });
        continue;
      }
      if (/^(?:catatan|keterangan|notes?|remarks?)$/i.test(rawParam)) {
        columnMappings.push({ colIndex: c, kind: 'notes' });
        continue;
      }

      if (activeBlock) {
        let counts = paramCountByEq.get(activeBlock.eqCode);
        if (!counts) {
          counts = new Map();
          paramCountByEq.set(activeBlock.eqCode, counts);
        }
        const prev = counts.get(rawParam) ?? 0;
        counts.set(rawParam, prev + 1);
        const uniqueParam = prev === 0 ? rawParam : `${rawParam} (${prev + 1})`;
        activeBlock.parameters.push(uniqueParam);

        columnMappings.push({
          colIndex: c,
          kind: 'meter',
          eqCode: activeBlock.eqCode,
          deviceModel: activeBlock.deviceModel,
          category: activeBlock.category,
          parameterName: uniqueParam,
          unit: extractUnit(rawParam),
        });
      } else {
        columnMappings.push({ colIndex: c, kind: 'ignore' });
      }
    }

    // Refine kategori perangkat yang masih OTHER dengan parameter aktualnya
    for (const blk of equipmentMap.values()) {
      if (blk.category === 'OTHER') {
        blk.category = classifyOwnMuxCategory(blk.eqCode, blk.deviceModel, blk.parameters);
      }
    }
    for (const m of columnMappings) {
      if (m.kind === 'meter' && m.eqCode) {
        m.category = equipmentMap.get(m.eqCode)?.category ?? 'OTHER';
      }
    }
  }

  const tsCol = columnMappings.find((m) => m.kind === 'timestamp')?.colIndex ?? 0;
  const durCol = columnMappings.find((m) => m.kind === 'duration')?.colIndex;
  const opCol = columnMappings.find((m) => m.kind === 'operator')?.colIndex;
  const shiftCol = columnMappings.find((m) => m.kind === 'shift')?.colIndex;
  const notesCol = columnMappings.find((m) => m.kind === 'notes')?.colIndex;
  const meterCols = columnMappings.filter((m) => m.kind === 'meter');

  const walkaroundMap = new Map<string, ParsedOwnWalkaroundLog>();
  const readingMap = new Map<string, ParsedOwnMeterReading>();

  for (let r = dataStartRowIdx; r < grid.length; r++) {
    const row = grid[r] ?? [];
    if (row.every((cell) => String(cell ?? '').trim() === '')) continue;

    const normalizedIso = normalizeWibTimestamp(row[tsCol]);
    if (!normalizedIso) continue;

    if (!periodMonth) {
      periodMonth = normalizedIso.slice(0, 7);
    }
    const rowPeriod = periodMonth || normalizedIso.slice(0, 7);
    const durVal = durCol !== undefined ? normalizeNumericValue(row[durCol]).numericValue : null;

    walkaroundMap.set(`${siteCode}::${normalizedIso}`, {
      siteCode,
      periodMonth: rowPeriod,
      loggedAt: normalizedIso,
      rawTimestamp: String(row[tsCol] ?? '').trim(),
      durationMinutes: durVal,
      operatorName: opCol !== undefined ? String(row[opCol] ?? '').trim() || null : null,
      shift: shiftCol !== undefined ? String(row[shiftCol] ?? '').trim() || null : null,
      notes: notesCol !== undefined ? String(row[notesCol] ?? '').trim() || null : null,
      rowNumber: r + 1,
    });

    for (const col of meterCols) {
      const { numericValue, textValue, rawValue } = normalizeNumericValue(row[col.colIndex]);
      if (numericValue === null && textValue === null) continue;

      const eqCode = col.eqCode!;
      const parameterName = col.parameterName!;
      const sanity = evaluateMetricSanity(parameterName, numericValue, col.unit ?? null);
      readingMap.set(`${siteCode}::${normalizedIso}::${eqCode}::${parameterName}`, {
        siteCode,
        periodMonth: rowPeriod,
        loggedAt: normalizedIso,
        eqCode,
        deviceModel: col.deviceModel ?? '',
        category: col.category ?? 'OTHER',
        parameterName,
        unit: col.unit ?? null,
        numericValue,
        cleanValue: sanity.cleanValue,
        isOutlier: sanity.isOutlier,
        outlierReason: sanity.reason,
        textValue,
        rawValue,
      });
    }
  }

  if (!periodMonth) {
    const now = new Date();
    periodMonth = `${now.getFullYear()}-${PAD2(now.getMonth() + 1)}`;
  }

  const walkaroundLogs = Array.from(walkaroundMap.values());
  const meterReadings = Array.from(readingMap.values());
  const equipmentBlocks = Array.from(equipmentMap.values());
  const outlierCount = meterReadings.reduce((acc, r) => acc + (r.isOutlier ? 1 : 0), 0);
  const status: 'completed' | 'empty' = walkaroundLogs.length === 0 ? 'empty' : 'completed';

  if (status === 'empty') {
    warnings.push(`File ${siteCode} memiliki 0 baris walkaround; dicatat dengan status "empty".`);
  }
  if (outlierCount > 0) {
    warnings.push(
      `Terdeteksi ${outlierCount} nilai outlier di luar rentang wajar (ditandai is_outlier=true; nilai asli tetap disimpan di raw_value).`
    );
  }

  return {
    fileName,
    sheetName,
    siteCode,
    cityName,
    isSfn,
    rawHeaderTitle,
    periodMonth,
    periodStart,
    periodEnd,
    status,
    equipmentBlocks,
    walkaroundLogs,
    meterReadings,
    totalRows: walkaroundLogs.length,
    totalReadings: meterReadings.length,
    outlierCount,
    warnings,
  };
}
