import React, { useMemo, useState } from 'react';
import { Download, FileDown, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import {
  PAYMENT_MODES,
  type LedgerDataset,
  type PaymentMode,
  type PaymentRecord,
  type PaymentStatus,
  type UserRole,
} from '../types/ledger';
import {
  formatDisplayDate,
  formatMonthLabel,
  formatRs,
  formatShortMonth,
  getAvailableMonths,
} from '../lib/format';
import { exportPaymentHistoryCsv } from '../lib/exportUtils';
import { exportPaymentHistoryPdf } from '../lib/pdfExport';

interface PaymentHistoryViewProps {
  dataset: LedgerDataset;
  selectedMonth: string;
  role: UserRole;
  onCreatePayment: (
    payload: Omit<PaymentRecord, 'id' | 'flatNumber' | 'updatedAt'>
  ) => Promise<void>;
  onUpdatePayment: (
    id: string,
    payload: Omit<PaymentRecord, 'id' | 'unitId' | 'flatNumber' | 'updatedAt'>
  ) => Promise<void>;
  onDeletePayment: (payment: PaymentRecord) => void | Promise<void>;
  onGenerateMonthDues: (month: string) => Promise<void>;
  busyAction: string | null;
}

export function PaymentHistoryView({
  dataset,
  selectedMonth,
  role,
  onCreatePayment,
  onUpdatePayment,
  onDeletePayment,
  onGenerateMonthDues,
  busyAction,
}: PaymentHistoryViewProps) {
  const isAdmin = role === 'admin';
  const months = getAvailableMonths(dataset);

  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [search, setSearch] = useState('');

  // Modal state for adding/editing a payment
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<PaymentRecord | null>(null);
  const [unitId, setUnitId] = useState(dataset.units[0]?.id || '');
  const [month, setMonth] = useState(selectedMonth);
  const [dueAmount, setDueAmount] = useState(dataset.settings.defaultMonthlyFee);
  const [paidAmount, setPaidAmount] = useState(dataset.settings.defaultMonthlyFee);
  const [paidDate, setPaidDate] = useState(`${selectedMonth}-05`);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [paidByRole, setPaidByRole] = useState<'owner' | 'tenant'>('owner');
  const [payerName, setPayerName] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...dataset.payments]
      .filter((p) => {
        if (monthFilter !== 'all' && p.month !== monthFilter) return false;
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (!q) return true;
        return (
          p.flatNumber.toLowerCase().includes(q) ||
          p.payerName.toLowerCase().includes(q) ||
          p.receiptNo.toLowerCase().includes(q) ||
          p.paymentMode.toLowerCase().includes(q) ||
          p.notes.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          b.month.localeCompare(a.month) ||
          a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
      );
  }, [dataset.payments, monthFilter, statusFilter, search]);

  const totals = useMemo(() => {
    const due = filtered.reduce((s, p) => s + p.dueAmount, 0);
    const paid = filtered.reduce((s, p) => s + p.paidAmount, 0);
    return { due, paid, outstanding: Math.max(0, due - paid) };
  }, [filtered]);

  function openCreateModal() {
    const firstUnit = dataset.units[0];
    const isTenant = firstUnit?.occupancyType === 'tenant' && Boolean(firstUnit?.tenantName);
    setEditingPayment(null);
    setUnitId(firstUnit?.id || '');
    setMonth(selectedMonth);
    setDueAmount(firstUnit?.monthlyMaintenance ?? dataset.settings.defaultMonthlyFee);
    setPaidAmount(firstUnit?.monthlyMaintenance ?? dataset.settings.defaultMonthlyFee);
    setPaidDate(`${selectedMonth}-05`);
    setPaymentMode('UPI');
    setPaidByRole(isTenant ? 'tenant' : 'owner');
    setPayerName(isTenant ? firstUnit?.tenantName || '' : firstUnit?.ownerName || '');
    setReceiptNo(
      firstUnit ? `RCP-${selectedMonth.replace('-', '').slice(2)}-${firstUnit.flatNumber}` : ''
    );
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(p: PaymentRecord) {
    setEditingPayment(p);
    setUnitId(p.unitId);
    setMonth(p.month);
    setDueAmount(p.dueAmount);
    setPaidAmount(p.paidAmount);
    setPaidDate(p.paidDate || `${p.month}-05`);
    setPaymentMode(p.paymentMode);
    setPaidByRole(p.paidByRole);
    setPayerName(p.payerName);
    setReceiptNo(p.receiptNo);
    setNotes(p.notes);
    setFormError(null);
    setModalOpen(true);
  }

  function handleUnitChange(newUnitId: string) {
    setUnitId(newUnitId);
    const unit = dataset.units.find((u) => u.id === newUnitId);
    if (!unit) return;
    const isTenant = unit.occupancyType === 'tenant' && Boolean(unit.tenantName);
    setDueAmount(unit.monthlyMaintenance);
    setPaidAmount(unit.monthlyMaintenance);
    setPaidByRole(isTenant ? 'tenant' : 'owner');
    setPayerName(isTenant ? unit.tenantName : unit.ownerName);
    setReceiptNo(`RCP-${month.replace('-', '').slice(2)}-${unit.flatNumber}`);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    const status: PaymentStatus =
      paidAmount >= dueAmount && dueAmount > 0
        ? 'paid'
        : paidAmount > 0
          ? 'partial'
          : 'pending';
    try {
      if (editingPayment) {
        await onUpdatePayment(editingPayment.id, {
          month,
          dueAmount,
          paidAmount,
          status,
          paidDate: paidAmount > 0 ? paidDate : '',
          paymentMode,
          paidByRole,
          payerName,
          receiptNo,
          notes,
        });
      } else {
        await onCreatePayment({
          unitId,
          month,
          dueAmount,
          paidAmount,
          status,
          paidDate: paidAmount > 0 ? paidDate : '',
          paymentMode,
          paidByRole,
          payerName,
          receiptNo,
          notes,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save payment entry.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Totals Strip */}
      <div className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Filtered Billed Total</div>
          <div className="mt-1 text-xl font-mono font-semibold text-slate-900 tabular-nums">
            {formatRs(totals.due)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Filtered Collected</div>
          <div className="mt-1 text-xl font-mono font-semibold text-emerald-700 tabular-nums">
            {formatRs(totals.paid)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Outstanding Dues</div>
          <div
            className={`mt-1 text-xl font-mono font-semibold tabular-nums ${
              totals.outstanding > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatRs(totals.outstanding)}
          </div>
        </div>
      </div>

      {/* Filters & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search flat, payer, receipt #..."
              className="pl-9 pr-3.5 py-2 w-60 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            aria-label="Filter by month"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
          >
            <option value="all">All Months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                ['all', 'All'],
                ['paid', 'Paid'],
                ['partial', 'Partial'],
                ['pending', 'Pending'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportPaymentHistoryCsv(filtered, dataset.units, 'payment-history-log.csv')
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white/90 hover:bg-white cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportPaymentHistoryPdf(
                filtered,
                dataset.units,
                dataset.settings.buildingName,
                monthFilter === 'all' ? 'all-months' : monthFilter
              )
            }
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-[#1B365D] text-[#1B365D] bg-white/90 hover:bg-slate-50 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span>Download PDF</span>
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => onGenerateMonthDues(selectedMonth)}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>Generate {formatShortMonth(selectedMonth)} Dues</span>
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                disabled={dataset.units.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Record Payment</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Payment Logs Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Month</th>
                <th className="py-3 px-4">Flat</th>
                <th className="py-3 px-4">Payer &amp; Role</th>
                <th className="py-3 px-4">Paid Date &amp; Mode</th>
                <th className="py-3 px-4">Receipt #</th>
                <th className="py-3 px-4 text-right">Due</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4">Status</th>
                {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 9 : 8} className="py-10 px-4 text-center text-slate-500">
                    No payment logs match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                      {formatShortMonth(p.month)}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      Flat {p.flatNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900">{p.payerName || '—'}</div>
                      <div className="text-xs text-slate-500 capitalize">{p.paidByRole}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <div className="font-mono">{p.paidDate ? formatDisplayDate(p.paidDate) : '—'}</div>
                      <div className="text-slate-500">{p.paymentMode}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {p.receiptNo || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatRs(p.dueAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRs(p.paidAmount)}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium capitalize whitespace-nowrap">
                      <span
                        className={
                          p.status === 'paid'
                            ? 'text-emerald-700'
                            : p.status === 'partial'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {p.status}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="p-1.5 text-slate-500 hover:text-[#1B365D] rounded cursor-pointer"
                            aria-label={`Edit payment for Flat ${p.flatNumber}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePayment(p)}
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded cursor-pointer"
                            aria-label={`Delete payment for Flat ${p.flatNumber}`}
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
      </div>

      {/* Add / Edit Payment Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">
                {editingPayment
                  ? `Edit Payment · Flat ${editingPayment.flatNumber}`
                  : 'Record Flat Maintenance Payment'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                aria-label="Close payment modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Flat *</label>
                  <select
                    value={unitId}
                    disabled={Boolean(editingPayment)}
                    onChange={(e) => handleUnitChange(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                  >
                    {dataset.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        Flat {u.flatNumber} — {u.ownerName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Billing Month *</label>
                  <input
                    type="month"
                    required
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Due Amount (Rs.) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={dueAmount}
                    onChange={(e) => setDueAmount(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Paid Amount (Rs.) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Payment Date</label>
                  <input
                    type="date"
                    value={paidDate}
                    onChange={(e) => setPaidDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Mode</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Paid By</label>
                  <select
                    value={paidByRole}
                    onChange={(e) => setPaidByRole(e.target.value as 'owner' | 'tenant')}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="owner">Owner</option>
                    <option value="tenant">Tenant</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Receipt / UTR #</label>
                  <input
                    type="text"
                    value={receiptNo}
                    onChange={(e) => setReceiptNo(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Payer Name</label>
                  <input
                    type="text"
                    value={payerName}
                    onChange={(e) => setPayerName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Notes</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional payment note"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {formError && (
                <div className="rounded-md bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingPayment ? 'Update Payment' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
