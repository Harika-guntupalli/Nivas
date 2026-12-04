import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type ExpenseCategory,
  type ExpenseRecord,
  type PaymentMode,
} from '../types/ledger';

interface ExpenseModalProps {
  open: boolean;
  defaultMonth: string;
  editingExpense: ExpenseRecord | null;
  onClose: () => void;
  onSave: (
    payload: Omit<ExpenseRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) => Promise<void>;
}

export function ExpenseModal({
  open,
  defaultMonth,
  editingExpense,
  onClose,
  onSave,
}: ExpenseModalProps) {
  const [month, setMonth] = useState(defaultMonth);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Water Tanker');
  const [amount, setAmount] = useState<number>(0);
  const [date, setDate] = useState(`${defaultMonth}-10`);
  const [quantityNote, setQuantityNote] = useState('');
  const [vendor, setVendor] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [isRecurring, setIsRecurring] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingExpense) {
      setMonth(editingExpense.month);
      setTitle(editingExpense.title);
      setCategory(editingExpense.category);
      setAmount(editingExpense.amount);
      setDate(editingExpense.date);
      setQuantityNote(editingExpense.quantityNote);
      setVendor(editingExpense.vendor);
      setPaymentMode(editingExpense.paymentMode);
      setIsRecurring(editingExpense.isRecurring);
      setNotes(editingExpense.notes);
    } else {
      setMonth(defaultMonth);
      setTitle('');
      setCategory('Water Tanker');
      setAmount(0);
      setDate(`${defaultMonth}-10`);
      setQuantityNote('');
      setVendor('');
      setPaymentMode('UPI');
      setIsRecurring(false);
      setNotes('');
    }
  }, [open, editingExpense, defaultMonth]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Expense item title is required.');
      return;
    }
    if (amount <= 0) {
      setError('Expense amount must be greater than zero.');
      return;
    }
    setSaving(true);
    try {
      await onSave(
        {
          month,
          title: title.trim(),
          category,
          amount,
          date,
          quantityNote: quantityNote.trim(),
          vendor: vendor.trim(),
          paymentMode,
          isRecurring,
          notes: notes.trim(),
        },
        editingExpense?.id ?? null
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save expense.');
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
            {editingExpense ? 'Edit Building Expense' : 'Add Building / Utility Expense'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
            aria-label="Close expense modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Expense Item *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Water Tanker (3 tankers)"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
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
                placeholder="3000"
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
              <label className="block text-xs font-medium text-slate-700">Expense Date *</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Quantity / Meter Note</label>
              <input
                type="text"
                value={quantityNote}
                onChange={(e) => setQuantityNote(e.target.value)}
                placeholder="e.g. 2 tankers"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Vendor / Payee</label>
              <input
                type="text"
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="Vendor or staff name"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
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
            <label className="block text-xs font-medium text-slate-700">Notes / Bill Reference</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional invoice number or explanation"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isRecurring}
              onChange={(e) => setIsRecurring(e.target.checked)}
              className="rounded border-slate-300 text-[#1B365D] focus:ring-[#1B365D]"
            />
            <span>Mark as recurring monthly utility / staff expense</span>
          </label>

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
              {saving ? 'Saving...' : editingExpense ? 'Update Expense' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
