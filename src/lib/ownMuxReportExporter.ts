import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import PptxGenJS from 'pptxgenjs';
import {
  formatWibDateTime,
  type OwnDashboardAnalyticsResult,
  type OwnFreshnessMetadata,
  type OwnSiteExecutiveReport,
} from './ownMuxAnalyticsService';

export interface OwnReportContext {
  periodMonth: string;
  cityName: string;
  siteCode: string;
  category: string;
  equipmentLabel: string;
  freshness?: OwnFreshnessMetadata | null;
  includeOutliers?: boolean;
}

// Palet warna persis mengikuti `Analisa_Peralatan Operasional Stasiun Transmisi_Jakarta.pptx`
const THEME = {
  headerNavy: '0F172A',
  bgCanvas: 'F8FAFC',
  white: 'FFFFFF',
  border: 'E2E8F0',
  inkDark: '0F172A',
  inkBody: '1E293B',
  inkMuted: '64748B',
  subtitleLight: '94A3B8',
  emerald: '10B981',
  blue: '2563EB',
  orange: 'F59E0B',
  red: 'EF4444',
  purple: '7C3AED',
};

export function sanitizeReportText(text: string): string {
  return text
    .replace(/\$\$?/g, '')
    .replace(/\\rightarrow|\\to/g, '->')
    .replace(/[·•—–]/g, '-')
    .replace(/→/g, '->')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[°⁰]/g, ' deg ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmt(val: number | null | undefined, suffix = ''): string {
  if (val === null || val === undefined) return '-';
  return `${val.toLocaleString('id-ID')}${suffix}`;
}

function downsample<T>(items: T[], maxPoints = 28): T[] {
  if (items.length <= maxPoints) return items;
  const step = Math.ceil(items.length / maxPoints);
  return items.filter((_, idx) => idx % step === 0);
}

/** Header bar gelap full-width bergaya slide Jakarta (#0F172A) */
function addJakartaHeader(slide: PptxGenJS.Slide, title: string, subtitle: string) {
  slide.background = { color: THEME.bgCanvas };
  slide.addShape('rect', {
    x: 0,
    y: 0,
    w: 13.33,
    h: 1.15,
    fill: { color: THEME.headerNavy },
  });
  slide.addText(sanitizeReportText(title), {
    x: 0.55,
    y: 0.16,
    w: 12.2,
    h: 0.52,
    fontSize: 24,
    bold: true,
    color: THEME.white,
  });
  slide.addText(sanitizeReportText(subtitle), {
    x: 0.55,
    y: 0.68,
    w: 12.2,
    h: 0.36,
    fontSize: 10.5,
    color: THEME.subtitleLight,
  });
}

/** Kotak narasi temuan di bagian bawah slide dengan garis aksen hijau (#10B981) di kiri */
function addBottomInsightBox(slide: PptxGenJS.Slide, text: string) {
  slide.addShape('rect', {
    x: 0.55,
    y: 5.88,
    w: 12.23,
    h: 1.25,
    fill: { color: THEME.white },
    line: { color: THEME.border, pt: 0.8 },
  });
  slide.addShape('rect', {
    x: 0.55,
    y: 5.88,
    w: 0.09,
    h: 1.25,
    fill: { color: THEME.emerald },
  });
  slide.addText(sanitizeReportText(text), {
    x: 0.8,
    y: 5.98,
    w: 11.82,
    h: 1.05,
    fontSize: 10.5,
    color: THEME.inkBody,
    valign: 'middle',
  });
}

/**
 * Export laporan analisa Mux Sendiri ke format PDF rapi (tanpa notasi mentah/LaTeX).
 */
export function exportOwnMuxToPdf(
  analytics: OwnDashboardAnalyticsResult,
  ctx: OwnReportContext
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const { kpi, infraSummary } = analytics;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Analisa Peralatan Operasional Stasiun Transmisi (Mux Sendiri)', 14, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    sanitizeReportText(
      `Periode: ${ctx.periodMonth} | Kota: ${ctx.cityName} | Site: ${ctx.siteCode} | Kategori: ${ctx.category} | Perangkat: ${ctx.equipmentLabel}`
    ),
    14,
    17
  );
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    sanitizeReportText(
      `Last Uploaded: ${ctx.freshness?.lastUploadedAt ? `${formatWibDateTime(ctx.freshness.lastUploadedAt)} WIB` : '-'} | Source: ${ctx.freshness?.sourceFilename ?? '-'} | Rows: ${ctx.freshness?.rowCount ?? kpi.walkaroundLogs} | Outliers: ${analytics.outliers.length} (${ctx.includeOutliers ? 'Include Outlier' : 'Clean Value'})`
    ),
    14,
    24
  );

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Ringkasan KPI Operasional & Infrastruktur (TX, MUX, IRD, Encoder, Cooling, UPS, Genset, PLN)', 14, 38);

  autoTable(doc, {
    startY: 42,
    margin: { left: 14, right: 14 },
    head: [['Subsistem / Metrik', `Nilai (${ctx.periodMonth})`]],
    body: [
      ['Walkaround Logs', fmt(kpi.walkaroundLogs)],
      ['TX Forward Power Avg / Median (Min-Max) / Reflected Max / Max Temp', `${fmt(kpi.txForwardPowerAvg, ' W')} / Med ${fmt(kpi.txForwardPowerMedian, ' W')} (${fmt(kpi.txForwardPowerMin)}-${fmt(kpi.txForwardPowerMax)}) / Ref ${fmt(kpi.txReflectedPowerMax)} / ${fmt(kpi.txMaxTemp, ' deg C')}`],
      ['Pendingin TX: Inlet / Outlet / Room Temp Avg / Pressure Avg', `${fmt(infraSummary.cooling.inletTempAvg, ' C')} / ${fmt(infraSummary.cooling.outletTempAvg, ' C')} / ${fmt(infraSummary.cooling.roomTempAvg, ' C')} / ${fmt(infraSummary.cooling.pressureAvg, ' bar')}`],
      ['IRD: C/N Avg / Med (Min-Max) / Signal Quality Avg / Med (Min-Max)', `${fmt(kpi.cnAvg, ' dB')} / Med ${fmt(kpi.cnMedian, ' dB')} (${fmt(kpi.cnMin)}-${fmt(kpi.cnMax)}) | SQ ${fmt(kpi.signalQualityAvg, '%')} / Med ${fmt(kpi.signalQualityMedian, '%')} (${fmt(kpi.signalQualityMin)}-${fmt(kpi.signalQualityMax)}%)`],
      ['Encoder & MUX: Bitrate Avg / Unlock / Alarm / V-A NOK / MUX Fault', `${fmt(kpi.muxBitrateAvg, ' Mbps')} / ${kpi.totalUnlock} / ${kpi.totalEncoderAlarm} / ${kpi.totalVideoAudioNok} / ${kpi.muxFaultCount}`],
      ['UPS: Output Volt Avg / Battery Bus Avg / Freq (Min-Max) / Load Avg', `${fmt(infraSummary.ups.outputVoltAvg, ' V')} / ${fmt(infraSummary.ups.batteryVoltAvg, ' V')} / ${fmt(infraSummary.ups.freqMin)}-${fmt(infraSummary.ups.freqMax)} Hz / ${fmt(infraSummary.ups.loadAvg, ' kVA')}`],
      ['Genset: Stock BBM Min / Running Hours Max / Engine Temp Max', `${fmt(infraSummary.genset.bbmMin, ' L')} / ${fmt(infraSummary.genset.runningHoursMax, ' Jam')} / ${fmt(infraSummary.genset.engineTempMax, ' C')}`],
      ['PLN: Pemakaian LWBP (Delta) / WBP (Delta) / Pembacaan Statis', `${fmt(infraSummary.pln.lwbpDelta, ' kWh')} / ${fmt(infraSummary.pln.wbpDelta, ' kWh')} / ${infraSummary.pln.staticRepeatCount}x berulang`],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.3 },
  });

  doc.addPage();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Status Kesehatan & Rekomendasi Teknis per Site', 14, 15);

  autoTable(doc, {
    startY: 20,
    margin: { left: 14, right: 14 },
    head: [['Site', 'Kota', 'Status', 'Logs', 'TX Pwd', 'TX Temp', 'C/N', 'SQ', 'Unlock/Alarm', 'Rekomendasi']],
    body: analytics.siteRecommendations.map((s) => [
      s.siteCode,
      sanitizeReportText(s.cityName),
      s.healthStatus.toUpperCase(),
      String(s.walkaroundCount),
      fmt(s.txForwardAvg, 'W'),
      fmt(s.txMaxTemp, 'C'),
      fmt(s.cnAvg, 'dB'),
      fmt(s.signalQualityAvg, '%'),
      `${s.unlockCount}/${s.alarmCount}`,
      sanitizeReportText(s.recommendations.join(' | ')),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 2, overflow: 'linebreak' },
    columnStyles: { 9: { cellWidth: 105 } },
  });

  if (analytics.anomalies.length > 0) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(
      `3. Kualitas Data & Daftar Anomali (${Math.min(analytics.anomalies.length, 80)} dari ${analytics.anomalies.length})`,
      14,
      15
    );
    autoTable(doc, {
      startY: 20,
      margin: { left: 14, right: 14 },
      head: [['Waktu WIB', 'Site', 'Kategori', 'Perangkat', 'Tipe', 'Parameter', 'Nilai', 'Catatan']],
      body: analytics.anomalies.slice(0, 80).map((a) => [
        a.wibTime,
        `${a.siteCode} (${sanitizeReportText(a.cityName)})`,
        a.category,
        sanitizeReportText(a.eqCode),
        sanitizeReportText(a.anomalyType),
        sanitizeReportText(a.parameterName),
        sanitizeReportText(a.valueDisplay),
        sanitizeReportText(a.note),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
      styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 2 },
    });
  }

  const safeSite = ctx.siteCode === 'ALL' ? 'ALL-SITES' : ctx.siteCode;
  doc.save(`Analisa_Peralatan_Operasional_${safeSite}_${ctx.periodMonth}.pdf`);
}

/**
 * Membangun Deck bergaya persis `Analisa_Peralatan Operasional Stasiun Transmisi_Jakarta.pptx`:
 * - Slide 1: Header Navy + 4 Kartu KPI Emerald + Temuan Utama
 * - Slide 2: IRD: C/N & Signal Quality (2 grafik berdampingan + box insight hijau di bawah)
 * - Slide 3: IRD: Signal Strength & Kejadian Harian (2 grafik + box insight)
 * - Slide 4: Transmitter: Forward & Reflected Power (2 grafik + box insight)
 * - Slide 5: Transmitter: Sistem Pendingin & Suhu Ruang (2 grafik + box insight)
 * - Slide 6: UPS: Tegangan Output, Battery Bus & Load (2 grafik + box insight, jika ada data UPS)
 * - Slide 7: Genset & PLN: Stock BBM, Running Hours & KWH (2 grafik + box insight, jika ada data Genset/PLN)
 * - Slide Akhir: Kualitas Data & Rekomendasi (Tabel dark-navy + bullet Rekomendasi)
 */
function buildJakartaStyleSiteDeck(
  pptx: PptxGenJS,
  exec: OwnSiteExecutiveReport,
  analytics: OwnDashboardAnalyticsResult,
  ctx: OwnReportContext
) {
  const { infraSummary } = analytics;
  const siteRec = analytics.siteRecommendations.find((s) => s.siteCode === exec.siteCode);
  const siteAnom = analytics.anomalies.filter((a) => a.siteCode === exec.siteCode);

  const equipmentSummaryLine = [
    exec.ird.models.length ? `IRD ${exec.ird.models.slice(0, 2).join(' & ')}` : null,
    exec.encoder.models.length ? `Encoder ${exec.encoder.models[0]}` : null,
    exec.mux.models.length ? `MUX ${exec.mux.models[0]}` : null,
    exec.tx.models.length ? `TX ${exec.tx.models[0]}` : null,
  ]
    .filter(Boolean)
    .join(' - ');

  // -------------------------------------------------------------------------
  // SLIDE 1: RINGKASAN UTAMA (4 Kartu KPI Hijau + Temuan Utama)
  // -------------------------------------------------------------------------
  const s1 = pptx.addSlide();
  const freshnessSub = `Last Uploaded: ${ctx.freshness?.lastUploadedAt ? `${formatWibDateTime(ctx.freshness.lastUploadedAt)} WIB` : '-'} | Source: ${ctx.freshness?.sourceFilename ?? '-'} | Rows: ${ctx.freshness?.rowCount ?? exec.walkaroundCount} | Outliers: ${analytics.outliers.length} (${ctx.includeOutliers ? 'Include Outlier' : 'Clean Value'})`;
  addJakartaHeader(
    s1,
    `Analisa Peralatan Operasional Stasiun Transmisi ${exec.cityName}`,
    `${exec.cityName} - ${exec.siteCode}${exec.isSfn ? ' (SFN)' : ''} - ${exec.dateStart ?? ctx.periodMonth} s/d ${exec.dateEnd ?? ctx.periodMonth} - ${equipmentSummaryLine || 'TOMS'} | ${freshnessSub}`
  );

  const txFwdDisplay =
    exec.tx.forwardAvg !== null
      ? exec.tx.forwardAvg >= 1000
        ? `${(exec.tx.forwardAvg / 1000).toFixed(2)} kW`
        : `${exec.tx.forwardAvg} W`
      : '-';

  const kpiCards = [
    {
      value: exec.ird.cnAvg !== null ? `${exec.ird.cnAvg} dB` : '-',
      caption: `C/N IRD Avg (SQ ${fmt(exec.ird.sqAvg, '%')})`,
    },
    {
      value:
        exec.mux.bitrateAvg !== null
          ? `${exec.mux.bitrateAvg} Mbps`
          : exec.encoder.bitrateMax !== null
            ? `${exec.encoder.bitrateMax} Mbps`
            : '-',
      caption: `Output Bitrate MUX / Encoder`,
    },
    {
      value: txFwdDisplay,
      caption: `Forward Power TX (Temp max ${fmt(exec.tx.tempMax, ' deg C')})`,
    },
    {
      value: `${exec.overallHealthPct}%`,
      caption: `Kesehatan Site (${siteRec?.healthStatus.toUpperCase() ?? 'NORMAL'} - ${siteAnom.length} anomali)`,
    },
  ];

  kpiCards.forEach((c, idx) => {
    const cw = 2.88;
    const cx = 0.55 + idx * (cw + 0.24);
    s1.addShape('roundRect', {
      x: cx,
      y: 1.48,
      w: cw,
      h: 1.48,
      fill: { color: THEME.white },
      line: { color: THEME.border, pt: 1 },
    });
    s1.addText(c.value, {
      x: cx + 0.15,
      y: 1.66,
      w: cw - 0.3,
      h: 0.62,
      fontSize: 25,
      bold: true,
      color: THEME.emerald,
      align: 'center',
    });
    s1.addText(sanitizeReportText(c.caption), {
      x: cx + 0.15,
      y: 2.34,
      w: cw - 0.3,
      h: 0.45,
      fontSize: 9.5,
      color: THEME.inkMuted,
      align: 'center',
    });
  });

  s1.addText('Temuan Utama', {
    x: 0.55,
    y: 3.3,
    w: 12.2,
    h: 0.4,
    fontSize: 16,
    bold: true,
    color: THEME.inkDark,
  });

  const findings = [
    `IRD: ${exec.ird.summary}`,
    `Encoder/Mux: ${exec.encoder.summary} ${exec.mux.present ? `| MUX: ${exec.mux.summary}` : ''}`,
    `Transmitter & Pendingin: ${exec.tx.summary}${infraSummary.cooling.roomTempAvg !== null ? ` Suhu ruang rata-rata ${infraSummary.cooling.roomTempAvg} deg C (max ${infraSummary.cooling.roomTempMax} deg C), tekanan pendingin ${infraSummary.cooling.pressureAvg ?? '-'} bar.` : ''}`,
    `Infrastruktur Daya (UPS/Genset/PLN): UPS ${exec.ups.summary} ${exec.plnGenset.summary}`,
    `Kualitas Data: ${siteAnom.length} temuan anomali tercatat pada ${exec.walkaroundCount} baris log${exec.calendarGapDays > 0 ? ` (gap kalender ${exec.calendarGapDays} hari)` : ''}; detail lengkap lihat slide terakhir.`,
  ];

  s1.addText(
    findings.map((f) => `-  ${sanitizeReportText(f)}`).join('\n\n'),
    {
      x: 0.65,
      y: 3.78,
      w: 12.1,
      h: 3.3,
      fontSize: 11.5,
      color: THEME.inkBody,
      valign: 'top',
    }
  );

  // -------------------------------------------------------------------------
  // SLIDE 2: IRD — C/N & Signal Quality (Dual Line Chart)
  // -------------------------------------------------------------------------
  const irdSample = downsample(analytics.irdTrend, 26);
  if (irdSample.length > 0) {
    const s2 = pptx.addSlide();
    addJakartaHeader(
      s2,
      'IRD: C/N & Signal Quality',
      `${exec.ird.models.join(', ') || 'Unit IRD'} - ${irdSample.length} titik waktu terpantau`
    );

    s2.addText('C/N (dB)', { x: 0.55, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    s2.addChart(
      pptx.ChartType.line,
      [{ name: 'C/N (dB)', labels: irdSample.map((p) => p.tsLabel), values: irdSample.map((p) => p.cn ?? 0) }],
      {
        x: 0.55,
        y: 1.65,
        w: 6.0,
        h: 4.0,
        showLegend: true,
        legendPos: 'b',
        chartColors: [THEME.blue],
        lineSize: 2,
        catAxisLabelFontSize: 7.5,
        valAxisLabelFontSize: 8.5,
      }
    );

    s2.addText('Signal Quality (%)', { x: 6.78, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    s2.addChart(
      pptx.ChartType.line,
      [{ name: 'Signal Quality (%)', labels: irdSample.map((p) => p.tsLabel), values: irdSample.map((p) => p.signalQuality ?? 0) }],
      {
        x: 6.78,
        y: 1.65,
        w: 6.0,
        h: 4.0,
        showLegend: true,
        legendPos: 'b',
        chartColors: [THEME.orange],
        lineSize: 2,
        catAxisLabelFontSize: 7.5,
        valAxisLabelFontSize: 8.5,
      }
    );

    addBottomInsightBox(
      s2,
      `C/N rata-rata ${fmt(exec.ird.cnAvg, ' dB')} (rentang ${fmt(exec.ird.cnMin)} - ${fmt(exec.ird.cnMax)} dB); Signal Quality rata-rata ${fmt(exec.ird.sqAvg, '%')}. Kejadian Video/Audio NOK (=2): ${exec.ird.vaNokCount}x. ${exec.ird.cnAvg !== null && exec.ird.cnAvg >= 12 ? 'Margin penerimaan satelit stabil dan aman terhadap redaman hujan.' : 'Perlu pemantauan pointing antena parabola & LNB untuk menjaga margin C/N.'}`
    );
  }

  // -------------------------------------------------------------------------
  // SLIDE 3: IRD Signal Strength & Distribusi Gangguan Harian
  // -------------------------------------------------------------------------
  if (irdSample.length > 0 || analytics.dailyEvents.length > 0) {
    const s3 = pptx.addSlide();
    addJakartaHeader(
      s3,
      'IRD Signal Strength & Distribusi Gangguan Harian',
      `Level sinyal penerimaan dan rekap kejadian Unlock, Alarm, V/A NOK, TX/UPS per hari`
    );

    if (irdSample.length > 0) {
      s3.addText('Signal Strength (%)', { x: 0.55, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
      s3.addChart(
        pptx.ChartType.line,
        [{ name: 'Signal Strength (%)', labels: irdSample.map((p) => p.tsLabel), values: irdSample.map((p) => p.signalStrength ?? 0) }],
        {
          x: 0.55,
          y: 1.65,
          w: 6.0,
          h: 4.0,
          showLegend: true,
          legendPos: 'b',
          chartColors: [THEME.emerald],
          lineSize: 2,
          catAxisLabelFontSize: 7.5,
          valAxisLabelFontSize: 8.5,
        }
      );
    }

    const evSample = analytics.dailyEvents.slice(0, 20);
    s3.addText('Kejadian Gangguan per Hari', { x: 6.78, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    if (evSample.length > 0) {
      s3.addChart(
        pptx.ChartType.bar,
        [
          { name: 'Unlock', labels: evSample.map((d) => d.dateLabel.slice(5)), values: evSample.map((d) => d.unlock) },
          { name: 'Alarm/NOK', labels: evSample.map((d) => d.dateLabel.slice(5)), values: evSample.map((d) => d.encoderAlarm + d.videoAudioNok) },
          { name: 'TX/Infra', labels: evSample.map((d) => d.dateLabel.slice(5)), values: evSample.map((d) => d.txMuxPowerIssue) },
        ],
        {
          x: 6.78,
          y: 1.65,
          w: 6.0,
          h: 4.0,
          barGrouping: 'stacked',
          showLegend: true,
          legendPos: 'b',
          chartColors: [THEME.orange, THEME.red, THEME.blue],
          catAxisLabelFontSize: 7.5,
          valAxisLabelFontSize: 8.5,
        }
      );
    } else {
      s3.addShape('roundRect', { x: 6.78, y: 2.2, w: 6.0, h: 2.2, fill: { color: THEME.white }, line: { color: THEME.border, pt: 1 } });
      s3.addText('0 Kejadian Unlock / Alarm / Gangguan Harian', {
        x: 6.95,
        y: 2.95,
        w: 5.65,
        h: 0.6,
        fontSize: 13,
        bold: true,
        color: THEME.emerald,
        align: 'center',
      });
    }

    addBottomInsightBox(
      s3,
      `Encoder Unlock (=1): ${exec.encoder.unlockCount}x, Encoder Alarm (=2): ${exec.encoder.alarmCount}x, Video/Audio NOK (=2): ${exec.ird.vaNokCount}x, MUX Fault: ${exec.mux.faultCount}x. ${exec.encoder.unlockCount === 0 && exec.encoder.alarmCount === 0 ? 'Rantai siaran digital headend berjalan stabil tanpa gangguan alarm maupun unlock.' : 'Terdapat kejadian gangguan terdeteksi; lihat slide Kualitas Data & Rekomendasi untuk detail waktu dan penanganan.'}`
    );
  }

  // -------------------------------------------------------------------------
  // SLIDE 4: TRANSMITTER — Forward & Reflected Power (Dual Line Chart)
  // -------------------------------------------------------------------------
  const txSample = downsample(analytics.txTrend, 26);
  if (txSample.length > 0) {
    const s4 = pptx.addSlide();
    addJakartaHeader(
      s4,
      'Transmitter: Forward & Reflected Power',
      `${exec.tx.models.join(', ') || 'Pemancar Utama'} - ${txSample.length} titik pembacaan`
    );

    s4.addText('Forward Power (W)', { x: 0.55, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    s4.addChart(
      pptx.ChartType.line,
      [{ name: 'Forward Power (W)', labels: txSample.map((p) => p.tsLabel), values: txSample.map((p) => p.forwardPower ?? 0) }],
      {
        x: 0.55,
        y: 1.65,
        w: 6.0,
        h: 4.0,
        showLegend: true,
        legendPos: 'b',
        chartColors: [THEME.emerald],
        lineSize: 2,
        catAxisLabelFontSize: 7.5,
        valAxisLabelFontSize: 8.5,
      }
    );

    s4.addText('Reflected Power', { x: 6.78, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    s4.addChart(
      pptx.ChartType.line,
      [{ name: 'Reflected Power', labels: txSample.map((p) => p.tsLabel), values: txSample.map((p) => p.reflectedPower ?? 0) }],
      {
        x: 6.78,
        y: 1.65,
        w: 6.0,
        h: 4.0,
        showLegend: true,
        legendPos: 'b',
        chartColors: [THEME.red],
        lineSize: 2,
        catAxisLabelFontSize: 7.5,
        valAxisLabelFontSize: 8.5,
      }
    );

    addBottomInsightBox(
      s4,
      `Forward Power rata-rata ${fmt(exec.tx.forwardAvg, ' W')} (rentang ${fmt(exec.tx.forwardMin)} - ${fmt(exec.tx.forwardMax)} W). Reflected Power maksimum tercatat ${fmt(exec.tx.reflectedMax)}. Suhu maksimum perangkat TX: ${fmt(exec.tx.tempMax, ' deg C')}.`
    );
  }

  // -------------------------------------------------------------------------
  // SLIDE 5: PENDINGIN / COOLING SYSTEM & SUHU RUANG TX
  // -------------------------------------------------------------------------
  const coolSample = downsample(analytics.coolingTrend, 26);
  if (coolSample.length > 0 || txSample.length > 0) {
    const s5 = pptx.addSlide();
    addJakartaHeader(
      s5,
      'Transmitter: Sistem Pendingin & Suhu Ruang',
      `Inlet/Outlet/Room Temperature (deg C) dan Cooling Pressure (bar)`
    );

    const tempSource = coolSample.length > 0 ? coolSample : txSample;
    s5.addText('Tren Suhu Pendingin & Ruangan (deg C)', { x: 0.55, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    s5.addChart(
      pptx.ChartType.line,
      coolSample.length > 0
        ? [
            { name: 'Inlet (deg C)', labels: coolSample.map((p) => p.tsLabel), values: coolSample.map((p) => p.inletTemp ?? 0) },
            { name: 'Outlet (deg C)', labels: coolSample.map((p) => p.tsLabel), values: coolSample.map((p) => p.outletTemp ?? 0) },
            { name: 'Room (deg C)', labels: coolSample.map((p) => p.tsLabel), values: coolSample.map((p) => p.roomTemp ?? 0) },
          ]
        : [
            { name: 'Max TX Temp (deg C)', labels: tempSource.map((p) => p.tsLabel), values: txSample.map((p) => p.maxTemp ?? 0) },
          ],
      {
        x: 0.55,
        y: 1.65,
        w: 6.0,
        h: 4.0,
        showLegend: true,
        legendPos: 'b',
        chartColors: [THEME.blue, THEME.orange, THEME.emerald],
        lineSize: 2,
        catAxisLabelFontSize: 7.5,
        valAxisLabelFontSize: 8.5,
      }
    );

    s5.addText('Cooling Pressure (bar)', { x: 6.78, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    if (coolSample.some((p) => p.coolingPressure !== null)) {
      s5.addChart(
        pptx.ChartType.line,
        [{ name: 'Cooling Pressure (bar)', labels: coolSample.map((p) => p.tsLabel), values: coolSample.map((p) => p.coolingPressure ?? 0) }],
        {
          x: 6.78,
          y: 1.65,
          w: 6.0,
          h: 4.0,
          showLegend: true,
          legendPos: 'b',
          chartColors: [THEME.purple],
          lineSize: 2,
          catAxisLabelFontSize: 7.5,
          valAxisLabelFontSize: 8.5,
        }
      );
    } else {
      s5.addShape('roundRect', { x: 6.78, y: 2.2, w: 6.0, h: 2.2, fill: { color: THEME.white }, line: { color: THEME.border, pt: 1 } });
      s5.addText('Sensor Cooling Pressure tidak tercantum\npada logsheet tipe pemancar ini', {
        x: 6.95,
        y: 2.8,
        w: 5.65,
        h: 1.0,
        fontSize: 12,
        color: THEME.inkMuted,
        align: 'center',
      });
    }

    addBottomInsightBox(
      s5,
      `Inlet Temp rata-rata ${fmt(infraSummary.cooling.inletTempAvg, ' deg C')}, Outlet Temp ${fmt(infraSummary.cooling.outletTempAvg, ' deg C')} (delta T ${fmt(infraSummary.cooling.deltaTAvg, ' deg C')}). Suhu ruangan rata-rata ${fmt(infraSummary.cooling.roomTempAvg, ' deg C')} (maks ${fmt(infraSummary.cooling.roomTempMax, ' deg C')}). Tekanan pendingin rata-rata ${fmt(infraSummary.cooling.pressureAvg, ' bar')} (min ${fmt(infraSummary.cooling.pressureMin, ' bar')}).`
    );
  }

  // -------------------------------------------------------------------------
  // SLIDE 6: UPS — Output Voltage, Battery Bus & System Load
  // -------------------------------------------------------------------------
  const upsSample = downsample(analytics.upsTrend, 26);
  if (upsSample.length > 0) {
    const s6 = pptx.addSlide();
    addJakartaHeader(
      s6,
      'UPS: Tegangan Output, Battery Bus & Beban',
      `${exec.ups.models.join(', ') || 'UPS Utama'} - ${upsSample.length} titik pembacaan`
    );

    s6.addText('Output Voltage & Battery Bus (V)', { x: 0.55, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    s6.addChart(
      pptx.ChartType.line,
      [
        { name: 'Output Volt (V)', labels: upsSample.map((p) => p.tsLabel), values: upsSample.map((p) => p.outputVoltage ?? 0) },
        { name: 'Battery Volt (V)', labels: upsSample.map((p) => p.tsLabel), values: upsSample.map((p) => p.batteryVoltage ?? 0) },
      ],
      {
        x: 0.55,
        y: 1.65,
        w: 6.0,
        h: 4.0,
        showLegend: true,
        legendPos: 'b',
        chartColors: [THEME.blue, THEME.emerald],
        lineSize: 2,
        catAxisLabelFontSize: 7.5,
        valAxisLabelFontSize: 8.5,
      }
    );

    s6.addText('System Load (kVA) / Frequency (Hz)', { x: 6.78, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    s6.addChart(
      pptx.ChartType.line,
      [
        { name: 'System Load (kVA)', labels: upsSample.map((p) => p.tsLabel), values: upsSample.map((p) => p.systemLoad ?? 0) },
        { name: 'Frequency (Hz)', labels: upsSample.map((p) => p.tsLabel), values: upsSample.map((p) => p.frequency ?? 0) },
      ],
      {
        x: 6.78,
        y: 1.65,
        w: 6.0,
        h: 4.0,
        showLegend: true,
        legendPos: 'b',
        chartColors: [THEME.orange, THEME.purple],
        lineSize: 2,
        catAxisLabelFontSize: 7.5,
        valAxisLabelFontSize: 8.5,
      }
    );

    addBottomInsightBox(
      s6,
      `Output Voltage UPS rata-rata ${fmt(infraSummary.ups.outputVoltAvg, ' V')} (${fmt(infraSummary.ups.outputVoltMin)} - ${fmt(infraSummary.ups.outputVoltMax)} V), Battery DC Bus rata-rata ${fmt(infraSummary.ups.batteryVoltAvg, ' V')}, frekuensi ${fmt(infraSummary.ups.freqMin)} - ${fmt(infraSummary.ups.freqMax)} Hz, estimasi backup rata-rata ${fmt(infraSummary.ups.backupMinAvg, ' Menit')}.`
    );
  }

  // -------------------------------------------------------------------------
  // SLIDE 7: GENSET & PLN — Stock BBM, Running Hours & KWH Meter
  // -------------------------------------------------------------------------
  const genSample = downsample(analytics.gensetTrend, 26);
  const plnSample = downsample(analytics.plnTrend, 26);
  if (genSample.length > 0 || plnSample.length > 0) {
    const s7 = pptx.addSlide();
    addJakartaHeader(
      s7,
      'Genset & PLN: Daya Cadangan & Audit KWH',
      `${exec.plnGenset.gensetModels.join(', ') || 'Genset'} - Audit KWH Meter PLN LWBP & WBP`
    );

    s7.addText('Genset: Stock BBM (L) & Engine Temp (deg C)', { x: 0.55, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    if (genSample.length > 0) {
      s7.addChart(
        pptx.ChartType.line,
        [
          { name: 'Stock BBM (L)', labels: genSample.map((p) => p.tsLabel), values: genSample.map((p) => p.stockBbm ?? 0) },
          { name: 'Engine Temp (deg C)', labels: genSample.map((p) => p.tsLabel), values: genSample.map((p) => p.engineTemp ?? 0) },
        ],
        {
          x: 0.55,
          y: 1.65,
          w: 6.0,
          h: 4.0,
          showLegend: true,
          legendPos: 'b',
          chartColors: [THEME.emerald, THEME.orange],
          lineSize: 2,
          catAxisLabelFontSize: 7.5,
          valAxisLabelFontSize: 8.5,
        }
      );
    } else {
      s7.addShape('roundRect', { x: 0.55, y: 2.2, w: 6.0, h: 2.2, fill: { color: THEME.white }, line: { color: THEME.border, pt: 1 } });
      s7.addText('Data Genset tidak tercantum pada logsheet site ini', {
        x: 0.7,
        y: 2.95,
        w: 5.7,
        h: 0.6,
        fontSize: 12,
        color: THEME.inkMuted,
        align: 'center',
      });
    }

    s7.addText('PLN: KWH Meter LWBP & WBP', { x: 6.78, y: 1.32, w: 6.0, h: 0.32, fontSize: 12.5, bold: true, color: THEME.inkBody, align: 'center' });
    if (plnSample.length > 0) {
      s7.addChart(
        pptx.ChartType.line,
        [
          { name: 'KWH LWBP', labels: plnSample.map((p) => p.tsLabel), values: plnSample.map((p) => p.lwbp ?? 0) },
          { name: 'KWH WBP', labels: plnSample.map((p) => p.tsLabel), values: plnSample.map((p) => p.wbp ?? 0) },
        ],
        {
          x: 6.78,
          y: 1.65,
          w: 6.0,
          h: 4.0,
          showLegend: true,
          legendPos: 'b',
          chartColors: [THEME.orange, THEME.blue],
          lineSize: 2,
          catAxisLabelFontSize: 7.5,
          valAxisLabelFontSize: 8.5,
        }
      );
    } else {
      s7.addShape('roundRect', { x: 6.78, y: 2.2, w: 6.0, h: 2.2, fill: { color: THEME.white }, line: { color: THEME.border, pt: 1 } });
      s7.addText('Data KWH Meter PLN tidak tercantum pada logsheet site ini', {
        x: 6.95,
        y: 2.95,
        w: 5.65,
        h: 0.6,
        fontSize: 12,
        color: THEME.inkMuted,
        align: 'center',
      });
    }

    addBottomInsightBox(
      s7,
      `Genset: Stock BBM min ${fmt(infraSummary.genset.bbmMin, ' L')} (akhir ${fmt(infraSummary.genset.bbmLatest, ' L')}), Running Hours max ${fmt(infraSummary.genset.runningHoursMax, ' Jam')}, Engine Temp max ${fmt(infraSummary.genset.engineTempMax, ' deg C')}. PLN: Pemakaian LWBP ${fmt(infraSummary.pln.lwbpDelta, ' kWh')}, WBP ${fmt(infraSummary.pln.wbpDelta, ' kWh')}, pembacaan statis berulang ${infraSummary.pln.staticRepeatCount}x.`
    );
  }

  // -------------------------------------------------------------------------
  // SLIDE AKHIR: KUALITAS DATA & REKOMENDASI (Tabel Dark-Navy + Bullets)
  // -------------------------------------------------------------------------
  const sLast = pptx.addSlide();
  addJakartaHeader(
    sLast,
    'Kualitas Data & Rekomendasi',
    `Entri anomali/janggal pada logsheet dan tindak lanjut operasional - ${exec.siteCode} ${exec.cityName}`
  );

  if (siteAnom.length > 0) {
    const rows: PptxGenJS.TableRow[] = [
      [
        { text: 'Parameter', options: { bold: true, fill: { color: THEME.headerNavy }, color: THEME.white } },
        { text: 'Waktu (WIB)', options: { bold: true, fill: { color: THEME.headerNavy }, color: THEME.white } },
        { text: 'Nilai Tercatat', options: { bold: true, fill: { color: THEME.headerNavy }, color: THEME.white } },
        { text: 'Temuan / Dugaan', options: { bold: true, fill: { color: THEME.headerNavy }, color: THEME.white } },
      ],
      ...siteAnom.slice(0, 8).map((a) => [
        { text: sanitizeReportText(`[${a.category}] ${a.parameterName}`) },
        { text: a.wibTime },
        { text: sanitizeReportText(a.valueDisplay), options: { bold: true } },
        { text: sanitizeReportText(a.note) },
      ]),
    ];

    sLast.addTable(rows, {
      x: 0.55,
      y: 1.32,
      w: 12.23,
      fontSize: 9,
      border: { type: 'solid', pt: 0.5, color: THEME.border },
      colW: [3.2, 1.9, 1.8, 5.33],
    });
  } else {
    sLast.addShape('roundRect', {
      x: 0.55,
      y: 1.45,
      w: 12.23,
      h: 1.1,
      fill: { color: THEME.white },
      line: { color: THEME.border, pt: 0.8 },
    });
    sLast.addText('Tidak ditemukan anomali atau entri janggal pada periode ini.', {
      x: 0.75,
      y: 1.78,
      w: 11.8,
      h: 0.45,
      fontSize: 12,
      bold: true,
      color: THEME.emerald,
    });
  }

  sLast.addText('Rekomendasi', {
    x: 0.55,
    y: 4.92,
    w: 12.2,
    h: 0.38,
    fontSize: 15,
    bold: true,
    color: THEME.inkDark,
  });

  const recList = [
    ...(siteRec?.recommendations ?? []),
    'Tambahkan validasi input logsheet (rentang nilai, desimal, dan konsistensi pencatatan shift) untuk mencegah salah catat.',
  ].slice(0, 5);

  sLast.addText(
    recList.map((r) => `-  ${sanitizeReportText(r)}`).join('\n'),
    {
      x: 0.65,
      y: 5.36,
      w: 12.1,
      h: 1.85,
      fontSize: 10.5,
      color: THEME.inkBody,
      valign: 'top',
    }
  );
}

/**
 * Export PPTX bergaya Jakarta:
 * - 1 Site terpilih: Full Jakarta-style Deck (Cover KPI + Dual-Chart slides per subsistem + Kualitas Data & Rekomendasi)
 * - Multi-site (ALL): Cover + 1 slide ringkasan KPI & Rekomendasi per site
 */
export async function exportOwnMuxToPptx(
  analytics: OwnDashboardAnalyticsResult,
  ctx: OwnReportContext
): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Analisa Mux Sendiri (Own TX)';
  pptx.title = `Analisa Peralatan Operasional ${ctx.siteCode} ${ctx.periodMonth}`;

  if (analytics.executiveReports.length === 1) {
    const exec = analytics.executiveReports[0];
    buildJakartaStyleSiteDeck(pptx, exec, analytics, ctx);
    await pptx.writeFile({
      fileName: `Analisa_Peralatan_Operasional_${exec.siteCode}_${sanitizeReportText(exec.cityName)}.pptx`,
    });
    return;
  }

  // Multi-site Executive Deck
  const s1 = pptx.addSlide();
  addJakartaHeader(
    s1,
    'Analisa Peralatan Operasional Stasiun Transmisi (Multi-Site)',
    `Periode ${ctx.periodMonth} - Kota: ${ctx.cityName} - Total Site: ${analytics.executiveReports.length}`
  );
  const kpiCards = [
    { value: String(analytics.executiveReports.length), caption: 'Total Site Transmisi' },
    { value: fmt(analytics.kpi.cnAvg, ' dB'), caption: 'Rata-rata C/N IRD' },
    { value: fmt(analytics.kpi.txForwardPowerAvg, ' W'), caption: 'Rata-rata Forward Power TX' },
    { value: String(analytics.anomalies.length), caption: 'Total Anomali Terdeteksi' },
  ];
  kpiCards.forEach((c, idx) => {
    const cw = 2.88;
    const cx = 0.55 + idx * (cw + 0.24);
    s1.addShape('roundRect', { x: cx, y: 1.6, w: cw, h: 1.6, fill: { color: THEME.white }, line: { color: THEME.border, pt: 1 } });
    s1.addText(c.value, { x: cx + 0.15, y: 1.85, w: cw - 0.3, h: 0.65, fontSize: 26, bold: true, color: THEME.emerald, align: 'center' });
    s1.addText(c.caption, { x: cx + 0.15, y: 2.55, w: cw - 0.3, h: 0.45, fontSize: 10, color: THEME.inkMuted, align: 'center' });
  });

  for (const exec of analytics.executiveReports.slice(0, 35)) {
    const sr = analytics.siteRecommendations.find((s) => s.siteCode === exec.siteCode);
    const slide = pptx.addSlide();
    addJakartaHeader(
      slide,
      `${exec.siteCode} - ${exec.cityName}${exec.isSfn ? ' (SFN)' : ''}`,
      `Periode ${ctx.periodMonth} - ${exec.walkaroundCount} pencatatan - Status: ${sr?.healthStatus.toUpperCase() ?? 'NORMAL'} (${exec.overallHealthPct}%)`
    );

    const cards = [
      { value: fmt(exec.ird.cnAvg, ' dB'), caption: `IRD C/N (SQ ${fmt(exec.ird.sqAvg, '%')})` },
      { value: fmt(exec.tx.forwardAvg, ' W'), caption: `TX Forward (Max Temp ${fmt(exec.tx.tempMax, ' C')})` },
      { value: exec.ups.voltageRange, caption: `UPS Output (Batt ${exec.ups.batteryVoltageRange})` },
      { value: exec.plnGenset.gensetPresent ? fmt(exec.plnGenset.gensetMinBbm, ' L') : `${exec.plnGenset.plnStaticRepeatCount}x`, caption: exec.plnGenset.gensetPresent ? 'Genset BBM Min' : 'PLN Statis Berulang' },
    ];
    cards.forEach((c, idx) => {
      const cw = 2.88;
      const cx = 0.55 + idx * (cw + 0.24);
      slide.addShape('roundRect', { x: cx, y: 1.5, w: cw, h: 1.45, fill: { color: THEME.white }, line: { color: THEME.border, pt: 1 } });
      slide.addText(c.value, { x: cx + 0.12, y: 1.68, w: cw - 0.24, h: 0.58, fontSize: 20, bold: true, color: THEME.emerald, align: 'center' });
      slide.addText(sanitizeReportText(c.caption), { x: cx + 0.12, y: 2.32, w: cw - 0.24, h: 0.45, fontSize: 9.5, color: THEME.inkMuted, align: 'center' });
    });

    slide.addText('Ringkasan & Rekomendasi Teknis', { x: 0.55, y: 3.3, w: 12.2, h: 0.4, fontSize: 15, bold: true, color: THEME.inkDark });
    slide.addText(
      (sr?.recommendations ?? []).slice(0, 4).map((r) => `-  ${sanitizeReportText(r)}`).join('\n\n'),
      { x: 0.65, y: 3.8, w: 12.1, h: 3.1, fontSize: 11.5, color: THEME.inkBody, valign: 'top' }
    );
  }

  await pptx.writeFile({
    fileName: `Analisa_Peralatan_Operasional_ALL_SITES_${ctx.periodMonth}.pptx`,
  });
}
