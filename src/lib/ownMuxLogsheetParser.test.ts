import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  classifyOwnMuxCategory,
  convertTxPowerToWatts,
  evaluateMetricSanity,
  getTxForwardPowerPriority,
  isExcludedOwnMuxSite,
  normalizeNumericValue,
  normalizeWibTimestamp,
  parseOwnMuxLogsheetBuffer,
} from './ownMuxLogsheetParser';

describe('classifyOwnMuxCategory', () => {
  it('classifies all 7 Own Mux equipment categories accurately', () => {
    expect(classifyOwnMuxCategory('EQ-AMB-TX-MAIN-001', 'SYES SLIM5-01/UHF-PCM')).toBe('TX');
    expect(classifyOwnMuxCategory('EQ-BDG-TX-MAIN-001', 'Rohde & Schwarz THU9 EVO (10 kW)')).toBe('TX');
    expect(classifyOwnMuxCategory('EQ-82850CFCCE77', 'Dexing NDS3107C')).toBe('MUX');
    expect(classifyOwnMuxCategory('EQ-6DD8EF2C2AFB', 'Dexing NDS2342')).toBe('ENCODER');
    expect(classifyOwnMuxCategory('EQ-361F766851F9', 'Dexing NDS3975C')).toBe('IRD');
    expect(classifyOwnMuxCategory('EQ-AMB-UPS-MAIN-001', 'Gtech Supreme Plus')).toBe('UPS');
    expect(classifyOwnMuxCategory('EQ-BJM-GEN-MAIN-001', 'Komatsu EGS 380-6')).toBe('GENSET');
    expect(classifyOwnMuxCategory('EQ-AMB-PLN-MAIN-001', 'PLN 3 phase')).toBe('PLN');
  });
});

describe('normalizeWibTimestamp & normalizeNumericValue', () => {
  it('normalizes WIB timestamps and TOMS numbers cleanly', () => {
    expect(normalizeWibTimestamp('1/11/2026, 07.49.20')).toBe('2026-11-01T07:49:20+07:00');
    expect(normalizeNumericValue('"3,161."').numericValue).toBe(3.161);
    expect(normalizeNumericValue('73.').numericValue).toBe(73);
    expect(normalizeNumericValue('18.25').numericValue).toBe(18.25);
  });
});

describe('parseOwnMuxLogsheetBuffer', () => {
  it('parses Laporan Metering header, SFN flag, merged EQ blocks across categories, and duration', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Laporan Metering — Bondowoso SFN'],
      ['TX-BDW-001 · 2026-11-01 s/d 2026-11-29 · 1 baris · diekspor 30/11/2026'],
      [
        '',
        '',
        '',
        'EQ-1 · Dexing NDS3107C',
        '',
        'EQ-BDW-TX-MAIN-001 · SYES SLIM5-01/UHF-PCM',
        '',
        'EQ-BDW-PLN-MAIN-001 · PLN 3 phase',
      ],
      [
        'Waktu (WIB)',
        'Durasi (menit)',
        'Oleh',
        'Output Bitrate (mbps)',
        'Device Status (Normal/Warning/Fault)',
        'Forward Power (W)',
        'Room Temp (°C)',
        'KWH Meter LWBP',
      ],
      ['1/11/2026, 07.49.20', 12, 'operator1', '32,100.', 'Normal', 2500, 26.5, 14500],
    ]);
    ws['!merges'] = [
      { s: { r: 2, c: 3 }, e: { r: 2, c: 4 } },
      { s: { r: 2, c: 5 }, e: { r: 2, c: 6 } },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;

    const parsed = parseOwnMuxLogsheetBuffer(buf, 'logsheet_TX-BDW-001_2026-11-01_2026-11-29.xlsx');
    expect(parsed.siteCode).toBe('TX-BDW-001');
    expect(parsed.cityName).toBe('Bondowoso');
    expect(parsed.isSfn).toBe(true);
    expect(parsed.periodMonth).toBe('2026-11');
    expect(parsed.status).toBe('completed');
    expect(parsed.walkaroundLogs[0].durationMinutes).toBe(12);
    expect(parsed.walkaroundLogs[0].operatorName).toBe('operator1');
    expect(parsed.equipmentBlocks.map((b) => b.category)).toEqual(['MUX', 'TX', 'PLN']);
    expect(parsed.totalReadings).toBe(5);
  });
});

describe('TX Fwd Avg priority mapping & Kendari exclusion', () => {
  it('enforces priority 1 Combine/Combined Output Power > 2 Forward Power > 3 Output Power and ignores generic Output labels', () => {
    expect(getTxForwardPowerPriority('Combine Output Power (kW)')).toBe(1);
    expect(getTxForwardPowerPriority('  combined   output  power (W) ')).toBe(1);
    expect(getTxForwardPowerPriority('Forward Power (kW)')).toBe(2);
    expect(getTxForwardPowerPriority('Forward power (W)')).toBe(2);
    expect(getTxForwardPowerPriority('Output Power (W)')).toBe(3);
    expect(getTxForwardPowerPriority('Output   power (kW)')).toBe(3);

    // Must NOT match non-power or per-PA/per-TX sub-labels
    expect(getTxForwardPowerPriority('Exciter Output (%)')).toBeNull();
    expect(getTxForwardPowerPriority('PA-1 Output (W)')).toBeNull();
    expect(getTxForwardPowerPriority('Output Bitrate (mbps)')).toBeNull();
    expect(getTxForwardPowerPriority('TX A Output Power (kW)')).toBeNull();
    expect(getTxForwardPowerPriority('Exciter Forward Power (dBm)')).toBeNull();
  });

  it('converts kW to Watts accurately', () => {
    expect(convertTxPowerToWatts(20.19, 'Combine Output Power (kW)', 'kW')).toBe(20190);
    expect(convertTxPowerToWatts(2.16, 'Forward Power (kW)', 'kW')).toBe(2160);
    expect(convertTxPowerToWatts(816, 'Output Power (W)', 'W')).toBe(816);
  });

  it('excludes Kendari (TX-KND) from Own Mux', () => {
    expect(isExcludedOwnMuxSite('TX-KND-001', 'Kendari')).toBe(true);
    expect(isExcludedOwnMuxSite('TX-XXX-001', 'Kendari')).toBe(true);
    expect(isExcludedOwnMuxSite('TX-SBY-001', 'Surabaya')).toBe(false);
  });

  it('flags C/N outside 0-45 dB and Signal Quality > 100% as outliers in Own Mux parser', () => {
    expect(evaluateMetricSanity('C/N (dB)', 18.2, 'dB').isOutlier).toBe(false);
    const badCn = evaluateMetricSanity('C/N (dB)', 1520, 'dB');
    expect(badCn.isOutlier).toBe(true);
    expect(badCn.cleanValue).toBeNull();

    const badSq = evaluateMetricSanity('Signal Quality (%)', 145, '%');
    expect(badSq.isOutlier).toBe(true);
    expect(badSq.cleanValue).toBeNull();
  });
});
