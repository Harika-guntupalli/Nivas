import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { LedgerDataset, PaymentRecord, UnitRecord } from '../types/ledger';
import {
  computeMonthlyMetrics,
  computeReadingWaterCharge,
  computeWaterMonthSummary,
  computeWaterUsage,
  formatDisplayDate,
  formatMeterReading,
  formatMonthLabel,
  formatRatePerUnit,
  formatRs,
  formatRsSlash,
  formatShortMonth,
} from './format';

type AutoTableDoc = jsPDF & {
  lastAutoTable?: {
    finalY: number;
  };
};

const NAVY: [number, number, number] = [27, 54, 93];
const SLATE_DARK: [number, number, number] = [15, 23, 42];
const SLATE_MUTED: [number, number, number] = [100, 116, 139];
const BORDER_LIGHT: [number, number, number] = [203, 213, 225];
const ROW_ALT: [number, number, number] = [248, 250, 252];
const BLUE_TINT: [number, number, number] = [239, 246, 255];
const RED_TINT: [number, number, number] = [254, 242, 242];
const RED_TEXT: [number, number, number] = [185, 28, 28];
const AMBER_BG: [number, number, number] = [254, 252, 232];
const AMBER_BORDER: [number, number, number] = [202, 138, 4];
const TEAL_DARK: [number, number, number] = [14, 116, 144];
const TEAL_TINT: [number, number, number] = [236, 254, 255];

/**
 * Standard PDF built-in fonts use WinAnsi encoding.
 * Replace characters outside WinAnsi (such as em-dash, rupee sign, etc.)
 * so exported PDFs never render garbled symbols.
 */
function pdfSafe(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[—–]/g, '-')
    .replace(/·/g, '|')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeFilenameSlug(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return cleaned || 'statement';
}

function drawPageFooters(doc: jsPDF, footerNote: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const generatedOn = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.25);
    doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(pdfSafe(footerNote), 14, pageHeight - 8);
    doc.text(
      pdfSafe(`Generated ${generatedOn} | Page ${i} of ${pageCount}`),
      pageWidth - 14,
      pageHeight - 8,
      { align: 'right' }
    );
  }
}

function ensureSpace(doc: AutoTableDoc, currentY: number, neededHeight: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededHeight > pageHeight - 18) {
    doc.addPage();
    return 18;
  }
  return currentY;
}

function drawHeaderBanner(
  doc: jsPDF,
  title: string,
  subtitle: string,
  accentRgb: [number, number, number] = NAVY
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(...accentRgb);
  doc.roundedRect(14, 12, pageWidth - 28, 22, 1.5, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(pdfSafe(title), pageWidth / 2, 21.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(226, 232, 240);
  doc.text(pdfSafe(subtitle), pageWidth / 2, 28.5, { align: 'center' });

  return 41;
}

function drawSectionHeading(doc: AutoTableDoc, y: number, title: string): number {
  const nextY = ensureSpace(doc, y, 16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text(pdfSafe(title), 14, nextY);
  return nextY + 3.5;
}

function drawTotalStrip(
  doc: AutoTableDoc,
  y: number,
  leftLabel: string,
  rightValue: string,
  bgColor: [number, number, number],
  borderColor: [number, number, number],
  textColor: [number, number, number]
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const nextY = ensureSpace(doc, y, 12);

  doc.setFillColor(...bgColor);
  doc.setDrawColor(...borderColor);
  doc.setLineWidth(0.4);
  doc.rect(14, nextY, pageWidth - 28, 8.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...textColor);
  doc.text(pdfSafe(leftLabel), 17, nextY + 5.6);
  doc.text(pdfSafe(rightValue), pageWidth - 17, nextY + 5.6, { align: 'right' });

  return nextY + 14;
}

export function exportMonthlyStatementPdf(dataset: LedgerDataset, month: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  const pageWidth = doc.internal.pageSize.getWidth();
  const metrics = computeMonthlyMetrics(dataset, month);
  const waterSummary = computeWaterMonthSummary(dataset, month);

  let y = drawHeaderBanner(
    doc,
    'BUILDING MAINTENANCE SHEET',
    `${formatMonthLabel(month)} | ${dataset.settings.buildingName}`
  );

  // 1. Collection Grid (2-column flat layout matching reference sheet)
  y = drawSectionHeading(
    doc,
    y,
    `1. COLLECTION - ${formatRs(dataset.settings.defaultMonthlyFee)} per flat (${metrics.paidFlatsCount}/${metrics.flatRows.length} paid)`
  );

  const half = Math.ceil(metrics.flatRows.length / 2);
  const leftFlats = metrics.flatRows.slice(0, half);
  const rightFlats = metrics.flatRows.slice(half);
  const flatTableBody: string[][] = [];

  if (half === 0) {
    flatTableBody.push(['No flats registered for this building.', '', '', '', '']);
  } else {
    for (let i = 0; i < half; i += 1) {
      const left = leftFlats[i];
      const right = rightFlats[i];
      flatTableBody.push([
        left ? pdfSafe(`Flat ${left.unit.flatNumber}`) : '',
        left ? pdfSafe(formatRs(left.paidAmount)) : '',
        '',
        right ? pdfSafe(`Flat ${right.unit.flatNumber}`) : '',
        right ? pdfSafe(formatRs(right.paidAmount)) : '',
      ]);
    }
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Flat', 'Paid', '', 'Flat', 'Paid']],
    body: flatTableBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.2,
      textColor: SLATE_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: ROW_ALT,
      textColor: NAVY,
      fontStyle: 'bold',
      fontSize: 8,
    },
    columnStyles: {
      0: { cellWidth: 46 },
      1: { cellWidth: 40, halign: 'right', fontStyle: 'bold' },
      2: { cellWidth: 10, fillColor: [255, 255, 255], lineWidth: 0 },
      3: { cellWidth: 46 },
      4: { cellWidth: 40, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 3;
  y = drawTotalStrip(
    doc,
    y,
    'TOTAL COLLECTED',
    formatRs(metrics.totalCollected),
    BLUE_TINT,
    NAVY,
    NAVY
  );

  // 2. Operating Expenses
  y = drawSectionHeading(doc, y, '2. EXPENSES');
  const expenseBody =
    metrics.monthExpenses.length > 0
      ? metrics.monthExpenses.map((exp) => [
          pdfSafe(exp.title),
          pdfSafe(
            `${exp.category} | ${formatDisplayDate(exp.date)}${exp.vendor ? ` | ${exp.vendor}` : ''}`
          ),
          pdfSafe(formatRs(exp.amount)),
        ])
      : [[pdfSafe(`No expenses recorded for ${formatMonthLabel(month)}.`), '', '']];

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Expense Item', 'Category & Date', 'Amount']],
    body: expenseBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.4,
      textColor: SLATE_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: ROW_ALT,
      textColor: NAVY,
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: [252, 253, 255] },
    columnStyles: {
      0: { cellWidth: 74 },
      1: { cellWidth: 74, textColor: SLATE_MUTED },
      2: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 3;
  y = drawTotalStrip(
    doc,
    y,
    'TOTAL EXPENSES',
    formatRs(metrics.totalExpenses),
    RED_TINT,
    RED_TEXT,
    RED_TEXT
  );

  // 3. Corpus Fund & Corpus Expenses
  y = drawSectionHeading(doc, y, '3. CORPUS FUND & CORPUS EXPENSES');
  const corpusBody =
    metrics.monthCorpusTransactions.length > 0
      ? metrics.monthCorpusTransactions.map((crp) => [
          pdfSafe(crp.title),
          pdfSafe(
            `${crp.type === 'addition' ? 'Corpus Added' : 'Corpus Expense'} | ${formatDisplayDate(crp.date)}${
              crp.flatNumber
                ? ` | Flat ${crp.flatNumber}`
                : crp.vendor
                  ? ` | ${crp.vendor}`
                  : ''
            }`
          ),
          pdfSafe(`${crp.type === 'addition' ? '+' : '-'} ${formatRs(crp.amount)}`),
        ])
      : [[pdfSafe(`No corpus activity recorded for ${formatMonthLabel(month)}.`), '', '']];

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Entry', 'Type & Date', 'Amount']],
    body: corpusBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.4,
      textColor: SLATE_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: ROW_ALT,
      textColor: NAVY,
      fontStyle: 'bold',
      fontSize: 8,
    },
    columnStyles: {
      0: { cellWidth: 74 },
      1: { cellWidth: 74, textColor: SLATE_MUTED },
      2: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 3;
  y = drawTotalStrip(
    doc,
    y,
    `CORPUS ADDED: ${formatRs(metrics.totalCorpusAdded)} | CORPUS EXPENSES: ${formatRs(metrics.totalCorpusExpenses)}`,
    `Net: ${formatRs(metrics.netCorpusActivity)}`,
    BLUE_TINT,
    NAVY,
    NAVY
  );

  // 4. Financial Summary Highlight Box
  y = ensureSpace(doc, y, 30);
  doc.setFillColor(...AMBER_BG);
  doc.setDrawColor(...AMBER_BORDER);
  doc.setLineWidth(0.5);
  doc.roundedRect(14, y, pageWidth - 28, 25, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('4. FINANCIAL SUMMARY', 18, y + 6.5);

  const netLabel = metrics.netBalance >= 0 ? 'Surplus C/F' : 'Deficit C/F';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(...SLATE_DARK);
  doc.text(
    pdfSafe(
      `Income: ${formatRs(metrics.totalCollected)}  |  Expenses: ${formatRs(metrics.totalExpenses)}  |  ${netLabel}: ${formatRs(metrics.netBalance)}`
    ),
    18,
    y + 12.5
  );
  doc.text(
    pdfSafe(
      `Opening Corpus: ${formatRs(metrics.openingCorpusBeforeMonth)}  |  Corpus Added: ${formatRs(metrics.totalCorpusAdded)}  |  Corpus Expenses: ${formatRs(metrics.totalCorpusExpenses)}`
    ),
    18,
    y + 17.8
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  doc.text(
    pdfSafe(
      `Corpus Till ${formatShortMonth(month)}: ${formatRsSlash(metrics.closingCorpusTillMonth)}`
    ),
    18,
    y + 23
  );

  y += 31;

  // 5. Optional Water Meter Usage & Calculation Section
  if (waterSummary.monthReadings.length > 0) {
    const rateTag =
      waterSummary.effectiveRatePerUnit > 0
        ? ` - ${formatRatePerUnit(waterSummary.effectiveRatePerUnit)} / ${waterSummary.primaryUnitLabel}`
        : '';
    y = drawSectionHeading(doc, y, `5. WATER METER USAGE & CALCULATION BY FLAT${rateTag}`);

    const waterBody = waterSummary.monthReadings.map((w) => {
      const usage = computeWaterUsage(w);
      const sharePct =
        usage !== null && waterSummary.totalUsageCombined > 0
          ? `${(Math.round((usage / waterSummary.totalUsageCombined) * 1000) / 10).toFixed(1)}%`
          : '-';
      const charge = computeReadingWaterCharge(w, waterSummary.effectiveRatePerUnit);
      return [
        pdfSafe(`Flat ${w.flatNumber}`),
        pdfSafe(`${w.meterName}${w.meterNumber ? ` (#${w.meterNumber})` : ''}`),
        pdfSafe(`${formatMeterReading(w.startReading)} (${formatDisplayDate(w.startDate)})`),
        w.endReading !== null
          ? pdfSafe(`${formatMeterReading(w.endReading)} (${formatDisplayDate(w.endDate)})`)
          : 'Pending',
        usage !== null ? pdfSafe(`${formatMeterReading(usage)} ${w.unitLabel}`) : 'Awaiting End',
        sharePct,
        charge !== null && waterSummary.effectiveRatePerUnit > 0 ? pdfSafe(formatRs(charge)) : '-',
      ];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Flat', 'Meter', 'Start Reading', 'End Reading', 'Unit Usage', 'Share', 'Charge']],
      body: waterBody,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2,
        textColor: SLATE_DARK,
        lineColor: BORDER_LIGHT,
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: TEAL_TINT,
        textColor: TEAL_DARK,
        fontStyle: 'bold',
        fontSize: 7.8,
      },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        1: { cellWidth: 32 },
        2: { cellWidth: 32, halign: 'right' },
        3: { cellWidth: 32, halign: 'right' },
        4: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
        5: { cellWidth: 16, halign: 'right' },
        6: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      },
    });

    y = (doc.lastAutoTable?.finalY ?? y) + 3;
    const totalWaterLabel =
      waterSummary.usageByUnit.length > 1
        ? waterSummary.usageByUnit
            .map((u) => `${formatMeterReading(u.total)} ${u.unitLabel}`)
            .join(' | ')
        : `${formatMeterReading(waterSummary.totalUsageCombined)} ${waterSummary.primaryUnitLabel}`;

    drawTotalStrip(
      doc,
      y,
      `TOTAL WATER USAGE (${waterSummary.completedMetersCount} COMPLETED METERS)`,
      waterSummary.effectiveRatePerUnit > 0
        ? `${totalWaterLabel} | ${formatRs(waterSummary.totalWaterCharge)}`
        : totalWaterLabel,
      TEAL_TINT,
      TEAL_DARK,
      TEAL_DARK
    );
  }

  drawPageFooters(
    doc,
    dataset.settings.footerNote || `${dataset.settings.buildingName} - Monthly Financial Statement`
  );

  doc.save(`building-maintenance-sheet-${safeFilenameSlug(month)}.pdf`);
}

export function exportWaterUsagePdf(
  dataset: LedgerDataset,
  month: string,
  overrideRatePerUnit?: number
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  const summary = computeWaterMonthSummary(dataset, month);
  const effectiveRate =
    typeof overrideRatePerUnit === 'number' && Number.isFinite(overrideRatePerUnit)
      ? Math.max(0, overrideRatePerUnit)
      : summary.effectiveRatePerUnit;
  const unitMap = new Map(dataset.units.map((u) => [u.id, u]));

  let y = drawHeaderBanner(
    doc,
    'WATER METER USAGE & BILL REPORT',
    `${formatMonthLabel(month)} | ${dataset.settings.buildingName}`,
    TEAL_DARK
  );

  const totalUsageLabel =
    summary.usageByUnit.length > 1
      ? summary.usageByUnit
          .map((u) => `${formatMeterReading(u.total)} ${u.unitLabel}`)
          .join(' | ')
      : `${formatMeterReading(summary.totalUsageCombined)} ${summary.primaryUnitLabel}`;

  const totalWaterBill =
    effectiveRate > 0
      ? Math.round(
          summary.flatGroups.reduce(
            (sum, g) => sum + Math.round(g.totalUsage * effectiveRate * 100) / 100,
            0
          ) * 100
        ) / 100
      : 0;

  // Top KPI summary strip
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Total Usage', 'Meters Completed', 'Applied Rate', 'Total Water Bill']],
    body: [
      [
        pdfSafe(totalUsageLabel),
        pdfSafe(`${summary.completedMetersCount} / ${summary.totalMetersRecorded}`),
        effectiveRate > 0
          ? pdfSafe(`${formatRatePerUnit(effectiveRate)} / ${summary.primaryUnitLabel}`)
          : 'Not configured',
        effectiveRate > 0 ? pdfSafe(formatRs(totalWaterBill)) : '-',
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 3,
      fontStyle: 'bold',
      textColor: SLATE_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: TEAL_TINT,
      textColor: TEAL_DARK,
      fontSize: 8,
      fontStyle: 'bold',
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 7;
  y = drawSectionHeading(doc, y, '1. PER-METER START & END READINGS');

  const sortedReadings = [...summary.monthReadings].sort(
    (a, b) =>
      a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true }) ||
      a.meterName.localeCompare(b.meterName, undefined, { numeric: true })
  );

  const readingBody =
    sortedReadings.length > 0
      ? sortedReadings.map((r) => {
          const unit = unitMap.get(r.unitId);
          const resident = unit
            ? unit.occupancyType === 'tenant' && unit.tenantName
              ? `${unit.tenantName} (Tenant)`
              : unit.ownerName
            : '-';
          const usage = computeWaterUsage(r);
          const sharePct =
            usage !== null && summary.totalUsageCombined > 0
              ? `${(Math.round((usage / summary.totalUsageCombined) * 1000) / 10).toFixed(1)}%`
              : '-';
          const charge = computeReadingWaterCharge(r, effectiveRate);
          return [
            pdfSafe(`Flat ${r.flatNumber}`),
            pdfSafe(resident),
            pdfSafe(`${r.meterName}${r.meterNumber ? ` (#${r.meterNumber})` : ''}`),
            pdfSafe(`${formatMeterReading(r.startReading)}\n${formatDisplayDate(r.startDate)}`),
            r.endReading !== null
              ? pdfSafe(`${formatMeterReading(r.endReading)}\n${formatDisplayDate(r.endDate)}`)
              : 'Pending',
            usage !== null ? pdfSafe(`${formatMeterReading(usage)} ${r.unitLabel}`) : 'Awaiting',
            sharePct,
            charge !== null && effectiveRate > 0 ? pdfSafe(formatRs(charge)) : '-',
          ];
        })
      : [['No water meter readings recorded for this month.', '', '', '', '', '', '', '']];

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Flat', 'Resident', 'Meter', 'Start', 'End', 'Usage', 'Share', 'Charge']],
    body: readingBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: 2,
      textColor: SLATE_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: ROW_ALT,
      textColor: NAVY,
      fontStyle: 'bold',
      fontSize: 7.8,
    },
    columnStyles: {
      0: { cellWidth: 17, fontStyle: 'bold' },
      1: { cellWidth: 28 },
      2: { cellWidth: 27 },
      3: { cellWidth: 25, halign: 'right' },
      4: { cellWidth: 25, halign: 'right' },
      5: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: 14, halign: 'right' },
      7: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
    },
  });

  // 2. Consolidated Per-Flat Water Bill Summary
  const recordedFlats = summary.flatGroups.filter((g) => g.readings.length > 0);
  if (recordedFlats.length > 0) {
    y = (doc.lastAutoTable?.finalY ?? y) + 8;
    y = drawSectionHeading(doc, y, '2. CONSOLIDATED PER-FLAT WATER BILL SUMMARY');

    const flatSummaryBody = recordedFlats.map((g) => {
      const flatCharge =
        effectiveRate > 0 && g.totalUsage > 0
          ? Math.round(g.totalUsage * effectiveRate * 100) / 100
          : 0;
      return [
        pdfSafe(`Flat ${g.flatNumber} - ${g.residentLabel}`),
        pdfSafe(`${g.completedCount}/${g.readings.length}`),
        g.completedCount > 0
          ? pdfSafe(`${formatMeterReading(g.totalUsage)} ${g.unitLabel}`)
          : 'Awaiting End',
        g.completedCount > 0 ? `${g.usageSharePercent.toFixed(1)}%` : '-',
        effectiveRate > 0 ? pdfSafe(formatRatePerUnit(effectiveRate)) : '-',
        g.completedCount > 0 && effectiveRate > 0 ? pdfSafe(formatRs(flatCharge)) : '-',
      ];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Flat & Resident', 'Meters', 'Total Usage', 'Share %', 'Rate / Unit', 'Water Bill']],
      body: flatSummaryBody,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.2,
        cellPadding: 2.2,
        textColor: SLATE_DARK,
        lineColor: BORDER_LIGHT,
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: TEAL_TINT,
        textColor: TEAL_DARK,
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 62 },
        1: { cellWidth: 18, halign: 'right' },
        2: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
        3: { cellWidth: 18, halign: 'right' },
        4: { cellWidth: 24, halign: 'right' },
        5: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
      },
    });

    y = (doc.lastAutoTable?.finalY ?? y) + 3;
    drawTotalStrip(
      doc,
      y,
      `BUILDING WATER TOTAL (${recordedFlats.length} FLATS)`,
      effectiveRate > 0 ? `${totalUsageLabel} | ${formatRs(totalWaterBill)}` : totalUsageLabel,
      TEAL_TINT,
      TEAL_DARK,
      TEAL_DARK
    );
  }

  drawPageFooters(doc, `${dataset.settings.buildingName} - Water Meter Usage & Billing Report`);
  doc.save(`water-meter-report-${safeFilenameSlug(month)}.pdf`);
}

export function exportPaymentHistoryPdf(
  payments: PaymentRecord[],
  units: UnitRecord[],
  buildingName: string,
  filenameLabel = 'all-time'
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as AutoTableDoc;
  const unitMap = new Map(units.map((u) => [u.id, u]));

  let y = drawHeaderBanner(
    doc,
    'APARTMENT PAYMENT HISTORY LEDGER',
    `${buildingName} | ${payments.length} Payment Records`
  );

  const totalDue = payments.reduce((sum, p) => sum + p.dueAmount, 0);
  const totalPaid = payments.reduce((sum, p) => sum + p.paidAmount, 0);
  const totalOutstanding = Math.max(0, totalDue - totalPaid);

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Records', 'Total Billed', 'Total Collected', 'Outstanding Balance']],
    body: [
      [
        String(payments.length),
        pdfSafe(formatRs(totalDue)),
        pdfSafe(formatRs(totalPaid)),
        pdfSafe(formatRs(totalOutstanding)),
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 2.8,
      fontStyle: 'bold',
      textColor: SLATE_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: ROW_ALT,
      textColor: NAVY,
      fontSize: 8.2,
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y) + 6;

  const sorted = [...payments].sort(
    (a, b) =>
      b.month.localeCompare(a.month) ||
      a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
  );

  const rows =
    sorted.length > 0
      ? sorted.map((p) => {
          const unit = unitMap.get(p.unitId);
          const payer = p.payerName || unit?.ownerName || '-';
          const balance = Math.max(0, p.dueAmount - p.paidAmount);
          return [
            pdfSafe(formatShortMonth(p.month)),
            pdfSafe(`Flat ${p.flatNumber}`),
            pdfSafe(`${payer} (${p.paidByRole})`),
            pdfSafe(formatRs(p.dueAmount)),
            pdfSafe(formatRs(p.paidAmount)),
            pdfSafe(formatRs(balance)),
            pdfSafe(p.status.toUpperCase()),
            pdfSafe(p.paidDate ? formatDisplayDate(p.paidDate) : '-'),
            pdfSafe(p.paymentMode),
            pdfSafe(p.receiptNo || '-'),
          ];
        })
      : [['No payment records match the selected criteria.', '', '', '', '', '', '', '', '', '']];

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [
      ['Month', 'Flat', 'Payer', 'Due', 'Paid', 'Balance', 'Status', 'Paid Date', 'Mode', 'Receipt #'],
    ],
    body: rows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2,
      textColor: SLATE_DARK,
      lineColor: BORDER_LIGHT,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: ROW_ALT },
    columnStyles: {
      0: { cellWidth: 22 },
      1: { cellWidth: 20, fontStyle: 'bold' },
      2: { cellWidth: 54 },
      3: { cellWidth: 24, halign: 'right' },
      4: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 24, halign: 'right' },
      6: { cellWidth: 20, halign: 'center' },
      7: { cellWidth: 26 },
      8: { cellWidth: 23 },
      9: { cellWidth: 32 },
    },
  });

  drawPageFooters(doc, `${buildingName} - Payment History Ledger`);
  doc.save(`payment-history-${safeFilenameSlug(filenameLabel)}.pdf`);
}
