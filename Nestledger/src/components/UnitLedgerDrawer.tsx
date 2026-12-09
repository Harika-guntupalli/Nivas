import React, { useMemo, useState } from 'react';
import { Download, Droplets, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  PAYMENT_MODES,
  type LedgerDataset,
  type PaymentMode,
  type PaymentRecord,
  type PaymentStatus,
  type UnitRecord,
  type UserRole,
  type WaterReadingRecord,
} from '../types/ledger';
import {
  computeReadingWaterCharge,
  computeWaterMonthSummary,
  computeWaterUsage,
  formatDisplayDate,
  formatMeterReading,
  formatRs,
  formatShortMonth,
} from '../lib/format';
import { exportPaymentHistoryCsv } from '../lib/exportUtils';

interface UnitLedgerDrawerProps {
  dataset: LedgerDataset;
  unit: UnitRecord | null;
  payments: PaymentRecord[];
  waterReadings: WaterReadingRecord[];
  defaultMonth: string;
  role: UserRole;
  onClose: () => void;
  onEditUnit: (unit: UnitRecord) => void;
  onDeleteUnit: (unit: UnitRecord) => void;
  onCreatePayment: (
    payload: Omit<PaymentRecord, 'id' | 'flatNumber' | 'updatedAt'>
  ) => Promise<void>;
  onUpdatePayment: (
    id: string,
    payload: Omit<PaymentRecord, 'id' | 'unitId' | 'flatNumber' | 'updatedAt'>
  ) => Promise<void>;
  onDeletePayment: (payment: PaymentRecord) => Promise<void>;
  onAddWaterReading: (unitId: string) => void;
  onEditWaterReading: (reading: WaterReadingRecord, focusEndReading?: boolean) => void;
  onDeleteWaterReading: (reading: WaterReadingRecord) => void;
}

export function UnitLedgerDrawer({
  dataset,
  unit,
  payments,
  waterReadings,
  defaultMonth,
  role,
  onClose,
  onEditUnit,
  onDeleteUnit,
  onCreatePayment,
  onUpdatePayment,
  onDeletePayment,
  onAddWaterReading,
  onEditWaterReading,
  onDeleteWaterReading,
}: UnitLedgerDrawerProps) {
  const isAdmin = role === 'admin';
  const [formOpen, setFormOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<PaymentRecord | null>(null);
  const [month, setMonth] = useState(defaultMonth);
  const [dueAmount, setDueAmount] = useState(2000);
  const [paidAmount, setPaidAmount] = useState(2000);
  const [paidDate, setPaidDate] = useState(`${defaultMonth}-05`);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [paidByRole, setPaidByRole] = useState<'owner' | 'tenant'>('owner');
  const [payerName, setPayerName] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unitPayments = useMemo(() => {
    if (!unit) return [];
    return payments
      .filter((p) => p.unitId === unit.id)
      .sort((a, b) => b.month.localeCompare(a.month) || b.paidDate.localeCompare(a.paidDate));
  }, [unit, payments]);

  const unitWaterReadings = useMemo(() => {
    if (!unit) return [];
    return waterReadings
      .filter((w) => w.unitId === unit.id)
      .sort(
        (a, b) =>
          b.month.localeCompare(a.month) ||
          a.meterName.localeCompare(b.meterName, undefined, { numeric: true })
      );
  }, [unit, waterReadings]);

  if (!unit) return null;

  const totalDue = unitPayments.reduce((s, p) => s + p.dueAmount, 0) + unit.openingBalance;
  const totalPaid = unitPayments.reduce((s, p) => s + p.paidAmount, 0);
  const balance = Math.max(0, totalDue - totalPaid);

  function openNewPayment() {
    if (!unit) return;
    const isTenant = unit.occupancyType === 'tenant' && Boolean(unit.tenantName);
    setEditingPayment(null);
    setMonth(defaultMonth);
    setDueAmount(unit.monthlyMaintenance);
    setPaidAmount(unit.monthlyMaintenance);
    setPaidDate(`${defaultMonth}-05`);
    setPaymentMode('UPI');
    setPaidByRole(isTenant ? 'tenant' : 'owner');
    setPayerName(isTenant ? unit.tenantName : unit.ownerName);
    setReceiptNo(`RCP-${defaultMonth.replace('-', '').slice(2)}-${unit.flatNumber}`);
    setNotes('');
    setError(null);
    setFormOpen(true);
  }

  function openEditPayment(p: PaymentRecord) {
    setEditingPayment(p);
    setMonth(p.month);
    setDueAmount(p.dueAmount);
    setPaidAmount(p.paidAmount);
    setPaidDate(p.paidDate || `${p.month}-05`);
    setPaymentMode(p.paymentMode);
    setPaidByRole(p.paidByRole);
    setPayerName(p.payerName);
    setReceiptNo(p.receiptNo);
    setNotes(p.notes);
    setError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!unit) return;
    setError(null);
    setSaving(true);
    const derivedStatus: PaymentStatus =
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
          status: derivedStatus,
          paidDate: paidAmount > 0 ? paidDate : '',
          paymentMode,
          paidByRole,
          payerName,
          receiptNo,
          notes,
        });
      } else {
        await onCreatePayment({
          unitId: unit.id,
          month,
          dueAmount,
          paidAmount,
          status: derivedStatus,
          paidDate: paidAmount > 0 ? paidDate : '',
          paymentMode,
          paidByRole,
          payerName,
          receiptNo,
          notes,
        });
      }
      setFormOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save ledger entry.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 flex justify-end"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="px-6 py-5 bg-[#1B365D] text-white flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-300">Individual Unit Ledger</div>
            <h3 className="text-xl font-bold text-white font-mono">
              Flat {unit.flatNumber}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => onEditUnit(unit)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Flat</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteUnit(unit)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-red-600/80 hover:bg-red-600 text-white transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-300 hover:text-white rounded cursor-pointer"
              aria-label="Close unit ledger"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Owner & Tenant Contact Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-5 border-b border-slate-200 text-sm">
            <div>
              <div className="text-xs font-semibold text-slate-500">Owner</div>
              <div className="mt-1 font-semibold text-slate-900">{unit.ownerName}</div>
              <div className="text-xs font-mono text-slate-600">{unit.ownerPhone || 'No phone'}</div>
              <div className="text-xs text-slate-500">{unit.ownerEmail || 'No email'}</div>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-500">
                Occupancy ·{' '}
                {unit.occupancyType === 'tenant'
                  ? 'Tenant-Occupied'
                  : unit.occupancyType === 'vacant'
                    ? 'Vacant'
                    : 'Owner-Occupied'}
              </div>
              {unit.occupancyType === 'tenant' && unit.tenantName ? (
                <>
                  <div className="mt-1 font-semibold text-slate-900">{unit.tenantName}</div>
                  <div className="text-xs font-mono text-slate-600">
                    {unit.tenantPhone || 'No phone'}
                  </div>
                  <div className="text-xs text-slate-500">
                    {unit.leaseStart ? `Lease since ${formatDisplayDate(unit.leaseStart)}` : unit.tenantEmail}
                  </div>
                </>
              ) : (
                <div className="mt-1 text-xs text-slate-500">
                  Monthly Maintenance: <span className="font-mono font-semibold text-slate-800">{formatRs(unit.monthlyMaintenance)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Unit Ledger Totals */}
          <div className="grid grid-cols-3 border border-slate-200 rounded-md divide-x divide-slate-200">
            <div className="p-3.5">
              <div className="text-xs text-slate-500">Total Billed</div>
              <div className="mt-1 text-base font-mono font-semibold text-slate-900 tabular-nums">
                {formatRs(totalDue)}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-slate-500">Total Paid</div>
              <div className="mt-1 text-base font-mono font-semibold text-emerald-700 tabular-nums">
                {formatRs(totalPaid)}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-xs text-slate-500">Balance Due</div>
              <div
                className={`mt-1 text-base font-mono font-semibold tabular-nums ${
                  balance > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {formatRs(balance)}
              </div>
            </div>
          </div>

          {/* Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900">Payment History Log</h4>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportPaymentHistoryCsv(
                    unitPayments,
                    [unit],
                    `flat-${unit.flatNumber}-ledger.csv`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={openNewPayment}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Record Payment</span>
                </button>
              )}
            </div>
          </div>

          {/* Inline Admin Payment Editor */}
          {isAdmin && formOpen && (
            <form
              onSubmit={handleSave}
              className="border border-slate-300 bg-slate-50 rounded-md p-4 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#1B365D]">
                  {editingPayment ? 'Edit Ledger Entry' : 'New Payment / Due Entry'}
                </div>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Month *</label>
                  <input
                    type="month"
                    required
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Due (Rs.) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={dueAmount}
                    onChange={(e) => setDueAmount(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Paid (Rs.) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Paid Date</label>
                  <input
                    type="date"
                    value={paidDate}
                    onChange={(e) => setPaidDate(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Mode</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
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
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="owner">Owner</option>
                    <option value="tenant">Tenant</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Payer Name</label>
                  <input
                    type="text"
                    value={payerName}
                    onChange={(e) => setPayerName(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Receipt / UTR No.</label>
                  <input
                    type="text"
                    value={receiptNo}
                    onChange={(e) => setReceiptNo(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
              </div>

              {error && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 text-xs font-medium rounded bg-[#1B365D] text-white hover:bg-[#142A4A] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Entry'}
                </button>
              </div>
            </form>
          )}

          {/* Chronological Ledger Table */}
          <div className="border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Month</th>
                  <th className="py-2.5 px-3">Payer &amp; Receipt</th>
                  <th className="py-2.5 px-3 text-right">Due</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3">Status</th>
                  {isAdmin && <th className="py-2.5 px-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {unitPayments.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 6 : 5} className="py-8 px-4 text-center text-slate-500">
                      No payment entries logged for Flat {unit.flatNumber} yet.
                    </td>
                  </tr>
                ) : (
                  unitPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">
                          {formatShortMonth(p.month)}
                        </div>
                        <div className="font-mono text-slate-500">
                          {p.paidDate ? formatDisplayDate(p.paidDate) : 'Unpaid'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-900">{p.payerName || '—'}</div>
                        <div className="font-mono text-slate-500">
                          {p.paymentMode}
                          {p.receiptNo ? ` · ${p.receiptNo}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatRs(p.dueAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatRs(p.paidAmount)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`font-medium capitalize ${
                            p.status === 'paid'
                              ? 'text-emerald-700'
                              : p.status === 'partial'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditPayment(p)}
                              className="p-1 text-slate-500 hover:text-[#1B365D] cursor-pointer"
                              aria-label="Edit payment"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeletePayment(p)}
                              className="p-1 text-slate-500 hover:text-red-700 cursor-pointer"
                              aria-label="Delete payment"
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

          {/* Per-Flat Water Meter Readings Section */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Droplets className="w-4 h-4 text-[#1B365D]" />
                <span>Water Meter Readings</span>
              </h4>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onAddWaterReading(unit.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Meter Reading</span>
                </button>
              )}
            </div>

            <div className="border border-slate-200 rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Month &amp; Meter</th>
                    <th className="py-2.5 px-3 text-right">Start</th>
                    <th className="py-2.5 px-3 text-right">End</th>
                    <th className="py-2.5 px-3 text-right">Usage</th>
                    <th className="py-2.5 px-3 text-right">Charge</th>
                    {isAdmin && <th className="py-2.5 px-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {unitWaterReadings.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isAdmin ? 6 : 5}
                        className="py-6 px-4 text-center text-slate-500"
                      >
                        No water meter readings logged for Flat {unit.flatNumber} yet.
                      </td>
                    </tr>
                  ) : (
                    unitWaterReadings.map((w) => {
                      const usage = computeWaterUsage(w);
                      const monthSummary = computeWaterMonthSummary(dataset, w.month);
                      const charge = computeReadingWaterCharge(
                        w,
                        monthSummary.effectiveRatePerUnit
                      );
                      return (
                        <tr key={w.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-medium text-slate-900">
                              {formatShortMonth(w.month)} · {w.meterName}
                            </div>
                            {w.meterNumber && (
                              <div className="font-mono text-slate-500">#{w.meterNumber}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-slate-900">
                              {formatMeterReading(w.startReading)}
                            </div>
                            <div className="text-slate-400">{formatDisplayDate(w.startDate)}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {w.endReading !== null ? (
                              <>
                                <div className="font-semibold text-slate-900">
                                  {formatMeterReading(w.endReading)}
                                </div>
                                <div className="text-slate-400">
                                  {formatDisplayDate(w.endDate)}
                                </div>
                              </>
                            ) : isAdmin ? (
                              <button
                                type="button"
                                onClick={() => onEditWaterReading(w, true)}
                                className="px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-sans font-medium cursor-pointer"
                              >
                                Enter End
                              </button>
                            ) : (
                              <span className="text-amber-700">Pending</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#1B365D] whitespace-nowrap">
                            {usage !== null
                              ? `${formatMeterReading(usage)} ${w.unitLabel}`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                            {charge !== null && monthSummary.effectiveRatePerUnit > 0
                              ? formatRs(charge)
                              : '—'}
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onEditWaterReading(w, false)}
                                  className="p-1 text-slate-500 hover:text-[#1B365D] cursor-pointer"
                                  aria-label="Edit water reading"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteWaterReading(w)}
                                  className="p-1 text-slate-500 hover:text-red-700 cursor-pointer"
                                  aria-label="Delete water reading"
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
          </div>
        </div>
      </aside>
    </div>
  );
}
