import React, { useState } from 'react';
import {
  Check,
  Clock,
  Download,
  Droplets,
  FileDown,
  FileImage,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CorpusTransactionRecord,
  CorpusTransactionType,
  ExpenseRecord,
  LedgerDataset,
  UnitRecord,
  UserRole,
  WaterReadingRecord,
} from '../types/ledger';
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
  getPreviousMonth,
  type FlatMonthSummary,
} from '../lib/format';

interface MonthlySheetViewProps {
  dataset: LedgerDataset;
  month: string;
  role: UserRole;
  onSelectUnit: (unit: UnitRecord) => void;
  onToggleFlatPaid: (row: FlatMonthSummary) => Promise<void>;
  onAddUnit: () => void;
  onEditUnit: (unit: UnitRecord) => void;
  onDeleteUnit: (unit: UnitRecord) => void;
  onAddExpense: () => void;
  onEditExpense: (expense: ExpenseRecord) => void;
  onDeleteExpense: (expense: ExpenseRecord) => void;
  onAddCorpus: (defaultType: CorpusTransactionType) => void;
  onEditCorpus: (tx: CorpusTransactionRecord) => void;
  onDeleteCorpus: (tx: CorpusTransactionRecord) => void;
  onAddWaterReading: (defaultUnitId?: string | null) => void;
  onEditWaterReading: (reading: WaterReadingRecord, focusEndReading?: boolean) => void;
  onDeleteWaterReading: (reading: WaterReadingRecord) => void;
  onOpenWaterTab: () => void;
  onGenerateMonthDues: () => Promise<void>;
  onCopyRecurringExpenses: (sourceMonth: string) => Promise<void>;
  onDownloadCsv: () => Promise<void>;
  onDownloadPdf: () => void;
  busyAction: string | null;
}

export function MonthlySheetView({
  dataset,
  month,
  role,
  onSelectUnit,
  onToggleFlatPaid,
  onAddUnit,
  onEditUnit,
  onDeleteUnit,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onAddCorpus,
  onEditCorpus,
  onDeleteCorpus,
  onAddWaterReading,
  onEditWaterReading,
  onDeleteWaterReading,
  onOpenWaterTab,
  onGenerateMonthDues,
  onCopyRecurringExpenses,
  onDownloadCsv,
  onDownloadPdf,
  busyAction,
}: MonthlySheetViewProps) {
  const [showSourceSheet, setShowSourceSheet] = useState(false);
  const [sourceImgError, setSourceImgError] = useState(false);
  const [collectionFilter, setCollectionFilter] = useState<'all' | 'paid' | 'pending'>('all');

  const metrics = computeMonthlyMetrics(dataset, month);
  const waterSummary = computeWaterMonthSummary(dataset, month);
  const isAdmin = role === 'admin';
  const visibleFlatRows = metrics.flatRows.filter((row) => {
    if (collectionFilter === 'paid') return row.status === 'paid';
    if (collectionFilter === 'pending') return row.status !== 'paid';
    return true;
  });
  const half = Math.ceil(visibleFlatRows.length / 2);
  const leftFlats = visibleFlatRows.slice(0, half);
  const rightFlats = visibleFlatRows.slice(half);
  const unpaidCount = metrics.flatRows.length - metrics.paidFlatsCount;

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
      <div className="no-print bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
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
            <>
              <button
                type="button"
                onClick={onAddUnit}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Add Flat</span>
              </button>
              <button
                type="button"
                onClick={onAddExpense}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Add Expense</span>
              </button>
              <button
                type="button"
                onClick={onOpenWaterTab}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-[#1B365D]/40 text-[#1B365D] bg-white hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Droplets className="w-3.5 h-3.5 shrink-0" />
                <span>Water Meters</span>
              </button>
            </>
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
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white/90 hover:bg-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={onDownloadPdf}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>Download PDF</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white/90 hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Institutional Building Maintenance Sheet */}
      <article className="print-sheet bg-white/92 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-6 lg:p-8">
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
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="text-sm font-bold text-[#1B365D] tracking-wide">
                1. COLLECTION — {formatRs(dataset.settings.defaultMonthlyFee)} per flat
              </h3>
              <p className="no-print text-xs text-slate-500 mt-0.5">
                {isAdmin
                  ? 'Mark full monthly payments as Paid or keep them Pending. Click a flat for its full unit ledger.'
                  : 'Flats with completed monthly payments are marked Paid; unpaid balances remain Pending.'}
              </p>
            </div>

            {metrics.flatRows.length > 0 && (
              <div className="no-print inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    ['all', `All (${metrics.flatRows.length})`],
                    ['paid', `Paid (${metrics.paidFlatsCount})`],
                    ['pending', `Pending (${unpaidCount})`],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setCollectionFilter(val)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      collectionFilter === val
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {metrics.flatRows.length === 0 ? (
            <div className="border border-slate-200 rounded p-8 text-center">
              <div className="text-sm font-medium text-slate-800">
                No flats added to this building yet
              </div>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                Add your apartment flats along with owner and tenant details to start tracking
                monthly maintenance collections.
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={onAddUnit}
                  className="no-print mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add First Flat</span>
                </button>
              )}
            </div>
          ) : visibleFlatRows.length === 0 ? (
            <div className="border border-slate-200 rounded p-6 text-center text-sm text-slate-500">
              {collectionFilter === 'paid'
                ? 'No flats have completed their monthly payment yet.'
                : 'All flats have completed their monthly payment.'}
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

                    const isPaid = row.status === 'paid';
                    const isPartial = row.status === 'partial';
                    const togglingThis = busyAction === `toggle-paid-${row.unit.id}`;

                    return (
                      <div
                        key={row.unit.id}
                        className="flex items-center justify-between gap-2 border border-slate-200 bg-[#F8FAFC]/60 hover:bg-slate-100/80 hover:border-slate-300 transition-colors rounded-xs"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectUnit(row.unit)}
                          className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                              <span className="font-mono whitespace-nowrap">
                                Flat {row.unit.flatNumber}
                              </span>
                              <span className="text-slate-300 no-print" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-xs text-slate-500 font-normal truncate no-print">
                                {residentName} ({roleText})
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatRs(row.paidAmount)}
                            </span>
                            {!isPaid && row.dueAmount > 0 && (
                              <span className="no-print font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap hidden sm:inline">
                                / {formatRs(row.dueAmount)}
                              </span>
                            )}
                            {!isAdmin && (
                              <span
                                className={`text-xs font-semibold whitespace-nowrap ${
                                  isPaid
                                    ? 'text-emerald-700'
                                    : isPartial
                                      ? 'text-amber-700'
                                      : 'text-red-700'
                                }`}
                              >
                                {isPaid ? 'Paid' : isPartial ? 'Pending (Partial)' : 'Pending'}
                              </span>
                            )}
                          </div>
                        </button>

                        {isAdmin && (
                          <div className="no-print flex items-center gap-1 pr-2 shrink-0">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => onToggleFlatPaid(row)}
                              title={
                                isPaid
                                  ? `Paid (${formatRs(row.paidAmount)}) — click to mark Pending`
                                  : `Click to mark ${formatRs(row.dueAmount)} payment as Paid`
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                                isPaid
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-[#1B365D] hover:text-white hover:border-[#1B365D]'
                              }`}
                            >
                              {isPaid ? (
                                <Check className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>
                                {togglingThis
                                  ? 'Saving...'
                                  : isPaid
                                    ? 'Paid'
                                    : isPartial
                                      ? 'Pending · Mark Paid'
                                      : 'Pending · Mark Paid'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditUnit(row.unit)}
                              className="p-1.5 text-slate-400 hover:text-[#1B365D] rounded cursor-pointer"
                              aria-label={`Edit Flat ${row.unit.flatNumber}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteUnit(row.unit)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                              aria-label={`Delete Flat ${row.unit.flatNumber}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {/* Total Collected Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#EFF6FF] border border-[#1B365D] rounded-xs">
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold text-[#1B365D] tracking-wide">
                TOTAL COLLECTED
              </span>
              {metrics.flatRows.length > 0 && (
                <span className="no-print text-xs font-medium text-slate-600 tabular-nums">
                  {metrics.paidFlatsCount} Paid · {unpaidCount} Pending
                </span>
              )}
            </div>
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

        {/* Section 3: Corpus Fund & Corpus Expenses (directly below Expenses) */}
        <section className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="text-sm font-bold text-[#1B365D] tracking-wide">
                3. CORPUS FUND &amp; CORPUS EXPENSES
              </h3>
              <p className="no-print text-xs text-slate-500 mt-0.5">
                Track corpus fund additions and capital expenses drawn from the building corpus.
              </p>
            </div>

            {isAdmin && (
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onAddCorpus('addition')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Corpus Fund</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddCorpus('expense')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-red-200 bg-red-50 text-red-800 hover:bg-red-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Corpus Expense</span>
                </button>
              </div>
            )}
          </div>

          <div className="border border-slate-200 rounded-xs overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3.5">Description</th>
                  <th className="py-2.5 px-3.5">Type &amp; Details</th>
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
                {metrics.monthCorpusTransactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isAdmin ? 5 : 4}
                      className="py-7 px-4 text-center text-slate-500 text-xs"
                    >
                      No corpus fund additions or corpus expenses recorded for{' '}
                      {formatMonthLabel(month)}.
                    </td>
                  </tr>
                ) : (
                  metrics.monthCorpusTransactions.map((tx) => {
                    const isAdd = tx.type === 'addition';
                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3.5 font-medium text-slate-900">
                          {tx.title}
                          {tx.notes && (
                            <div className="text-xs font-normal text-slate-500">{tx.notes}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-xs text-slate-600">
                          <span
                            className={`font-semibold ${
                              isAdd ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {isAdd ? 'Corpus Fund Added' : 'Corpus Expense'}
                          </span>
                          {tx.flatNumber && (
                            <>
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono">Flat {tx.flatNumber}</span>
                            </>
                          )}
                          {tx.vendor && (
                            <>
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span>{tx.vendor}</span>
                            </>
                          )}
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span>{tx.paymentMode}</span>
                        </td>
                        <td className="py-2.5 px-3.5 text-xs font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {formatDisplayDate(tx.date)}
                        </td>
                        <td
                          className={`py-2.5 px-3.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            isAdd ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {isAdd ? '+ ' : '- '}
                          {formatRs(tx.amount)}
                        </td>
                        {isAdmin && (
                          <td className="no-print py-2.5 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEditCorpus(tx)}
                                className="p-1.5 text-slate-500 hover:text-[#1B365D] rounded cursor-pointer"
                                aria-label={`Edit ${tx.title}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteCorpus(tx)}
                                className="p-1.5 text-slate-500 hover:text-red-700 rounded cursor-pointer"
                                aria-label={`Delete ${tx.title}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Corpus Activity Subtotal Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xs text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium text-slate-700 tabular-nums">
              <span>
                Corpus Added:{' '}
                <strong className="font-mono text-emerald-700">
                  {formatRs(metrics.totalCorpusAdded)}
                </strong>
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span>
                Corpus Expenses:{' '}
                <strong className="font-mono text-red-700">
                  {formatRs(metrics.totalCorpusExpenses)}
                </strong>
              </span>
            </div>
            <span
              className={`font-mono font-bold tabular-nums ${
                metrics.netCorpusActivity >= 0 ? 'text-[#1B365D]' : 'text-red-700'
              }`}
            >
              Net Corpus Change: {formatRs(metrics.netCorpusActivity)}
            </span>
          </div>
        </section>

        {/* Section 4: Summary Box matching attached amber highlight */}
        <section className="mt-7 bg-[#FEFCE8] border border-[#CA8A04] rounded-xs px-5 py-4">
          <h3 className="text-sm font-bold text-[#1B365D] tracking-wide">
            4. SUMMARY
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
          {(metrics.totalCorpusAdded > 0 || metrics.totalCorpusExpenses > 0) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 tabular-nums">
              <span>
                Corpus Added:{' '}
                <strong className="font-mono text-emerald-800">
                  {formatRs(metrics.totalCorpusAdded)}
                </strong>
              </span>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span>
                Corpus Expenses:{' '}
                <strong className="font-mono text-red-800">
                  {formatRs(metrics.totalCorpusExpenses)}
                </strong>
              </span>
            </div>
          )}
          <div className="mt-2 text-sm font-bold text-slate-900 tabular-nums">
            Corpus Till {formatShortMonth(month)}:{' '}
            <span className="font-mono">{formatRsSlash(metrics.closingCorpusTillMonth)}</span>
          </div>
        </section>

        {/* Section 5: Water Meter Usage by Flat */}
        <section className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="text-sm font-bold text-[#1B365D] tracking-wide">
                5. WATER METER USAGE &amp; CALCULATION — START &amp; END OF MONTH
              </h3>
              <p className="no-print text-xs text-slate-500 mt-0.5">
                {waterSummary.effectiveRatePerUnit > 0 ? (
                  <>
                    Calculated at{' '}
                    <strong className="font-mono text-[#1B365D]">
                      {formatRatePerUnit(waterSummary.effectiveRatePerUnit)} /{' '}
                      {waterSummary.primaryUnitLabel}
                    </strong>{' '}
                    (
                    {waterSummary.billingMode === 'tanker_split'
                      ? `split from ${formatRs(waterSummary.monthWaterTankerExpense)} Water Tanker bill`
                      : 'fixed unit rate'}
                    ).
                  </>
                ) : (
                  'Record start-of-month and end-of-month meter counts per flat. Set a unit rate or Water Tanker split in Water Meters to calculate bills.'
                )}
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenWaterTab}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Droplets className="w-3.5 h-3.5 text-[#1B365D] shrink-0" />
                <span>Water Calculator &amp; Ledger</span>
              </button>
              {isAdmin && dataset.units.length > 0 && (
                <button
                  type="button"
                  onClick={() => onAddWaterReading(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Meter Reading</span>
                </button>
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-xs overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3.5">Flat</th>
                  <th className="py-2.5 px-3.5">Meter</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Start of Month</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">End of Month</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Unit Usage</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Share</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Water Charge</th>
                  {isAdmin && (
                    <th className="no-print py-2.5 px-3.5 text-right whitespace-nowrap">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {waterSummary.flatGroups.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isAdmin ? 8 : 7}
                      className="py-7 px-4 text-center text-slate-500 text-xs"
                    >
                      Add flats first to record monthly start and end water meter readings.
                    </td>
                  </tr>
                ) : (
                  waterSummary.flatGroups.map((group) => {
                    if (group.readings.length === 0) {
                      return (
                        <tr
                          key={`sheet-water-empty-${group.unitId}`}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="py-2.5 px-3.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                            Flat {group.flatNumber}
                          </td>
                          <td className="py-2.5 px-3.5 text-xs text-slate-400">
                            Not recorded yet
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400">
                            —
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400">
                            —
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400">
                            —
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400">
                            —
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-xs text-slate-400">
                            —
                          </td>
                          {isAdmin && (
                            <td className="no-print py-2.5 px-3.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onAddWaterReading(group.unitId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[#1B365D] text-[#1B365D] bg-white hover:bg-slate-50 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Note Start Reading</span>
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    }

                    return group.readings.map((reading, idx) => {
                      const usage = computeWaterUsage(reading);
                      const sharePct =
                        usage !== null && waterSummary.totalUsageCombined > 0
                          ? Math.round((usage / waterSummary.totalUsageCombined) * 1000) / 10
                          : null;
                      const charge = computeReadingWaterCharge(
                        reading,
                        waterSummary.effectiveRatePerUnit
                      );
                      return (
                        <tr
                          key={`sheet-water-${reading.id}`}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-2.5 px-3.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {idx === 0 ? `Flat ${group.flatNumber}` : ''}
                          </td>
                          <td className="py-2.5 px-3.5 text-xs text-slate-700">
                            <span className="font-medium text-slate-900">{reading.meterName}</span>
                            {reading.meterNumber && (
                              <span className="ml-1.5 font-mono text-slate-500">
                                #{reading.meterNumber}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-semibold text-slate-900">
                              {formatMeterReading(reading.startReading)}
                            </span>
                            <span className="ml-1.5 text-xs text-slate-400">
                              ({formatDisplayDate(reading.startDate)})
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {reading.endReading !== null ? (
                              <>
                                <span className="font-semibold text-slate-900">
                                  {formatMeterReading(reading.endReading)}
                                </span>
                                <span className="ml-1.5 text-xs text-slate-400">
                                  ({formatDisplayDate(reading.endDate)})
                                </span>
                              </>
                            ) : isAdmin ? (
                              <button
                                type="button"
                                onClick={() => onEditWaterReading(reading, true)}
                                className="no-print inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 cursor-pointer"
                              >
                                Enter End Reading
                              </button>
                            ) : (
                              <span className="text-xs text-amber-700">Pending</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-[#1B365D]">
                            {usage !== null
                              ? `${formatMeterReading(usage)} ${reading.unitLabel}`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                            {sharePct !== null ? `${sharePct.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-slate-900">
                            {charge !== null && waterSummary.effectiveRatePerUnit > 0
                              ? formatRs(charge)
                              : '—'}
                          </td>
                          {isAdmin && (
                            <td className="no-print py-2.5 px-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {idx === 0 && (
                                  <button
                                    type="button"
                                    onClick={() => onAddWaterReading(group.unitId)}
                                    className="px-2 py-1 text-xs font-medium rounded border border-slate-200 text-slate-600 hover:text-[#1B365D] hover:border-[#1B365D] cursor-pointer"
                                  >
                                    + Meter
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onEditWaterReading(reading, false)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-slate-200 text-slate-700 hover:text-[#1B365D] hover:border-[#1B365D] cursor-pointer"
                                  aria-label={`Edit water reading for Flat ${reading.flatNumber}`}
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteWaterReading(reading)}
                                  className="p-1 text-slate-500 hover:text-red-700 rounded cursor-pointer"
                                  aria-label={`Delete water reading for Flat ${reading.flatNumber}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    });
                  })
                )}
              </tbody>
            </table>
          </div>

          {waterSummary.completedMetersCount > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#EFF6FF] border border-[#1B365D] rounded-xs text-xs sm:text-sm">
              <span className="font-bold text-[#1B365D] tracking-wide">
                TOTAL WATER USAGE ({waterSummary.completedMetersCount} COMPLETED{' '}
                {waterSummary.completedMetersCount === 1 ? 'METER' : 'METERS'})
              </span>
              <div className="flex flex-wrap items-center gap-3 font-mono font-bold text-[#1B365D] tabular-nums">
                <span>
                  {waterSummary.usageByUnit.length > 1
                    ? waterSummary.usageByUnit
                        .map((u) => `${formatMeterReading(u.total)} ${u.unitLabel}`)
                        .join(' · ')
                    : `${formatMeterReading(waterSummary.totalUsageCombined)} ${waterSummary.primaryUnitLabel}`}
                </span>
                {waterSummary.effectiveRatePerUnit > 0 && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span>{formatRs(waterSummary.totalWaterCharge)}</span>
                  </>
                )}
              </div>
            </div>
          )}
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
