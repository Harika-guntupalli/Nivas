import React, { useMemo, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseRecord,
  type LedgerDataset,
  type UserRole,
} from '../types/ledger';
import {
  computeMonthlyMetrics,
  formatDisplayDate,
  formatMonthLabel,
  formatRs,
  formatShortMonth,
  getPreviousMonth,
} from '../lib/format';

interface ExpensesViewProps {
  dataset: LedgerDataset;
  month: string;
  role: UserRole;
  onAddExpense: () => void;
  onEditExpense: (expense: ExpenseRecord) => void;
  onDeleteExpense: (expense: ExpenseRecord) => void;
  onCopyRecurring: (sourceMonth: string) => Promise<void>;
  busyAction: string | null;
}

export function ExpensesView({
  dataset,
  month,
  role,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onCopyRecurring,
  busyAction,
}: ExpensesViewProps) {
  const isAdmin = role === 'admin';
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [recurringOnly, setRecurringOnly] = useState(false);

  const metrics = computeMonthlyMetrics(dataset, month);
  const prevMonth = getPreviousMonth(month);
  const prevHasRecurring = dataset.expenses.some(
    (e) => e.month === prevMonth && e.isRecurring
  );

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return metrics.monthExpenses.filter((exp) => {
      if (categoryFilter !== 'all' && exp.category !== categoryFilter) return false;
      if (recurringOnly && !exp.isRecurring) return false;
      if (!q) return true;
      return (
        exp.title.toLowerCase().includes(q) ||
        exp.category.toLowerCase().includes(q) ||
        exp.vendor.toLowerCase().includes(q) ||
        exp.quantityNote.toLowerCase().includes(q) ||
        exp.notes.toLowerCase().includes(q)
      );
    });
  }, [metrics.monthExpenses, search, categoryFilter, recurringOnly]);

  const filteredTotal = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  return (
    <div className="space-y-6">
      {/* Category Share Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Utility &amp; Operating Breakdown — {formatMonthLabel(month)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Grouped spend across watchman staff, power, water tankers, sanitation, and repairs.
            </p>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">Total Month Outlay</div>
            <div className="text-lg font-mono font-bold text-red-700 tabular-nums">
              {formatRs(metrics.totalExpenses)}
            </div>
          </div>
        </div>

        {metrics.categoryBreakdown.length > 0 && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-200">
            {metrics.categoryBreakdown.map((item) => (
              <div key={item.category} className="border border-slate-200 rounded p-3">
                <div className="text-xs text-slate-500 truncate">{item.category}</div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {formatRs(item.amount)}
                  </span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {item.percentage.toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filter & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search expense, vendor, tanker..."
              className="pl-9 pr-3.5 py-2 w-60 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | ExpenseCategory)}
            aria-label="Filter by category"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
          >
            <option value="all">All Categories</option>
            {EXPENSE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={recurringOnly}
              onChange={(e) => setRecurringOnly(e.target.checked)}
              className="rounded border-slate-300 text-[#1B365D] focus:ring-[#1B365D]"
            />
            <span>Recurring only</span>
          </label>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2">
            {prevHasRecurring && (
              <button
                type="button"
                onClick={() => onCopyRecurring(prevMonth)}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>Copy Recurring ({formatShortMonth(prevMonth)})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onAddExpense}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add Expense</span>
            </button>
          </div>
        )}
      </div>

      {/* Expenses Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Expense Item</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Vendor &amp; Quantity</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4 text-right">Amount</th>
                {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="py-10 px-4 text-center text-slate-500">
                    No expenses recorded for the selected filters.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDisplayDate(exp.date)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{exp.title}</div>
                      {exp.notes && <div className="text-xs text-slate-500">{exp.notes}</div>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {exp.category}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div>{exp.vendor || '—'}</div>
                      {exp.quantityNote && (
                        <div className="text-slate-500">{exp.quantityNote}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <span>{exp.isRecurring ? 'Recurring' : 'One-time'}</span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span>{exp.paymentMode}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatRs(exp.amount)}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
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
            {filteredExpenses.length > 0 && (
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-semibold text-sm">
                  <td colSpan={5} className="py-3 px-4 text-slate-700">
                    Filtered Subtotal ({filteredExpenses.length} items)
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-red-700 tabular-nums whitespace-nowrap">
                    {formatRs(filteredTotal)}
                  </td>
                  {isAdmin && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
