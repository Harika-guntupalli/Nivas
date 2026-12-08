import React from 'react';
import { Download, Droplets, FileDown, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import type { LedgerDataset } from '../types/ledger';
import {
  computeMonthlyMetrics,
  computeWaterMonthSummary,
  formatMeterReading,
  formatMonthLabel,
  formatRs,
  formatShortMonth,
  getAvailableMonths,
} from '../lib/format';
import {
  exportPaymentHistoryCsv,
  exportStandaloneHtmlStatement,
  exportWaterUsageCsv,
} from '../lib/exportUtils';
import { exportPaymentHistoryPdf, exportWaterUsagePdf } from '../lib/pdfExport';

interface ExportReportsViewProps {
  dataset: LedgerDataset;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  onDownloadMonthlyCsv: (month: string) => Promise<void>;
  onDownloadMonthlyPdf: (month: string) => void;
  onPrintMonthlySheet: () => void;
  busyAction: string | null;
}

export function ExportReportsView({
  dataset,
  selectedMonth,
  onSelectMonth,
  onDownloadMonthlyCsv,
  onDownloadMonthlyPdf,
  onPrintMonthlySheet,
  busyAction,
}: ExportReportsViewProps) {
  const months = getAvailableMonths(dataset);
  const currentMetrics = computeMonthlyMetrics(dataset, selectedMonth);
  const currentWater = computeWaterMonthSummary(dataset, selectedMonth);

  const monthRows = months.map((m) => computeMonthlyMetrics(dataset, m));

  return (
    <div className="space-y-8">
      {/* Export Actions Grid */}
      <section className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Export Financial Statements
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Generate audit-ready monthly statements and unit payment logs for{' '}
              {formatMonthLabel(selectedMonth)}.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="export-month-select" className="text-xs font-medium text-slate-600">
              Statement Month
            </label>
            <select
              id="export-month-select"
              value={selectedMonth}
              onChange={(e) => onSelectMonth(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {/* Option 1: Official CSV Statement */}
          <div className="border border-slate-200 rounded-md p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileSpreadsheet className="w-4 h-4 text-[#1B365D] shrink-0" />
                <span>Monthly Statement CSV</span>
              </div>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Complete spreadsheet covering every flat&apos;s collection, owner/tenant status,
                itemized utility expenses, and closing corpus for {formatMonthLabel(selectedMonth)}.
              </p>
              <div className="mt-3 text-xs font-mono text-slate-500 tabular-nums">
                {currentMetrics.flatRows.length} flats · {currentMetrics.monthExpenses.length}{' '}
                expenses
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDownloadMonthlyCsv(selectedMonth)}
              disabled={busyAction !== null}
              className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Download CSV Statement</span>
            </button>
          </div>

          {/* Option 2: Direct PDF & Printable Official Building Maintenance Sheet */}
          <div className="border border-slate-200 rounded-md p-5 flex flex-col justify-between bg-white/80">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileText className="w-4 h-4 text-[#1B365D] shrink-0" />
                <span>Maintenance Sheet (PDF / HTML)</span>
              </div>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Formatted Building Maintenance Sheet ready to download directly as a PDF file for
                WhatsApp sharing, noticeboard printing, or archiving.
              </p>
              <div className="mt-3 text-xs font-mono text-slate-500 tabular-nums">
                Closing Corpus: {formatRs(currentMetrics.closingCorpusTillMonth)}
              </div>
            </div>
            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={() => onDownloadMonthlyPdf(selectedMonth)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5 shrink-0" />
                <span>Download PDF Sheet</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => exportStandaloneHtmlStatement(dataset, selectedMonth)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>HTML</span>
                </button>
                <button
                  type="button"
                  onClick={onPrintMonthlySheet}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  <span>Print</span>
                </button>
              </div>
            </div>
          </div>

          {/* Option 3: Full Payment History Ledger */}
          <div className="border border-slate-200 rounded-md p-5 flex flex-col justify-between bg-white/80">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileSpreadsheet className="w-4 h-4 text-[#1B365D] shrink-0" />
                <span>All-Time Payment History</span>
              </div>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Chronological ledger of all flat maintenance receipts across every month, including
                payer role, payment mode, receipt numbers, and outstanding balances.
              </p>
              <div className="mt-3 text-xs font-mono text-slate-500 tabular-nums">
                {dataset.payments.length} total payment records
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={dataset.payments.length === 0}
                onClick={() =>
                  exportPaymentHistoryPdf(
                    dataset.payments,
                    dataset.units,
                    dataset.settings.buildingName,
                    selectedMonth
                  )
                }
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#1B365D] text-[#1B365D] bg-white hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5 shrink-0" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportPaymentHistoryCsv(
                    dataset.payments,
                    dataset.units,
                    `apartment-payment-history-${selectedMonth}.csv`
                  )
                }
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {/* Option 4: Water Meter Usage Report */}
          <div className="border border-slate-200 rounded-md p-5 flex flex-col justify-between bg-white/80">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Droplets className="w-4 h-4 text-sky-700 shrink-0" />
                <span>Water Meter Usage Report</span>
              </div>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Per-flat start-of-month and end-of-month water meter counts with calculated usage
                and bill totals for {formatMonthLabel(selectedMonth)}.
              </p>
              <div className="mt-3 text-xs font-mono text-slate-500 tabular-nums">
                {currentWater.totalMetersRecorded} meters ·{' '}
                {formatMeterReading(currentWater.totalUsageCombined)}{' '}
                {currentWater.primaryUnitLabel}
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={currentWater.monthReadings.length === 0}
                onClick={() => exportWaterUsagePdf(dataset, selectedMonth)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-sky-700 text-sky-800 bg-sky-50/80 hover:bg-sky-100/80 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5 shrink-0" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                disabled={currentWater.monthReadings.length === 0}
                onClick={() =>
                  exportWaterUsageCsv(
                    currentWater.monthReadings,
                    dataset.units,
                    selectedMonth,
                    dataset.settings.buildingName,
                    currentWater.effectiveRatePerUnit
                  )
                }
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>CSV</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Multi-Month Historical Summary Table */}
      <section className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Monthly Financial Statement Archive
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Compare collections, operating expenses, carry-forward balance, and corpus across all
            recorded months.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Month</th>
                <th className="py-3 px-4 text-right">Collected</th>
                <th className="py-3 px-4 text-right">Expenses</th>
                <th className="py-3 px-4 text-right">Net C/F</th>
                <th className="py-3 px-4 text-right">Closing Corpus</th>
                <th className="py-3 px-4 text-right">Collection Rate</th>
                <th className="py-3 px-4 text-right">Export</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {monthRows.map((row) => (
                <tr key={row.month} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                    {formatShortMonth(row.month)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatRs(row.totalCollected)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatRs(row.totalExpenses)}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono font-medium tabular-nums ${
                      row.netBalance >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatRs(row.netBalance)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#1B365D]">
                    {formatRs(row.closingCorpusTillMonth)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                    {row.collectionRate.toFixed(0)}% ({row.paidFlatsCount}/{row.flatRows.length})
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-3 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => onDownloadMonthlyPdf(row.month)}
                        className="text-[#1B365D] font-semibold hover:underline cursor-pointer"
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadMonthlyCsv(row.month)}
                        className="text-slate-700 hover:text-slate-900 hover:underline cursor-pointer"
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => exportStandaloneHtmlStatement(dataset, row.month)}
                        className="text-slate-500 hover:text-slate-900 hover:underline cursor-pointer"
                      >
                        HTML
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
