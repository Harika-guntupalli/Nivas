import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  WATER_METER_UNITS,
  type UnitRecord,
  type WaterMeterUnit,
  type WaterReadingRecord,
} from '../types/ledger';
import {
  formatMeterReading,
  formatShortMonth,
  getMonthEndDate,
  getPreviousMonth,
} from '../lib/format';

interface WaterReadingModalProps {
  open: boolean;
  defaultMonth: string;
  defaultUnitId: string | null;
  focusEndReading?: boolean;
  editingReading: WaterReadingRecord | null;
  units: UnitRecord[];
  existingReadings: WaterReadingRecord[];
  onClose: () => void;
  onSave: (
    payload: Omit<WaterReadingRecord, 'id' | 'flatNumber' | 'updatedAt'>,
    editingId: string | null
  ) => Promise<void>;
}

const COMMON_METER_NAMES = ['Main Meter', 'Kitchen Meter', 'Bathroom Meter', 'Utility Meter'];

export function WaterReadingModal({
  open,
  defaultMonth,
  defaultUnitId,
  focusEndReading = false,
  editingReading,
  units,
  existingReadings,
  onClose,
  onSave,
}: WaterReadingModalProps) {
  const [unitId, setUnitId] = useState('');
  const [month, setMonth] = useState(defaultMonth);
  const [meterName, setMeterName] = useState('Main Meter');
  const [meterNumber, setMeterNumber] = useState('');
  const [unitLabel, setUnitLabel] = useState<WaterMeterUnit>('Units');
  const [startReadingStr, setStartReadingStr] = useState('');
  const [startDate, setStartDate] = useState(`${defaultMonth}-01`);
  const [endReadingStr, setEndReadingStr] = useState('');
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const endReadingInputRef = useRef<HTMLInputElement | null>(null);

  const sortedUnits = useMemo(
    () =>
      [...units].sort((a, b) =>
        a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
      ),
    [units]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingReading) {
      setUnitId(editingReading.unitId);
      setMonth(editingReading.month);
      setMeterName(editingReading.meterName);
      setMeterNumber(editingReading.meterNumber);
      setUnitLabel(editingReading.unitLabel);
      setStartReadingStr(String(editingReading.startReading));
      setStartDate(editingReading.startDate || `${editingReading.month}-01`);
      setEndReadingStr(
        editingReading.endReading !== null ? String(editingReading.endReading) : ''
      );
      setEndDate(
        editingReading.endDate ||
          (focusEndReading ? getMonthEndDate(editingReading.month) : '')
      );
      setNotes(editingReading.notes);
    } else {
      const initialUnit = defaultUnitId || sortedUnits[0]?.id || '';
      // Pick an unused default meter name for this flat + month if Main Meter is already logged
      const usedNames = new Set(
        existingReadings
          .filter((r) => r.unitId === initialUnit && r.month === defaultMonth)
          .map((r) => r.meterName.toLowerCase())
      );
      let suggestedName = 'Main Meter';
      if (usedNames.has(suggestedName.toLowerCase())) {
        const nextPreset = COMMON_METER_NAMES.find((n) => !usedNames.has(n.toLowerCase()));
        suggestedName = nextPreset || `Meter ${usedNames.size + 1}`;
      }

      setUnitId(initialUnit);
      setMonth(defaultMonth);
      setMeterName(suggestedName);
      setMeterNumber('');
      setUnitLabel('Units');
      setStartReadingStr('');
      setStartDate(`${defaultMonth}-01`);
      setEndReadingStr('');
      setEndDate('');
      setNotes('');
    }
  }, [open, editingReading, defaultMonth, defaultUnitId, focusEndReading, sortedUnits, existingReadings]);

  useEffect(() => {
    if (open && focusEndReading) {
      window.setTimeout(() => {
        endReadingInputRef.current?.focus();
      }, 60);
    }
  }, [open, focusEndReading]);

  const previousMonthClosing = useMemo(() => {
    if (!unitId || !month) return null;
    const prevMonth = getPreviousMonth(month);
    const trimmedName = meterName.trim().toLowerCase();
    const match =
      existingReadings.find(
        (r) =>
          r.unitId === unitId &&
          r.month === prevMonth &&
          r.meterName.toLowerCase() === trimmedName &&
          r.endReading !== null
      ) ||
      existingReadings.find(
        (r) => r.unitId === unitId && r.month === prevMonth && r.endReading !== null
      );
    return match && match.endReading !== null ? match : null;
  }, [existingReadings, unitId, month, meterName]);

  if (!open) return null;

  const parsedStart = startReadingStr.trim() === '' ? null : Number(startReadingStr);
  const parsedEnd = endReadingStr.trim() === '' ? null : Number(endReadingStr);
  const isStartValid = parsedStart !== null && Number.isFinite(parsedStart) && parsedStart >= 0;
  const isEndValid = parsedEnd === null || (Number.isFinite(parsedEnd) && parsedEnd >= 0);
  const endLessThanStart =
    isStartValid && parsedEnd !== null && Number.isFinite(parsedEnd) && parsedEnd < parsedStart;
  const computedUsage =
    isStartValid && parsedEnd !== null && Number.isFinite(parsedEnd) && parsedEnd >= parsedStart
      ? Math.round((parsedEnd - parsedStart) * 100) / 100
      : null;

  function handleMonthChange(nextMonth: string) {
    setMonth(nextMonth);
    if (!editingReading) {
      setStartDate(`${nextMonth}-01`);
      if (endReadingStr.trim() !== '') {
        setEndDate(getMonthEndDate(nextMonth));
      }
    }
  }

  function handleEndReadingChange(val: string) {
    setEndReadingStr(val);
    if (val.trim() !== '' && !endDate) {
      setEndDate(getMonthEndDate(month));
    }
    if (val.trim() === '') {
      setEndDate('');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!unitId) {
      setError('Please select a flat.');
      return;
    }
    if (!meterName.trim()) {
      setError('Meter name is required (e.g. Main Meter).');
      return;
    }
    if (!isStartValid || parsedStart === null) {
      setError('Enter a valid non-negative start-of-month meter reading.');
      return;
    }
    if (!isEndValid) {
      setError('End-of-month reading must be a valid non-negative number.');
      return;
    }
    if (endLessThanStart) {
      setError('End-of-month reading cannot be less than the start-of-month reading.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          unitId,
          month,
          meterName: meterName.trim(),
          meterNumber: meterNumber.trim(),
          unitLabel,
          startReading: Math.round(parsedStart * 100) / 100,
          startDate: startDate || `${month}-01`,
          endReading: parsedEnd !== null ? Math.round(parsedEnd * 100) / 100 : null,
          endDate: parsedEnd !== null ? endDate || getMonthEndDate(month) : '',
          notes: notes.trim(),
        },
        editingReading?.id ?? null
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save water meter reading.');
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
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {editingReading
                ? focusEndReading
                  ? `Record End-of-Month Reading — Flat ${editingReading.flatNumber}`
                  : `Edit Water Meter Reading — Flat ${editingReading.flatNumber}`
                : 'Record Flat Water Meter Reading'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Log the start-of-month reading now and add the end-of-month reading at month close to
              compute usage automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
            aria-label="Close water meter modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Flat & Month Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Flat *</label>
              <select
                required
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              >
                {sortedUnits.length === 0 && <option value="">No flats added yet</option>}
                {sortedUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    Flat {u.flatNumber} —{' '}
                    {u.occupancyType === 'tenant' && u.tenantName
                      ? `${u.tenantName} (Tenant)`
                      : u.ownerName}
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
                onChange={(e) => handleMonthChange(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
          </div>

          {/* Meter Details Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Meter Name *</label>
              <input
                type="text"
                required
                value={meterName}
                onChange={(e) => setMeterName(e.target.value)}
                placeholder="e.g. Main Meter"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {COMMON_METER_NAMES.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMeterName(preset)}
                    className={`px-1.5 py-0.5 text-[11px] rounded border cursor-pointer transition-colors ${
                      meterName === preset
                        ? 'border-[#1B365D] bg-[#1B365D] text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Meter No. / Serial (optional)
              </label>
              <input
                type="text"
                value={meterNumber}
                onChange={(e) => setMeterNumber(e.target.value)}
                placeholder="e.g. WM-101-A"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Measurement Unit</label>
              <select
                value={unitLabel}
                onChange={(e) => setUnitLabel(e.target.value as WaterMeterUnit)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
              >
                {WATER_METER_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Start of Month & End of Month Readings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Start of Month */}
            <div className="border border-slate-200 rounded-md p-4 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#1B365D]">
                  Start of Month Reading
                </span>
                {!editingReading && previousMonthClosing && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartReadingStr(String(previousMonthClosing.endReading));
                      if (previousMonthClosing.meterNumber && !meterNumber) {
                        setMeterNumber(previousMonthClosing.meterNumber);
                      }
                      setUnitLabel(previousMonthClosing.unitLabel);
                    }}
                    className="text-[11px] font-medium text-[#1B365D] hover:underline cursor-pointer"
                  >
                    Use {formatShortMonth(previousMonthClosing.month)} end (
                    {formatMeterReading(previousMonthClosing.endReading ?? 0)})
                  </button>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Opening Meter Count ({unitLabel}) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={startReadingStr}
                  onChange={(e) => setStartReadingStr(e.target.value)}
                  placeholder="e.g. 1240"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Start Reading Date
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
            </div>

            {/* End of Month */}
            <div className="border border-slate-200 rounded-md p-4 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#1B365D]">
                  End of Month Reading
                </span>
                <span className="text-[11px] text-slate-500">Optional until month-end</span>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Closing Meter Count ({unitLabel})
                </label>
                <input
                  ref={endReadingInputRef}
                  type="number"
                  min={0}
                  step="any"
                  value={endReadingStr}
                  onChange={(e) => handleEndReadingChange(e.target.value)}
                  placeholder="Leave blank if not closed yet"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">End Reading Date</label>
                <input
                  type="date"
                  value={endDate}
                  disabled={endReadingStr.trim() === ''}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B365D]"
                />
              </div>
            </div>
          </div>

          {/* Live Calculated Usage Strip */}
          <div
            className={`rounded-md border px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${
              endLessThanStart
                ? 'bg-red-50 border-red-200 text-red-900'
                : computedUsage !== null
                  ? 'bg-blue-50/70 border-[#1B365D]/30 text-[#1B365D]'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="text-xs font-medium">
              {endLessThanStart
                ? 'End reading must be greater than or equal to start reading.'
                : computedUsage !== null
                  ? `Calculated Usage (${formatMeterReading(parsedEnd!)} − ${formatMeterReading(parsedStart!)})`
                  : 'Usage Count will calculate automatically once the end-of-month reading is entered.'}
            </div>
            <div className="text-sm font-bold font-mono tabular-nums">
              {computedUsage !== null
                ? `${formatMeterReading(computedUsage)} ${unitLabel}`
                : 'Awaiting End Reading'}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Meter checked with caretaker, leakage repaired, etc."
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
              disabled={saving || sortedUnits.length === 0 || endLessThanStart}
              className="px-4 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? 'Saving...'
                : editingReading
                  ? 'Update Meter Reading'
                  : 'Save Meter Reading'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
