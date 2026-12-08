import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Check,
  Download,
  Droplets,
  FileDown,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  BuildingSettings,
  LedgerDataset,
  UserRole,
  WaterBillingMode,
  WaterReadingRecord,
} from '../types/ledger';
import {
  computeReadingWaterCharge,
  computeWaterMonthSummary,
  computeWaterUsage,
  formatDisplayDate,
  formatMeterReading,
  formatMonthLabel,
  formatRatePerUnit,
  formatRs,
  formatShortMonth,
  getPreviousMonth,
} from '../lib/format';
import { exportWaterUsageCsv } from '../lib/exportUtils';
import { exportWaterUsagePdf } from '../lib/pdfExport';

interface WaterMeterViewProps {
  dataset: LedgerDataset;
  month: string;
  role: UserRole;
  onAddReading: (defaultUnitId?: string | null) => void;
  onEditReading: (reading: WaterReadingRecord, focusEndReading?: boolean) => void;
  onDeleteReading: (reading: WaterReadingRecord) => void;
  onCarryForward: (sourceMonth: string) => void;
  onSaveWaterSettings: (nextSettings: BuildingSettings) => Promise<void>;
  onAddUnit: () => void;
  busyAction: string | null;
}

type StatusFilter = 'all' | 'completed' | 'awaiting' | 'missing';

export function WaterMeterView({
  dataset,
  month,
  role,
  onAddReading,
  onEditReading,
  onDeleteReading,
  onCarryForward,
  onSaveWaterSettings,
  onAddUnit,
  busyAction,
}: WaterMeterViewProps) {
  const isAdmin = role === 'admin';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const summary = useMemo(
    () => computeWaterMonthSummary(dataset, month),
    [dataset, month]
  );

  // Local calculator editor state synced from persisted settings
  const [billingMode, setBillingMode] = useState<WaterBillingMode>(summary.billingMode);
  const [rateInput, setRateInput] = useState<string>(
    summary.configuredRatePerUnit > 0 ? String(summary.configuredRatePerUnit) : ''
  );
  const [savingCalc, setSavingCalc] = useState(false);
  const [calcSaved, setCalcSaved] = useState(false);

  useEffect(() => {
    setBillingMode(summary.billingMode);
    setRateInput(summary.configuredRatePerUnit > 0 ? String(summary.configuredRatePerUnit) : '');
  }, [summary.billingMode, summary.configuredRatePerUnit]);

  // Live preview rate based on currently selected mode/input (even before clicking Save)
  const parsedInputRate = rateInput.trim() === '' ? 0 : Number(rateInput);
  const previewRatePerUnit =
    billingMode === 'tanker_split'
      ? summary.totalUsageCombined > 0
        ? summary.monthWaterTankerExpense / summary.totalUsageCombined
        : 0
      : Number.isFinite(parsedInputRate) && parsedInputRate >= 0
        ? parsedInputRate
        : 0;

  const isCalcDirty =
    billingMode !== summary.billingMode ||
    (billingMode === 'rate' &&
      Math.abs((Number.isFinite(parsedInputRate) ? parsedInputRate : 0) - summary.configuredRatePerUnit) >
        0.00001);

  async function handleSaveCalculator(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    const safeRate =
      Number.isFinite(parsedInputRate) && parsedInputRate >= 0
        ? Math.round(parsedInputRate * 10000) / 10000
        : 0;
    setSavingCalc(true);
    try {
      await onSaveWaterSettings({
        ...dataset.settings,
        waterBillingMode: billingMode,
        waterRatePerUnit: safeRate,
      });
      setCalcSaved(true);
      window.setTimeout(() => setCalcSaved(false), 2500);
    } finally {
      setSavingCalc(false);
    }
  }

  const prevMonth = getPreviousMonth(month);
  const prevMonthCompletedCount = useMemo(
    () =>
      (dataset.waterReadings ?? []).filter(
        (w) => w.month === prevMonth && w.endReading !== null
      ).length,
    [dataset.waterReadings, prevMonth]
  );

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.flatGroups
      .map((group) => {
        const matchesFlatQuery =
          !q ||
          group.flatNumber.toLowerCase().includes(q) ||
          group.residentLabel.toLowerCase().includes(q);

        let matchingReadings = group.readings;
        if (q && !matchesFlatQuery) {
          matchingReadings = group.readings.filter(
            (r) =>
              r.meterName.toLowerCase().includes(q) ||
              r.meterNumber.toLowerCase().includes(q) ||
              r.notes.toLowerCase().includes(q)
          );
        }

        if (statusFilter === 'completed') {
          matchingReadings = matchingReadings.filter((r) => r.endReading !== null);
        } else if (statusFilter === 'awaiting') {
          matchingReadings = matchingReadings.filter((r) => r.endReading === null);
        }

        return {
          ...group,
          filteredReadings: matchingReadings,
          matchesFlatQuery,
        };
      })
      .filter((group) => {
        if (statusFilter === 'missing') {
          return group.readings.length === 0 && group.matchesFlatQuery;
        }
        if (statusFilter === 'completed' || statusFilter === 'awaiting') {
          return group.filteredReadings.length > 0;
        }
        if (q) {
          return group.matchesFlatQuery || group.filteredReadings.length > 0;
        }
        return true;
      });
  }, [summary.flatGroups, search, statusFilter]);

  const totalUsageLabel =
    summary.usageByUnit.length > 1
      ? summary.usageByUnit
          .map((u) => `${formatMeterReading(u.total)} ${u.unitLabel}`)
          .join(' · ')
      : `${formatMeterReading(summary.totalUsageCombined)} ${summary.primaryUnitLabel}`;

  const previewTotalWaterCharge = useMemo(() => {
    if (previewRatePerUnit <= 0) return 0;
    return (
      Math.round(
        summary.flatGroups.reduce(
          (sum, g) => sum + Math.round(g.totalUsage * previewRatePerUnit * 100) / 100,
          0
        ) * 100
      ) / 100
    );
  }, [summary.flatGroups, previewRatePerUnit]);

  const completedFlatSummaryRows = useMemo(
    () => summary.flatGroups.filter((g) => g.readings.length > 0),
    [summary.flatGroups]
  );

  return (
    <div className="space-y-6">
      {/* Institutional 4-Column KPI Strip */}
      <section className="bg-white/86 backdrop-blur-md border border-sky-200/80 rounded-lg shadow-[0_1px_3px_rgba(2,132,199,0.06)] overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Total Monthly Usage</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-[#1B365D]">
              {totalUsageLabel}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {formatMonthLabel(month)} · Avg{' '}
              {summary.avgUsagePerCompletedFlat > 0
                ? `${formatMeterReading(summary.avgUsagePerCompletedFlat)} / flat`
                : '—'}
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Meters Recorded</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
              {summary.totalMetersRecorded}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Across {summary.flatsWithReadingsCount} of {summary.totalFlatsCount} flats
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Reading Status</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">
              <span className="text-emerald-700">{summary.completedMetersCount}</span>
              <span className="text-slate-300 mx-1.5">/</span>
              <span className="text-amber-700">{summary.awaitingEndCount}</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Completed vs. awaiting end reading
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Calculated Water Bill</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-[#1B365D]">
              {previewRatePerUnit > 0 ? formatRs(previewTotalWaterCharge) : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono">
              {previewRatePerUnit > 0
                ? `${formatRatePerUnit(previewRatePerUnit)} / ${summary.primaryUnitLabel}`
                : 'Set rate below to calculate'}
            </div>
          </div>
        </div>
      </section>

      {/* Water Usage Cost Calculation Bar */}
      <section className="bg-white/86 backdrop-blur-md border border-sky-200/80 rounded-lg shadow-[0_1px_3px_rgba(2,132,199,0.06)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-[#1B365D] flex items-center gap-2">
              <Calculator className="w-4 h-4 shrink-0" />
              <span>Water Charge Calculation per Flat (Based on Unit Usage)</span>
            </h2>
            <p className="text-xs text-slate-600">
              {billingMode === 'tanker_split' ? (
                <>
                  Splits {formatMonthLabel(month)} Water Tanker expenses (
                  <strong className="font-mono text-slate-900">
                    {formatRs(summary.monthWaterTankerExpense)}
                  </strong>
                  ) proportionally across flats by meter unit usage:{' '}
                  <strong className="font-mono text-[#1B365D]">
                    {summary.totalUsageCombined > 0
                      ? `${formatRatePerUnit(previewRatePerUnit)} / ${summary.primaryUnitLabel}`
                      : 'Add completed meter readings to derive rate'}
                  </strong>
                </>
              ) : (
                <>
                  Formula:{' '}
                  <span className="font-mono text-slate-800">
                    Flat Usage ({summary.primaryUnitLabel}) × Rate per {summary.primaryUnitLabel} =
                    Flat Water Charge
                  </span>
                </>
              )}
            </p>
          </div>

          {isAdmin ? (
            <form
              onSubmit={handleSaveCalculator}
              className="flex flex-wrap items-center gap-2.5"
            >
              <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md text-xs">
                <button
                  type="button"
                  onClick={() => setBillingMode('rate')}
                  className={`px-2.5 py-1.5 rounded font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    billingMode === 'rate'
                      ? 'bg-[#1B365D] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Fixed Rate / Unit
                </button>
                <button
                  type="button"
                  onClick={() => setBillingMode('tanker_split')}
                  className={`px-2.5 py-1.5 rounded font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    billingMode === 'tanker_split'
                      ? 'bg-[#1B365D] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Split Water Tanker Bill
                </button>
              </div>

              {billingMode === 'rate' && (
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="water-rate-input"
                    className="text-xs font-medium text-slate-600 whitespace-nowrap"
                  >
                    Rate (Rs. / {summary.primaryUnitLabel}):
                  </label>
                  <input
                    id="water-rate-input"
                    type="number"
                    min={0}
                    step="any"
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    placeholder="e.g. 10"
                    className="w-28 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={savingCalc || (!isCalcDirty && !calcSaved)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {calcSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>{savingCalc ? 'Saving...' : 'Save Calculation'}</span>
                )}
              </button>
            </form>
          ) : (
            <div className="text-xs font-mono font-semibold text-[#1B365D] bg-blue-50/70 border border-[#1B365D]/20 rounded px-3 py-1.5">
              {previewRatePerUnit > 0
                ? `${formatRatePerUnit(previewRatePerUnit)} / ${summary.primaryUnitLabel} (${
                    billingMode === 'tanker_split' ? 'Water Tanker Split' : 'Per-Unit Rate'
                  })`
                : 'Water unit rate not configured by admin yet'}
            </div>
          )}
        </div>
      </section>

      {/* Main Meter Readings Ledger Card */}
      <section className="bg-white/88 backdrop-blur-md border border-sky-200/80 rounded-lg shadow-[0_1px_3px_rgba(2,132,199,0.06)] overflow-hidden">
        {/* Header & Action Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Droplets className="w-4 h-4 text-[#1B365D] shrink-0" />
              <span>Flat Water Meter Ledger — {formatMonthLabel(month)}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track start-of-month and end-of-month readings per water meter for each flat. Usage
              and charges calculate automatically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && prevMonthCompletedCount > 0 && (
              <button
                type="button"
                onClick={() => onCarryForward(prevMonth)}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <ArrowRight className="w-3.5 h-3.5 text-[#1B365D] shrink-0" />
                <span>
                  {busyAction === 'carry-water'
                    ? 'Carrying Forward...'
                    : `Carry Forward from ${formatShortMonth(prevMonth)}`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                exportWaterUsageCsv(
                  summary.monthReadings,
                  dataset.units,
                  month,
                  dataset.settings.buildingName,
                  previewRatePerUnit
                )
              }
              disabled={summary.monthReadings.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 text-slate-700 bg-white/90 hover:bg-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => exportWaterUsagePdf(dataset, month, previewRatePerUnit)}
              disabled={summary.monthReadings.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-sky-700 text-sky-800 bg-sky-50/80 hover:bg-sky-100/80 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" />
              <span>Download PDF</span>
            </button>

            {isAdmin && dataset.units.length > 0 && (
              <button
                type="button"
                onClick={() => onAddReading(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-sky-700 text-white hover:bg-sky-800 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Add Meter Reading</span>
              </button>
            )}
          </div>
        </div>

        {/* Search & Status Filter Strip */}
        <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search flat, resident, or meter name..."
              className="w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
            />
          </div>

          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-md p-0.5 text-xs">
            {(
              [
                ['all', 'All Flats'],
                ['completed', 'Completed'],
                ['awaiting', 'Awaiting End'],
                ['missing', 'Not Recorded'],
              ] as Array<[StatusFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-[#1B365D] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Empty Flats State */}
        {dataset.units.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              No flats are registered in this apartment yet.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Add flats first so you can record start-of-month and end-of-month water meter counts
              for each flat.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={onAddUnit}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add First Flat</span>
              </button>
            )}
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            No flat water meter records match your current filter for {formatMonthLabel(month)}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Flat &amp; Resident</th>
                  <th className="py-3 px-4">Meter</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Start of Month</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">End of Month</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Unit Usage</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Share</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Water Charge</th>
                  <th className="py-3 px-4">Status</th>
                  {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredGroups.map((group) => {
                  const hasReadings = group.filteredReadings.length > 0;

                  if (!hasReadings) {
                    return (
                      <tr
                        key={`missing-${group.unitId}`}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            Flat {group.flatNumber}
                          </div>
                          <div className="text-xs text-slate-500">{group.residentLabel}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-400">No meter recorded</td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-400">
                          —
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-400">
                          —
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-400">
                          —
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-400">
                          —
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-400">
                          —
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-block px-2 py-0.5 text-xs font-medium rounded border border-slate-200 bg-slate-50 text-slate-500">
                            Not Recorded
                          </span>
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onAddReading(group.unitId)}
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

                  const showFlatSubtotal =
                    group.filteredReadings.length > 1 &&
                    group.completedCount > 0 &&
                    !group.hasMixedUnits;
                  const flatSubtotalCharge =
                    previewRatePerUnit > 0
                      ? Math.round(group.totalUsage * previewRatePerUnit * 100) / 100
                      : 0;

                  return (
                    <React.Fragment key={`group-${group.unitId}`}>
                      {group.filteredReadings.map((reading, idx) => {
                        const usage = computeWaterUsage(reading);
                        const readingShare =
                          usage !== null && summary.totalUsageCombined > 0
                            ? Math.round((usage / summary.totalUsageCombined) * 1000) / 10
                            : null;
                        const readingCharge = computeReadingWaterCharge(
                          reading,
                          previewRatePerUnit
                        );

                        return (
                          <tr
                            key={reading.id}
                            className="hover:bg-slate-50/80 transition-colors"
                          >
                            <td className="py-3 px-4 align-top">
                              {idx === 0 ? (
                                <>
                                  <div className="font-semibold text-slate-900">
                                    Flat {group.flatNumber}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {group.residentLabel}
                                  </div>
                                </>
                              ) : (
                                <div className="text-xs text-slate-400 pl-2">
                                  Flat {group.flatNumber} (additional meter)
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-4 align-top">
                              <div className="font-medium text-slate-900">
                                {reading.meterName}
                              </div>
                              {reading.meterNumber && (
                                <div className="text-xs font-mono text-slate-500">
                                  #{reading.meterNumber}
                                </div>
                              )}
                              {reading.notes && (
                                <div className="text-xs text-slate-400 mt-0.5 max-w-[200px] truncate">
                                  {reading.notes}
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                              <div className="font-mono font-semibold tabular-nums text-slate-900">
                                {formatMeterReading(reading.startReading)}
                              </div>
                              <div className="text-xs font-mono text-slate-500">
                                {formatDisplayDate(reading.startDate)}
                              </div>
                            </td>

                            <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                              {reading.endReading !== null ? (
                                <>
                                  <div className="font-mono font-semibold tabular-nums text-slate-900">
                                    {formatMeterReading(reading.endReading)}
                                  </div>
                                  <div className="text-xs font-mono text-slate-500">
                                    {formatDisplayDate(reading.endDate)}
                                  </div>
                                </>
                              ) : isAdmin ? (
                                <button
                                  type="button"
                                  onClick={() => onEditReading(reading, true)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                                >
                                  <span>Enter End Reading</span>
                                </button>
                              ) : (
                                <span className="text-xs font-mono text-amber-700">Pending</span>
                              )}
                            </td>

                            <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                              {usage !== null ? (
                                <div className="font-mono font-bold tabular-nums text-[#1B365D]">
                                  {formatMeterReading(usage)}{' '}
                                  <span className="text-xs font-normal text-slate-500">
                                    {reading.unitLabel}
                                  </span>
                                </div>
                              ) : (
                                <span className="font-mono text-xs text-slate-400">—</span>
                              )}
                            </td>

                            <td className="py-3 px-4 text-right align-top font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                              {readingShare !== null ? `${readingShare.toFixed(1)}%` : '—'}
                            </td>

                            <td className="py-3 px-4 text-right align-top font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                              {readingCharge !== null && previewRatePerUnit > 0
                                ? formatRs(readingCharge)
                                : '—'}
                            </td>

                            <td className="py-3 px-4 align-top">
                              {usage !== null ? (
                                <span className="inline-block px-2 py-0.5 text-xs font-medium rounded border border-emerald-200 bg-emerald-50 text-emerald-800 whitespace-nowrap">
                                  Completed
                                </span>
                              ) : (
                                <span className="inline-block px-2 py-0.5 text-xs font-medium rounded border border-amber-200 bg-amber-50 text-amber-800 whitespace-nowrap">
                                  Awaiting End
                                </span>
                              )}
                            </td>

                            {isAdmin && (
                              <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {idx === 0 && group.unit && (
                                    <button
                                      type="button"
                                      onClick={() => onAddReading(group.unitId)}
                                      title="Add another water meter for this flat"
                                      className="px-2 py-1 text-xs font-medium rounded border border-slate-200 text-slate-600 hover:text-[#1B365D] hover:border-[#1B365D] cursor-pointer"
                                    >
                                      + Meter
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onEditReading(reading, false)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-slate-200 text-slate-700 hover:text-[#1B365D] hover:border-[#1B365D] cursor-pointer"
                                    aria-label={`Edit water reading for Flat ${reading.flatNumber}`}
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteReading(reading)}
                                    className="p-1.5 text-slate-500 hover:text-red-700 rounded cursor-pointer"
                                    aria-label={`Delete water reading for Flat ${reading.flatNumber}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}

                      {showFlatSubtotal && (
                        <tr className="bg-slate-50/70">
                          <td
                            colSpan={4}
                            className="py-2 px-4 text-right text-xs font-semibold text-slate-600"
                          >
                            Flat {group.flatNumber} Combined ({group.filteredReadings.length}{' '}
                            meters)
                          </td>
                          <td className="py-2 px-4 text-right font-mono font-bold text-xs tabular-nums text-[#1B365D]">
                            {formatMeterReading(group.totalUsage)} {group.unitLabel}
                          </td>
                          <td className="py-2 px-4 text-right font-mono font-semibold text-xs tabular-nums text-slate-700">
                            {group.usageSharePercent.toFixed(1)}%
                          </td>
                          <td className="py-2 px-4 text-right font-mono font-bold text-xs tabular-nums text-[#1B365D]">
                            {previewRatePerUnit > 0 ? formatRs(flatSubtotalCharge) : '—'}
                          </td>
                          <td colSpan={isAdmin ? 2 : 1} />
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              {summary.completedMetersCount > 0 && (
                <tfoot>
                  <tr className="bg-blue-50/60 border-t-2 border-[#1B365D]/30">
                    <td
                      colSpan={4}
                      className="py-3 px-4 text-xs font-bold uppercase tracking-wide text-[#1B365D]"
                    >
                      Total Building Water Usage &amp; Charges — {formatMonthLabel(month)} (
                      {summary.completedMetersCount} completed{' '}
                      {summary.completedMetersCount === 1 ? 'meter' : 'meters'})
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#1B365D] whitespace-nowrap">
                      {totalUsageLabel}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-xs tabular-nums text-[#1B365D]">
                      {summary.totalUsageCombined > 0 ? '100%' : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#1B365D] whitespace-nowrap">
                      {previewRatePerUnit > 0 ? formatRs(previewTotalWaterCharge) : '—'}
                    </td>
                    <td colSpan={isAdmin ? 2 : 1} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </section>

      {/* Per-Flat Consolidated Water Calculation Summary */}
      {completedFlatSummaryRows.length > 0 && (
        <section className="bg-white/88 backdrop-blur-md border border-sky-200/80 rounded-lg shadow-[0_1px_3px_rgba(2,132,199,0.06)] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Per-Flat Water Usage &amp; Bill Summary — {formatMonthLabel(month)}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Consolidated total unit usage, share of building consumption, and water charge per
                flat across all meters.
              </p>
            </div>
            {previewRatePerUnit > 0 && (
              <div className="text-xs font-mono font-semibold text-[#1B365D]">
                Applied Rate: {formatRatePerUnit(previewRatePerUnit)} / {summary.primaryUnitLabel}
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Flat &amp; Resident</th>
                  <th className="py-2.5 px-4 text-right">Meters</th>
                  <th className="py-2.5 px-4 text-right">Total Unit Usage</th>
                  <th className="py-2.5 px-4 text-right">Usage Share %</th>
                  <th className="py-2.5 px-4 text-right">Rate / Unit</th>
                  <th className="py-2.5 px-4 text-right">Calculated Water Bill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {completedFlatSummaryRows.map((g) => {
                  const flatCharge =
                    previewRatePerUnit > 0 && g.totalUsage > 0
                      ? Math.round(g.totalUsage * previewRatePerUnit * 100) / 100
                      : 0;
                  return (
                    <tr key={`flat-calc-${g.unitId}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <span className="font-mono font-semibold text-slate-900">
                          Flat {g.flatNumber}
                        </span>
                        <span className="ml-2 text-xs text-slate-500">{g.residentLabel}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-600">
                        {g.completedCount}/{g.readings.length}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {g.completedCount > 0
                          ? `${formatMeterReading(g.totalUsage)} ${g.unitLabel}`
                          : 'Awaiting End'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                        {g.completedCount > 0 ? `${g.usageSharePercent.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                        {previewRatePerUnit > 0
                          ? formatRatePerUnit(previewRatePerUnit)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-[#1B365D]">
                        {g.completedCount > 0 && previewRatePerUnit > 0
                          ? formatRs(flatCharge)
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-300 font-semibold text-xs">
                  <td className="py-3 px-4 text-slate-800 uppercase tracking-wide">
                    Building Total ({completedFlatSummaryRows.length}{' '}
                    {completedFlatSummaryRows.length === 1 ? 'flat' : 'flats'})
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-slate-700">
                    {summary.completedMetersCount}/{summary.totalMetersRecorded}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-[#1B365D]">
                    {totalUsageLabel}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-slate-700">
                    {summary.totalUsageCombined > 0 ? '100%' : '—'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-slate-700">
                    {previewRatePerUnit > 0 ? formatRatePerUnit(previewRatePerUnit) : '—'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-[#1B365D] text-sm">
                    {previewRatePerUnit > 0 ? formatRs(previewTotalWaterCharge) : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
