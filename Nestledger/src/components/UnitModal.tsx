import React, { useEffect, useState } from 'react';
import { Trash2, UserMinus, X } from 'lucide-react';
import type { OccupancyType, UnitRecord } from '../types/ledger';

interface UnitModalProps {
  open: boolean;
  defaultMonthlyFee: number;
  editingUnit: UnitRecord | null;
  onClose: () => void;
  onSave: (
    payload: Omit<UnitRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) => Promise<void>;
  onRequestDelete?: (unit: UnitRecord) => void;
}

const EMPTY_FORM: Omit<UnitRecord, 'id' | 'updatedAt'> = {
  flatNumber: '',
  floor: 1,
  monthlyMaintenance: 2000,
  occupancyType: 'owner',
  ownerName: '',
  ownerPhone: '',
  ownerEmail: '',
  tenantName: '',
  tenantPhone: '',
  tenantEmail: '',
  leaseStart: '',
  openingBalance: 0,
  notes: '',
};

export function UnitModal({
  open,
  defaultMonthlyFee,
  editingUnit,
  onClose,
  onSave,
  onRequestDelete,
}: UnitModalProps) {
  const [form, setForm] = useState<Omit<UnitRecord, 'id' | 'updatedAt'>>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (editingUnit) {
      setForm({
        flatNumber: editingUnit.flatNumber,
        floor: editingUnit.floor,
        monthlyMaintenance: editingUnit.monthlyMaintenance,
        occupancyType: editingUnit.occupancyType,
        ownerName: editingUnit.ownerName,
        ownerPhone: editingUnit.ownerPhone,
        ownerEmail: editingUnit.ownerEmail,
        tenantName: editingUnit.tenantName,
        tenantPhone: editingUnit.tenantPhone,
        tenantEmail: editingUnit.tenantEmail,
        leaseStart: editingUnit.leaseStart,
        openingBalance: editingUnit.openingBalance,
        notes: editingUnit.notes,
      });
    } else {
      setForm({
        ...EMPTY_FORM,
        monthlyMaintenance: defaultMonthlyFee,
      });
    }
  }, [open, editingUnit, defaultMonthlyFee]);

  if (!open) return null;

  function handleRemoveTenant() {
    setForm((f) => ({
      ...f,
      occupancyType: 'owner',
      tenantName: '',
      tenantPhone: '',
      tenantEmail: '',
      leaseStart: '',
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await onSave(form, editingUnit?.id ?? null);
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save flat details.');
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
        className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">
            {editingUnit ? `Edit Flat ${editingUnit.flatNumber}` : 'Add Flat & Resident Record'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Flat Number *</label>
              <input
                type="text"
                required
                value={form.flatNumber}
                onChange={(e) => setForm((f) => ({ ...f, flatNumber: e.target.value }))}
                placeholder="e.g. 101"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Floor *</label>
              <input
                type="number"
                required
                min={0}
                max={100}
                value={form.floor}
                onChange={(e) => setForm((f) => ({ ...f, floor: Number(e.target.value) }))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Monthly Fee (Rs.) *
              </label>
              <input
                type="number"
                required
                min={0}
                step="1"
                value={form.monthlyMaintenance}
                onChange={(e) =>
                  setForm((f) => ({ ...f, monthlyMaintenance: Number(e.target.value) }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Occupancy Status</label>
              <select
                value={form.occupancyType}
                onChange={(e) =>
                  setForm((f) => ({ ...f, occupancyType: e.target.value as OccupancyType }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              >
                <option value="owner">Owner-Occupied</option>
                <option value="tenant">Tenant-Occupied</option>
                <option value="vacant">Vacant</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Prior Opening Balance (Rs.)
              </label>
              <input
                type="number"
                step="1"
                value={form.openingBalance}
                onChange={(e) =>
                  setForm((f) => ({ ...f, openingBalance: Number(e.target.value) }))
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
          </div>

          {/* Owner Information */}
          <div className="pt-4 border-t border-slate-200">
            <h4 className="text-xs font-semibold text-[#1B365D]">Owner Details</h4>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Owner Name *</label>
                <input
                  type="text"
                  required
                  value={form.ownerName}
                  onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))}
                  placeholder="Enter owner name"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Owner Phone</label>
                <input
                  type="text"
                  value={form.ownerPhone}
                  onChange={(e) => setForm((f) => ({ ...f, ownerPhone: e.target.value }))}
                  placeholder="Phone number"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Owner Email</label>
                <input
                  type="email"
                  value={form.ownerEmail}
                  onChange={(e) => setForm((f) => ({ ...f, ownerEmail: e.target.value }))}
                  placeholder="Email address"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
            </div>
          </div>

          {/* Tenant Information when Tenant-Occupied */}
          {form.occupancyType === 'tenant' && (
            <div className="pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#1B365D]">Tenant Details</h4>
                {(form.tenantName || form.tenantPhone || form.tenantEmail) && (
                  <button
                    type="button"
                    onClick={handleRemoveTenant}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    <span>Remove Tenant</span>
                  </button>
                )}
              </div>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Tenant Name</label>
                  <input
                    type="text"
                    value={form.tenantName}
                    onChange={(e) => setForm((f) => ({ ...f, tenantName: e.target.value }))}
                    placeholder="Enter tenant name"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Tenant Phone</label>
                  <input
                    type="text"
                    value={form.tenantPhone}
                    onChange={(e) => setForm((f) => ({ ...f, tenantPhone: e.target.value }))}
                    placeholder="Phone number"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Tenant Email</label>
                  <input
                    type="email"
                    value={form.tenantEmail}
                    onChange={(e) => setForm((f) => ({ ...f, tenantEmail: e.target.value }))}
                    placeholder="Email address"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Lease Start</label>
                  <input
                    type="date"
                    value={form.leaseStart}
                    onChange={(e) => setForm((f) => ({ ...f, leaseStart: e.target.value }))}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">Notes</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Parking slot, agreement notes, etc."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-md bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800"
            >
              {formError}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
            <div>
              {editingUnit && onRequestDelete && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestDelete(editingUnit);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-red-200 text-red-700 bg-white hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Flat</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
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
                {saving ? 'Saving...' : editingUnit ? 'Update Flat' : 'Save Flat'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
