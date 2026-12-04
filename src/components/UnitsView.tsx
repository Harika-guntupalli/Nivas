import React, { useMemo, useState } from 'react';
import { BookOpen, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  LedgerDataset,
  OccupancyType,
  UnitRecord,
  UserRole,
} from '../types/ledger';
import { formatRs } from '../lib/format';

interface UnitsViewProps {
  dataset: LedgerDataset;
  selectedMonth: string;
  role: UserRole;
  onOpenLedger: (unit: UnitRecord) => void;
  onSaveUnit: (
    payload: Omit<UnitRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) => Promise<void>;
  onDeleteUnit: (unit: UnitRecord) => void | Promise<void>;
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

export function UnitsView({
  dataset,
  selectedMonth,
  role,
  onOpenLedger,
  onSaveUnit,
  onDeleteUnit,
}: UnitsViewProps) {
  const isAdmin = role === 'admin';
  const [search, setSearch] = useState('');
  const [occupancyFilter, setOccupancyFilter] = useState<'all' | OccupancyType>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<UnitRecord | null>(null);
  const [form, setForm] = useState<Omit<UnitRecord, 'id' | 'updatedAt'>>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const unitSummaries = useMemo(() => {
    return dataset.units.map((unit) => {
      const unitPayments = dataset.payments.filter((p) => p.unitId === unit.id);
      const totalDue = unitPayments.reduce((s, p) => s + p.dueAmount, 0) + unit.openingBalance;
      const totalPaid = unitPayments.reduce((s, p) => s + p.paidAmount, 0);
      const outstanding = Math.max(0, totalDue - totalPaid);

      const monthPayments = unitPayments.filter((p) => p.month === selectedMonth);
      const monthDue =
        monthPayments.length > 0
          ? monthPayments.reduce((s, p) => s + p.dueAmount, 0)
          : unit.monthlyMaintenance;
      const monthPaid = monthPayments.reduce((s, p) => s + p.paidAmount, 0);
      const monthStatus =
        monthPaid >= monthDue && monthDue > 0
          ? 'Paid'
          : monthPaid > 0
            ? 'Partial'
            : 'Pending';

      return { unit, totalPaid, outstanding, monthStatus, monthPaid };
    });
  }, [dataset.units, dataset.payments, selectedMonth]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unitSummaries.filter(({ unit }) => {
      if (occupancyFilter !== 'all' && unit.occupancyType !== occupancyFilter) {
        return false;
      }
      if (!q) return true;
      return (
        unit.flatNumber.toLowerCase().includes(q) ||
        unit.ownerName.toLowerCase().includes(q) ||
        unit.tenantName.toLowerCase().includes(q) ||
        unit.ownerPhone.toLowerCase().includes(q) ||
        unit.tenantPhone.toLowerCase().includes(q)
      );
    });
  }, [unitSummaries, search, occupancyFilter]);

  const counts = useMemo(() => {
    const owner = dataset.units.filter((u) => u.occupancyType === 'owner').length;
    const tenant = dataset.units.filter((u) => u.occupancyType === 'tenant').length;
    const vacant = dataset.units.filter((u) => u.occupancyType === 'vacant').length;
    return { total: dataset.units.length, owner, tenant, vacant };
  }, [dataset.units]);

  function openCreateModal() {
    setEditingUnit(null);
    setForm({
      ...EMPTY_FORM,
      monthlyMaintenance: dataset.settings.defaultMonthlyFee,
    });
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(unit: UnitRecord) {
    setEditingUnit(unit);
    setForm({
      flatNumber: unit.flatNumber,
      floor: unit.floor,
      monthlyMaintenance: unit.monthlyMaintenance,
      occupancyType: unit.occupancyType,
      ownerName: unit.ownerName,
      ownerPhone: unit.ownerPhone,
      ownerEmail: unit.ownerEmail,
      tenantName: unit.tenantName,
      tenantPhone: unit.tenantPhone,
      tenantEmail: unit.tenantEmail,
      leaseStart: unit.leaseStart,
      openingBalance: unit.openingBalance,
      notes: unit.notes,
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await onSaveUnit(form, editingUnit?.id ?? null);
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save flat details.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Flats</div>
          <div className="mt-1 text-xl font-mono font-semibold text-slate-900 tabular-nums">
            {counts.total}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Owner-Occupied</div>
          <div className="mt-1 text-xl font-mono font-semibold text-slate-900 tabular-nums">
            {counts.owner}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Tenant-Occupied</div>
          <div className="mt-1 text-xl font-mono font-semibold text-slate-900 tabular-nums">
            {counts.tenant}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Vacant Units</div>
          <div className="mt-1 text-xl font-mono font-semibold text-slate-900 tabular-nums">
            {counts.vacant}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search flat, owner, tenant, phone..."
              className="pl-9 pr-3.5 py-2 w-64 sm:w-72 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                ['all', 'All'],
                ['owner', 'Owners'],
                ['tenant', 'Tenants'],
                ['vacant', 'Vacant'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setOccupancyFilter(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  occupancyFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Flat / Resident</span>
          </button>
        )}
      </div>

      {/* Units Directory Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">Flat</th>
                <th className="py-3 px-4">Owner Details</th>
                <th className="py-3 px-4">Tenant Details</th>
                <th className="py-3 px-4 whitespace-nowrap">Occupancy</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Monthly Fee</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Balance Due</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Ledger &amp; Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                    No units match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map(({ unit, outstanding, monthStatus }) => (
                  <tr key={unit.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">
                        Flat {unit.flatNumber}
                      </div>
                      <div className="text-xs text-slate-500">Floor {unit.floor}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{unit.ownerName}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {unit.ownerPhone || unit.ownerEmail || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {unit.occupancyType === 'tenant' && unit.tenantName ? (
                        <>
                          <div className="font-medium text-slate-900">{unit.tenantName}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            {unit.tenantPhone || unit.tenantEmail || '—'}
                          </div>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-xs font-medium text-slate-800 capitalize">
                        {unit.occupancyType === 'owner'
                          ? 'Owner-Occupied'
                          : unit.occupancyType === 'tenant'
                            ? 'Tenant-Occupied'
                            : 'Vacant'}
                      </div>
                      <div
                        className={`text-xs ${
                          monthStatus === 'Paid'
                            ? 'text-emerald-700'
                            : monthStatus === 'Partial'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {monthStatus} ({selectedMonth})
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRs(unit.monthlyMaintenance)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        outstanding > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {outstanding > 0 ? formatRs(outstanding) : 'Settled'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenLedger(unit)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>Ledger</span>
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(unit)}
                              className="p-1.5 text-slate-500 hover:text-[#1B365D] rounded cursor-pointer"
                              aria-label={`Edit Flat ${unit.flatNumber}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteUnit(unit)}
                              className="p-1.5 text-slate-500 hover:text-red-700 rounded cursor-pointer"
                              aria-label={`Delete Flat ${unit.flatNumber}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Unit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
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
                onClick={() => setModalOpen(false)}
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
                    placeholder="e.g. 601"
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
                      placeholder="Full name"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Owner Phone</label>
                    <input
                      type="text"
                      value={form.ownerPhone}
                      onChange={(e) => setForm((f) => ({ ...f, ownerPhone: e.target.value }))}
                      placeholder="+91 98480..."
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Owner Email</label>
                    <input
                      type="email"
                      value={form.ownerEmail}
                      onChange={(e) => setForm((f) => ({ ...f, ownerEmail: e.target.value }))}
                      placeholder="owner@example.com"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                    />
                  </div>
                </div>
              </div>

              {/* Tenant Information when Tenant-Occupied */}
              {form.occupancyType === 'tenant' && (
                <div className="pt-4 border-t border-slate-200">
                  <h4 className="text-xs font-semibold text-[#1B365D]">Tenant Details</h4>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Tenant Name</label>
                      <input
                        type="text"
                        value={form.tenantName}
                        onChange={(e) => setForm((f) => ({ ...f, tenantName: e.target.value }))}
                        placeholder="Tenant full name"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Tenant Phone</label>
                      <input
                        type="text"
                        value={form.tenantPhone}
                        onChange={(e) => setForm((f) => ({ ...f, tenantPhone: e.target.value }))}
                        placeholder="+91 90001..."
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Tenant Email</label>
                      <input
                        type="email"
                        value={form.tenantEmail}
                        onChange={(e) => setForm((f) => ({ ...f, tenantEmail: e.target.value }))}
                        placeholder="tenant@example.com"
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
                  {saving ? 'Saving...' : editingUnit ? 'Update Unit' : 'Save Flat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
