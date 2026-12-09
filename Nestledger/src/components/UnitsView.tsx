import React, { useMemo, useState } from 'react';
import { BookOpen, Droplets, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type {
  LedgerDataset,
  OccupancyType,
  UnitRecord,
  UserRole,
} from '../types/ledger';
import { computeWaterUsage, formatMeterReading, formatRs } from '../lib/format';

interface UnitsViewProps {
  dataset: LedgerDataset;
  selectedMonth: string;
  role: UserRole;
  onOpenLedger: (unit: UnitRecord) => void;
  onOpenWaterForUnit: (unit: UnitRecord) => void;
  onAddUnit: () => void;
  onEditUnit: (unit: UnitRecord) => void;
  onDeleteUnit: (unit: UnitRecord) => void | Promise<void>;
}

export function UnitsView({
  dataset,
  selectedMonth,
  role,
  onOpenLedger,
  onOpenWaterForUnit,
  onAddUnit,
  onEditUnit,
  onDeleteUnit,
}: UnitsViewProps) {
  const isAdmin = role === 'admin';
  const [search, setSearch] = useState('');
  const [occupancyFilter, setOccupancyFilter] = useState<'all' | OccupancyType>('all');

  const unitSummaries = useMemo(() => {
    const allWater = dataset.waterReadings ?? [];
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

      const monthWater = allWater.filter(
        (w) => w.unitId === unit.id && w.month === selectedMonth
      );
      const completedWaterUsage = monthWater.reduce((sum, r) => {
        const u = computeWaterUsage(r);
        return sum + (u ?? 0);
      }, 0);
      const waterUnitLabel = monthWater[0]?.unitLabel ?? 'Units';
      const hasCompletedWater = monthWater.some((r) => r.endReading !== null);

      return {
        unit,
        totalPaid,
        outstanding,
        monthStatus,
        monthPaid,
        waterCount: monthWater.length,
        hasCompletedWater,
        completedWaterUsage: Math.round(completedWaterUsage * 100) / 100,
        waterUnitLabel,
      };
    });
  }, [dataset.units, dataset.payments, dataset.waterReadings, selectedMonth]);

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

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200">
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
            onClick={onAddUnit}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Flat / Resident</span>
          </button>
        )}
      </div>

      {/* Units Directory Table */}
      <div className="bg-white/90 backdrop-blur-sm border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        {dataset.units.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <h3 className="text-base font-semibold text-slate-900">
              No flats or residents added yet
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
              Create your apartment flats with owner and tenant details to track monthly
              maintenance collections, unit ledgers, and payment history.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={onAddUnit}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Add First Flat</span>
              </button>
            )}
          </div>
        ) : (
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
                      No flats match the current search or filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map(
                    ({
                      unit,
                      outstanding,
                      monthStatus,
                      waterCount,
                      hasCompletedWater,
                      completedWaterUsage,
                      waterUnitLabel,
                    }) => (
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
                            onClick={() => onOpenWaterForUnit(unit)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[#1B365D]/30 text-[#1B365D] bg-blue-50/40 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="View or edit water meter reading for this flat"
                          >
                            <Droplets className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {hasCompletedWater
                                ? `${formatMeterReading(completedWaterUsage)} ${waterUnitLabel}`
                                : waterCount > 0
                                  ? 'Water (Open)'
                                  : 'Water'}
                            </span>
                          </button>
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
                                onClick={() => onEditUnit(unit)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                                aria-label={`Edit Flat ${unit.flatNumber}`}
                              >
                                <Pencil className="w-3.5 h-3.5 shrink-0" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteUnit(unit)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-red-200 text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                                aria-label={`Delete Flat ${unit.flatNumber}`}
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Delete</span>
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
        )}
      </div>
    </div>
  );
}
