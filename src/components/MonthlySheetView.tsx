import React, { useState } from 'react';
import {
  Download,
  FileImage,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ExpenseRecord,
  LedgerDataset,
  UnitRecord,
  UserRole,
} from '../types/ledger';
import {
  computeMonthlyMetrics,
  formatDisplayDate,
  formatMonthLabel,
  formatRs,
  formatRsSlash,
  formatShortMonth,
  getPreviousMonth,
} from '../lib/format';

interface MonthlySheetViewProps {
  dataset: LedgerDataset;
  month: string;
  role: UserRole;
  onSelectUnit: (unit: UnitRecord) => void;
  onAddExpense: () => void;
  onEditExpense: (expense: ExpenseRecord) => void;
  onDeleteExpense: (expense: ExpenseRecord) => void;
  onGenerateMonthDues: () => Promise<void>;
  onCopyRecurringExpenses: (sourceMonth: string) => Promise<void>;
  onDownloadCsv: () => Promise<void>;
  busyAction: string | null;
}

export function MonthlySheetView({
  dataset,
  month,
  role,
  onSelectUnit,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onGenerateMonthDues,
  onCopyRecurringExpenses,
  onDownloadCsv,
  busyAction,
}: MonthlySheetViewProps) {
  const [showSourceSheet, setShowSourceSheet] = useState(false);
  const [sourceImgError, setSourceImgError] = useState(false);

  const metrics = computeMonthlyMetrics(dataset, month);
  const isAdmin = role === 'admin';
  const half = Math.ceil(metrics.flatRows.length / 2);
  const leftFlats = metrics.flatRows.slice(0, half);
  const rightFlats = metrics.flatRows.slice(half);

  const missingDuesCount = metrics.flatRows.filter((r) => r.payments.length === 0).length;
  const prevMonth = getPreviousMonth(month);
  const prevHasRecurring = dataset.expenses.some(
    (e) => e.month === prevMonth && e.isRecurring
  );

  const categoryBarColors = [
    'bg-[#1B365D]',
    'bg-[#335C91]',
    'bg-[#64748B]',
    'bg-[#94A3B8]',
    'bg-[#CBD5E1]',
  ];

  return (
    <div className="space-y-6">
      {/* KPI Strip — single flat bordered container with hairline dividers */}
      <div className="no-print bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Total Collected</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-900 tabular-nums">
            {formatRs(metrics.totalCollected)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.paidFlatsCount} of {metrics.flatRows.length} flats paid ·{' '}
            {metrics.collectionRate.toFixed(0)}%
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Total Expenses</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-900 tabular-nums">
            {formatRs(metrics.totalExpenses)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.monthExpenses.length}{' '}
            {metrics.monthExpenses.length === 1 ? 'line item' : 'line items'} recorded
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {metrics.netBalance >= 0 ? 'Net Surplus C/F' : 'Net Deficit C/F'}
          </div>
          <div
            className={`mt-1.5 text-2xl font-mono font-semibold tabular-nums ${
              metrics.netBalance >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatRs(metrics.netBalance)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {metrics.netBalance >= 0
              ? 'Added to building corpus'
              : 'Drawn from building corpus'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            Corpus Till {formatShortMonth(month)}
          </div>
          <div className="mt-1.5 text-2xl font-mono font-semibold text-[#1B365D] tabular-nums">
            {formatRs(metrics.closingCorpusTillMonth)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Opening balance: {formatRs(metrics.openingCorpusBeforeMonth)}
          </div>
        </div>
      </div>

      {/* Contextual Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && missingDuesCount > 0 && (
            <button
              type="button"
              onClick={onGenerateMonthDues}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-[#1B365D] text-[#1B365D] bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>
                {busyAction === 'generate-dues'
                  ? 'Generating...'
                  : `Generate Dues (${missingDuesCount} flats)`}
              </span>
            </button>
          )}

          {isAdmin && metrics.monthExpenses.length === 0 && prevHasRecurring && (
            <button
              type="button"
              onClick={() => onCopyRecurringExpenses(prevMonth)}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>Copy Recurring from {formatShortMonth(prevMonth)}</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={onAddExpense}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Add Expense</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {month === '2026-11' && (
            <button
              type="button"
              onClick={() => setShowSourceSheet(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileImage className="w-3.5 h-3.5 shrink-0" />
              <span>Reference Sheet</span>
            </button>
          )}

          <button
            type="button"
            onClick={onDownloadCsv}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Print Statement</span>
          </button>
        </div>
      </div>

      {/* Institutional Building Maintenance Sheet */}
      <article className="print-sheet bg-white border border-slate-200 rounded-lg p-6 lg:p-8">
        {/* Deep Navy Sheet Banner matching reference layout */}
        <div className="bg-[#1B365D] text-white text-center px-6 py-5 rounded-sm">
          <h2 className="text-xl lg:text-2xl font-bold tracking-wide text-white">
            BUILDING MAINTENANCE SHEET
          </h2>
          <p className="mt-1 text-sm text-slate-200">
            {formatMonthLabel(month)} · {dataset.settings.buildingName}
          </p>
        </div>

        {/* Section 1: Collection Grid */}
        <section className="mt-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-[#1B365D] tracking-wide">
              1. COLLECTION — {formatRs(dataset.settings.defaultMonthlyFee)} per flat
            </h3>
            <span className="no-print text-xs text-slate-500">
              Select any flat to view or edit its unit ledger
            </span>
          </div>

          {metrics.flatRows.length === 0 ? (
            <div className="border border-slate-200 rounded p-6 text-center text-sm text-slate-500">
              No flats configured yet. Add flats in Units &amp; Residents to begin tracking monthly
              collections.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
              {[leftFlats, rightFlats].map((column, colIdx) => (
                <div key={colIdx} className="space-y-1.5">
                  {column.map((row) => {
                    const residentName =
                      row.unit.occupancyType === 'tenant' && row.unit.tenantName
                        ? row.unit.tenantName
                        : row.unit.ownerName;
                    const roleText =
                      row.unit.occupancyType === 'tenant'
                        ? 'Tenant'
                        : row.unit.occupancyType === 'vacant'
                          ? 'Vacant'
                          : 'Owner';

                    const statusColor =
                      row.status === 'paid'
                        ? 'text-emerald-700'
                        : row.status === 'partial'
                          ? 'text-amber-700'
                          : 'text-red-700';
                    const statusLabel =
                      row.status === 'paid'
                        ? 'Paid'
                        : row.status === 'partial'
                          ? 'Partial'
                          : 'Pending';

                    return (
                      <button
                        key={row.unit.id}
                        type="button"
                        onClick={() => onSelectUnit(row.unit)}
                        className="w-full text-left flex items-center justify-between gap-3 px-3.5 py-2.5 border border-slate-200 bg-[#F8FAFC]/60 hover:bg-slate-100/80 hover:border-slate-300 transition-colors cursor-pointer rounded-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                            <span className="font-mono">Flat {row.unit.flatNumber}</span>
                            <span className="text-slate-300 no-print" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs text-slate-500 font-normal truncate no-print">
                              {residentName} ({roleText})
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className={`text-xs font-medium no-print ${statusColor}`}>
                            {statusLabel}
                          </span>
                          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatRs(row.paidAmount)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {/* Total Collected Bar */}
          <div className="mt-3 flex items-center justify-between px-4 py-2.5 bg-[#EFF6FF] border border-[#1B365D] rounded-xs">
            <span className="text-sm font-bold text-[#1B365D] tracking-wide">
              TOTAL COLLECTED
            </span>
            <span className="font-mono text-base font-bold text-[#1B365D] tabular-nums">
              {formatRs(metrics.totalCollected)}
            </span>
          </div>
        </section>

        {/* Section 2: Expenses */}
        <section className="mt-8">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-[#1B365D] tracking-wide">
              2. EXPENSES
            </h3>
            <span className="text-xs text-slate-500">
              Utilities, staff &amp; maintenance outlays
            </span>
          </div>

          <div className="border border-slate-200 rounded-xs overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3.5">Expense Item</th>
                  <th className="py-2.5 px-3.5">Category &amp; Details</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Amount</th>
                  {isAdmin && (
                    <th className="no-print py-2.5 px-3.5 text-right whitespace-nowrap">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {metrics.monthExpenses.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isAdmin ? 5 : 4}
                      className="py-8 px-4 text-center text-slate-500"
                    >
                      No utility or building expenses logged for {formatMonthLabel(month)} yet.
                    </td>
                  </tr>
                ) : (
                  metrics.monthExpenses.map((exp) => (
                    <tr
                      key={exp.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-2.5 px-3.5 font-medium text-slate-900">
                        {exp.title}
                      </td>
                      <td className="py-2.5 px-3.5 text-xs text-slate-500">
                        <span>{exp.category}</span>
                        {exp.vendor && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span>{exp.vendor}</span>
                          </>
                        )}
                        {exp.isRecurring && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-700 font-medium">Recurring</span>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-xs font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(exp.date)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRs(exp.amount)}
                      </td>
                      {isAdmin && (
                        <td className="no-print py-2.5 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditExpense(exp)}
                              className="p-1.5 text-slate-500 hover:text-[#1B365D] rounded cursor-pointer"
                              aria-label={`Edit ${exp.title}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteExpense(exp)}
                              className="p-1.5 text-slate-500 hover:text-red-700 rounded cursor-pointer"
                              aria-label={`Delete ${exp.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Total Expenses Bar */}
          <div className="mt-3 flex items-center justify-between px-4 py-2.5 bg-[#FEF2F2] border border-[#B91C1C] rounded-xs">
            <span className="text-sm font-bold text-[#B91C1C] tracking-wide">
              TOTAL EXPENSES
            </span>
            <span className="font-mono text-base font-bold text-[#B91C1C] tabular-nums">
              {formatRs(metrics.totalExpenses)}
            </span>
          </div>
        </section>

        {/* Section 3: Summary Box matching attached amber highlight */}
        <section className="mt-7 bg-[#FEFCE8] border border-[#CA8A04] rounded-xs px-5 py-4">
          <h3 className="text-sm font-bold text-[#1B365D] tracking-wide">
            3. SUMMARY
          </h3>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-800 tabular-nums">
            <span>
              Income:{' '}
              <strong className="font-mono font-semibold">
                {formatRs(metrics.totalCollected)}
              </strong>
            </span>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <span>
              Expenses:{' '}
              <strong className="font-mono font-semibold">
                {formatRs(metrics.totalExpenses)}
              </strong>
            </span>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <span>
              {metrics.netBalance >= 0 ? 'Surplus C/F:' : 'Deficit C/F:'}{' '}
              <strong
                className={`font-mono font-semibold ${
                  metrics.netBalance >= 0 ? 'text-emerald-800' : 'text-red-800'
                }`}
              >
                {formatRs(metrics.netBalance)}
              </strong>
            </span>
          </div>
          <div className="mt-2 text-sm font-bold text-slate-900 tabular-nums">
            Corpus Till {formatShortMonth(month)}:{' '}
            <span className="font-mono">{formatRsSlash(metrics.closingCorpusTillMonth)}</span>
          </div>
        </section>

        {/* Expense Share Breakdown & Sheet Footer */}
        {metrics.categoryBreakdown.length > 0 && (
          <section className="mt-6 pt-5 border-t border-slate-200">
            {/* Proportional bar */}
            <div className="h-2.5 w-full bg-slate-100 rounded-xs overflow-hidden flex">
              {metrics.categoryBreakdown.map((item, idx) => (
                <div
                  key={item.category}
                  style={{ width: `${Math.max(item.percentage, 1)}%` }}
                  className={categoryBarColors[idx % categoryBarColors.length]}
                  title={`${item.label}: ${formatRs(item.amount)} (${item.percentage.toFixed(1)}%)`}
                />
              ))}
            </div>

            <div className="mt-3 text-center text-xs text-slate-700 font-medium tabular-nums">
              {metrics.categoryBreakdown.slice(0, 3).map((item, idx) => (
                <React.Fragment key={item.category}>
                  {idx > 0 && (
                    <span className="mx-2 text-slate-400" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span>
                    {item.label} ={' '}
                    <span className="font-mono">{formatRs(item.amount)}</span> (
                    {item.percentage.toFixed(1)}%)
                  </span>
                </React.Fragment>
              ))}
            </div>

            {dataset.settings.footerNote && (
              <p className="mt-2 text-center text-xs text-slate-400">
                {dataset.settings.footerNote}
              </p>
            )}
          </section>
        )}
      </article>

      {/* Reference Sheet Modal for November 2026 */}
      {showSourceSheet && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setShowSourceSheet(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Original November 2026 Maintenance Sheet
                </h3>
                <p className="text-xs text-slate-500">
                  Uploaded reference image used to initialize the November 2026 ledger
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSourceSheet(false)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                aria-label="Close reference sheet"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-auto bg-slate-50 flex items-center justify-center">
              {!sourceImgError ? (
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-12-04_at_10.04.58_PM_b621779e.jpeg"
                  alt="Original Building Maintenance Sheet for November 2026"
                  referrerPolicy="no-referrer"
                  onError={() => setSourceImgError(true)}
                  className="max-w-full h-auto rounded border border-slate-200"
                />
              ) : (
                <div className="py-12 px-6 text-center text-sm text-slate-600">
                  Reference image unavailable in this preview session. All November 2026 entries
                  are preloaded in the ledger above.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
