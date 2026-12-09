import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  PAYMENT_MODES,
  type CorpusTransactionRecord,
  type CorpusTransactionType,
  type PaymentMode,
  type UnitRecord,
} from '../types/ledger';

interface CorpusModalProps {
  open: boolean;
  defaultMonth: string;
  defaultType: CorpusTransactionType;
  editingTransaction: CorpusTransactionRecord | null;
  units: UnitRecord[];
  onClose: () => void;
  onSave: (
    payload: Omit<CorpusTransactionRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) => Promise<void>;
}

export function CorpusModal({
  open,
  defaultMonth,
  defaultType,
  editingTransaction,
  units,
  onClose,
  onSave,
}: CorpusModalProps) {
  const [type, setType] = useState<CorpusTransactionType>(defaultType);
  const [month, setMonth] = useState(defaultMonth);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [date, setDate] = useState(`${defaultMonth}-10`);
  const [flatNumber, setFlatNumber] = useState('');
  const [vendor, setVendor] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Bank Transfer');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingTransaction) {
      setType(editingTransaction.type);
      setMonth(editingTransaction.month);
      setTitle(editingTransaction.title);
      setAmount(editingTransaction.amount);
      setDate(editingTransaction.date);
      setFlatNumber(editingTransaction.flatNumber);
      setVendor(editingTransaction.vendor);
      setPaymentMode(editingTransaction.paymentMode);
      setNotes(editingTransaction.notes);
    } else {
      setType(defaultType);
      setMonth(defaultMonth);
      setTitle('');
      setAmount(0);
      setDate(`${defaultMonth}-10`);
      setFlatNumber('');
      setVendor('');
      setPaymentMode('Bank Transfer');
      setNotes('');
    }
  }, [open, editingTransaction, defaultMonth, defaultType]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Description / title is required.');
      return;
    }
    if (amount <= 0) {
      setError('Amount must be greater than zero.');
      return;
    }
    setSaving(true);
    try {
      await onSave(
        {
          month,
          type,
          title: title.trim(),
          amount,
          date,
          flatNumber: type === 'addition' ? flatNumber.trim() : '',
          vendor: type === 'expense' ? vendor.trim() : '',
          paymentMode,
          notes: notes.trim(),
        },
        editingTransaction?.id ?? null
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save corpus entry.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">
            {editingTransaction
              ? 'Edit Corpus Entry'
              : type === 'addition'
                ? 'Add Corpus Fund Contribution'
                : 'Add Corpus Fund Expense'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
            aria-label="Close corpus modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Segmented Type Selector */}
          <div>
            <div className="text-xs font-medium text-slate-700 mb-1.5">Entry Type</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setType('addition')}
                className={`py-2 px-3 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  type === 'addition'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                + Corpus Fund Addition
              </button>
              <button
                type="button"
                onClick={() => setType('expense')}
                className={`py-2 px-3 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  type === 'expense'
                    ? 'bg-white text-red-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                - Corpus Fund Expense
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              {type === 'addition' ? 'Corpus Fund Source / Description *' : 'Corpus Expense Title *'}
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                type === 'addition'
                  ? 'e.g. Special Corpus Contribution, FD Interest, New Flat Deposit'
                  : 'e.g. Lift Overhaul, Terrace Waterproofing, Borewell Motor'
              }
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Amount (Rs.) *</label>
              <input
                type="number"
                required
                min={1}
                step="any"
                value={amount || ''}
                onChange={(e) => setAmount(Number(e.target.value))}
                placeholder="10000"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Statement Month *</label>
              <input
                type="month"
                required
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Date *</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {type === 'addition' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  From Flat (optional)
                </label>
                {units.length > 0 ? (
                  <select
                    value={flatNumber}
                    onChange={(e) => setFlatNumber(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  >
                    <option value="">General / All Members</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.flatNumber}>
                        Flat {u.flatNumber} — {u.ownerName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={flatNumber}
                    onChange={(e) => setFlatNumber(e.target.value)}
                    placeholder="Optional flat number"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  />
                )}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Vendor / Contractor (optional)
                </label>
                <input
                  type="text"
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  placeholder="Contractor or supplier name"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700">Payment Mode</label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notes / Reference</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receipt number, invoice reference, or committee approval note"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          {error && (
            <div className="rounded-md bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? 'Saving...'
                : editingTransaction
                  ? 'Update Corpus Entry'
                  : type === 'addition'
                    ? 'Add Corpus Fund'
                    : 'Add Corpus Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
